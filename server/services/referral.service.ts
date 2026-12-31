import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { AdminReferralListResponse, AdminReferralSettingsResponse, OwnReferralResponse, ReferralProgramPublic, ReferralRewardView } from '../../types/referral'
import { calendarDateInZone } from '../../utils/datetime'
import { formatMoney } from '../../utils/currency'
import { feedbackRewardLabel, feedbackRewardUnavailableReason } from '../../utils/feedback-reward'
import {
  REFERRAL_SETTING_KEY,
  REFERRAL_SETUP_MESSAGE,
  deriveReferralAmount,
  generateInviteCode,
  invitePath,
  isInviteCode,
  normalizeInviteCode,
  readReferralProgramSettings,
  referralAccountIsNew,
  type ReferralProgramSettingsInput,
} from '../../utils/referral'
import { WALLET_SETUP_MESSAGE } from '../../utils/wallet'
import { generateVoucherCode } from '../../utils/voucher'
import { findSettingByKey, upsertSetting } from '../repositories/setting.repository'
import { findVoucherByCode, findVoucherByUuid, insertVoucher } from '../repositories/voucher.repository'
import { insertNotification } from '../repositories/notification.repository'
import { walletSchemaReady } from '../repositories/wallet.repository'
import { creditWalletForReferral } from './wallet.service'
import {
  countReferralMints,
  countReferralsByReferrer,
  countProfilesWithInviteCode,
  countReferralsByReferrerIds,
  customerHasRental,
  findInviteProfile,
  findProfileByInviteCode,
  findReferralByReferee,
  insertCustomerReferral,
  inviteCodeIsTaken,
  listAdminReferrals,
  listProfilesByIds,
  listProfilesWithInviteCode,
  listVoucherCodesByIds,
  markInvitePrompted,
  saveInviteCode,
} from '../repositories/referral.repository'
import { recordAudit } from '../utils/audit'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

function canInvite(role: string) {
  return role === 'customer' || role === 'commissioner'
}

async function loadProgram(client: Client) {
  const row = await findSettingByKey(client, REFERRAL_SETTING_KEY)
  return readReferralProgramSettings(row?.value)
}

async function loadTemplate(client: Client, uuid: string | null) {
  if (!uuid) {
    return null
  }
  return findVoucherByUuid(client, uuid)
}

function amountReward(amount: number | null): ReferralRewardView | null {
  if (!amount || amount <= 0) {
    return null
  }
  return {
    amount,
    label: `${formatMoney(amount)} wallet credit`,
  }
}

async function programState(client: Client): Promise<{
  settings: ReturnType<typeof readReferralProgramSettings>
  publicView: ReferralProgramPublic
  unavailableReason: string | null
  walletReady: boolean
  referrerAmount: number | null
  refereeAmount: number | null
}> {
  const settings = await loadProgram(client)
  const walletReady = await walletSchemaReady(client)
  const [referrer, referee] = await Promise.all([
    loadTemplate(client, settings.referrerVoucherUuid),
    loadTemplate(client, settings.refereeVoucherUuid),
  ])
  const referrerAmount = deriveReferralAmount(settings.referrerAmount, referrer)
  const refereeAmount = deriveReferralAmount(settings.refereeAmount, referee)
  const today = calendarDateInZone()
  const referrerGiven = referrer ? await countReferralMints(client, `Referral · invite (from ${referrer.code})`) : 0
  const refereeGiven = referee ? await countReferralMints(client, `Referral · join (from ${referee.code})`) : 0

  let unavailableReason: string | null = null
  let ready = false
  if (settings.enabled) {
    if (walletReady) {
      if (!referrerAmount || !refereeAmount) {
        unavailableReason = 'Set a peso amount for both the inviter and the new account.'
      }
      else {
        ready = true
      }
    }
    else if (referrer && referee) {
      const referrerReason = feedbackRewardUnavailableReason(referrer, referrerGiven, today)
      const refereeReason = feedbackRewardUnavailableReason(referee, refereeGiven, today)
      unavailableReason = referrerReason || refereeReason
      ready = !unavailableReason
    }
    else {
      unavailableReason = WALLET_SETUP_MESSAGE
    }
  }

  return {
    settings,
    walletReady,
    referrerAmount,
    refereeAmount,
    unavailableReason: settings.enabled ? unavailableReason : null,
    publicView: {
      enabled: settings.enabled,
      ready,
      referrerReward: amountReward(referrerAmount) ?? (referrer
        ? {
            amount: 0,
            label: feedbackRewardLabel({
              discountType: referrer.discount_type,
              discountValue: Number(referrer.discount_value),
            }),
          }
        : null),
      refereeReward: amountReward(refereeAmount) ?? (referee
        ? {
            amount: 0,
            label: feedbackRewardLabel({
              discountType: referee.discount_type,
              discountValue: Number(referee.discount_value),
            }),
          }
        : null),
    },
  }
}

async function allocateInviteCode(client: Client, profileId: number, current: string | null) {
  if (current) {
    return current
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = generateInviteCode()
    const taken = await inviteCodeIsTaken(client, code)
    if (taken === 'missing') {
      return null
    }
    if (taken) {
      continue
    }
    const saved = await saveInviteCode(client, profileId, code)
    if (saved === 'missing') {
      return null
    }
    const currentProfile = await findInviteProfile(client, profileId)
    if (currentProfile && currentProfile !== 'missing' && currentProfile.invite_code) {
      return currentProfile.invite_code
    }
    if (saved === 'saved') {
      return code
    }
  }

  throw new AppError('We could not create an invite code.', 500, ERROR_CODES.INTERNAL_ERROR)
}

export async function getOwnReferral(
  admin: Client,
  profileId: number,
  role: string,
): Promise<OwnReferralResponse> {
  const empty: OwnReferralResponse = {
    enabled: false,
    ready: false,
    setupReady: false,
    referrerReward: null,
    refereeReward: null,
    inviteCode: null,
    invitePath: null,
    needsPrompt: false,
    referredCount: 0,
    claimed: false,
  }

  const profile = await findInviteProfile(admin, profileId)
  if (profile === 'missing' || !profile) {
    return empty
  }

  const program = await programState(admin)
  const existing = await findReferralByReferee(admin, profileId)
  const claimed = existing !== 'missing' && Boolean(existing)
  const hasRentals = canInvite(role) ? await customerHasRental(admin, profileId) : false
  const isNewAccount = referralAccountIsNew({
    role,
    invitePromptedAt: profile.invite_prompted_at,
    claimed,
    hasRentals,
  })
  if (canInvite(role) && !profile.invite_prompted_at && (claimed || hasRentals)) {
    await markInvitePrompted(admin, profileId)
  }
  const inviteCode = canInvite(role) ? await allocateInviteCode(admin, profileId, profile.invite_code) : null
  const referredCount = canInvite(role) ? await countReferralsByReferrer(admin, profileId) : 0

  return {
    ...program.publicView,
    setupReady: true,
    inviteCode,
    invitePath: inviteCode ? invitePath(inviteCode) : null,
    needsPrompt: isNewAccount && program.publicView.ready,
    referredCount: referredCount === 'missing' ? 0 : referredCount,
    claimed,
  }
}

export async function lookupInviteCode(admin: Client, rawCode: string) {
  const code = normalizeInviteCode(rawCode)
  if (!isInviteCode(code)) {
    return { valid: false }
  }

  const profile = await findInviteProfileByCode(admin, code)
  if (profile === 'missing' || !profile || profile.deleted_at || !canInvite(profile.role)) {
    return { valid: false }
  }

  const program = await programState(admin)
  return { valid: program.publicView.ready }
}

async function findInviteProfileByCode(admin: Client, code: string) {
  return findProfileByInviteCode(admin, code)
}

async function mintReferralVoucher(
  client: Client,
  template: NonNullable<Awaited<ReturnType<typeof findVoucherByUuid>>>,
  ownerProfileId: number,
  kind: 'invite' | 'join',
) {
  const today = calendarDateInZone()
  const endsOn = template.ends_on && template.ends_on >= today ? template.ends_on : null
  const name = `Referral · ${kind} (from ${template.code})`

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const created = await insertVoucher(client, {
        code: generateVoucherCode(),
        name,
        discount_type: template.discount_type,
        discount_value: template.discount_value,
        max_redemptions: 1,
        min_subtotal: template.min_subtotal,
        starts_on: today,
        ends_on: endsOn,
        status: 'active',
        first_time_only: kind === 'join' ? true : Boolean(template.first_time_only),
        owner_profile_id: ownerProfileId,
      })
      const row = await findVoucherByCode(client, created.code)
      return row ? { id: row.id, code: created.code } : null
    }
    catch (error) {
      if (!(error instanceof AppError && error.statusCode === 409)) {
        throw error
      }
    }
  }

  return null
}

export async function claimReferral(
  event: H3Event,
  admin: Client,
  input: { profileId: number, role: string, code: string },
) {
  if (!canInvite(input.role)) {
    throw new AppError('This account cannot use a referral code.', 403, ERROR_CODES.FORBIDDEN)
  }

  const profile = await findInviteProfile(admin, input.profileId)
  if (profile === 'missing') {
    throw new AppError(REFERRAL_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  if (!profile) {
    throw new AppError('Your profile is not available yet.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (profile.invite_prompted_at) {
    throw new AppError('This account can no longer add a referral code.', 409, ERROR_CODES.CONFLICT)
  }

  const existing = await findReferralByReferee(admin, input.profileId)
  if (existing === 'missing') {
    throw new AppError(REFERRAL_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  if (existing) {
    throw new AppError('This account already used a referral.', 409, ERROR_CODES.CONFLICT)
  }
  if (await customerHasRental(admin, input.profileId)) {
    await markInvitePrompted(admin, input.profileId)
    throw new AppError('This account can no longer add a referral code.', 409, ERROR_CODES.CONFLICT)
  }

  const code = normalizeInviteCode(input.code)
  if (!isInviteCode(code)) {
    throw new AppError('Enter a valid referral code.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const referrer = await findProfileByInviteCode(admin, code)
  if (referrer === 'missing') {
    throw new AppError(REFERRAL_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  if (!referrer || referrer.deleted_at || !canInvite(referrer.role)) {
    throw new AppError('That referral code is not valid.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (referrer.id === profile.id) {
    throw new AppError('You cannot use your own referral code.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const program = await programState(admin)
  if (!program.publicView.ready) {
    throw new AppError(program.unavailableReason || 'The referral program is not open right now.', 409, ERROR_CODES.CONFLICT)
  }

  if (program.walletReady) {
    if (!program.referrerAmount || !program.refereeAmount) {
      throw new AppError('The referral rewards are not set yet.', 409, ERROR_CODES.CONFLICT)
    }

    const saved = await insertCustomerReferral(admin, {
      referrer_id: referrer.id,
      referee_id: profile.id,
      invite_code: code,
      referrer_voucher_id: null,
      referee_voucher_id: null,
      referrer_amount: program.referrerAmount,
      referee_amount: program.refereeAmount,
    })
    const referralId = await import('../repositories/wallet.repository').then(mod => mod.findCustomerReferralIdByUuid(admin, saved.uuid))
    const id = referralId === 'missing' ? null : referralId

    await creditWalletForReferral(admin, {
      profileId: referrer.id,
      amount: program.referrerAmount,
      kind: 'invite',
      referralId: id,
    })
    await creditWalletForReferral(admin, {
      profileId: profile.id,
      amount: program.refereeAmount,
      kind: 'join',
      referralId: id,
    })
    await markInvitePrompted(admin, profile.id)

    await insertNotification(admin, {
      recipient_id: profile.id,
      type: 'referral.joined',
      title: 'Referral reward',
      body: `You joined with a referral. ${formatMoney(program.refereeAmount)} was added to your wallet.`,
      metadata: { page: 'profile' },
    })
    await insertNotification(admin, {
      recipient_id: referrer.id,
      type: 'referral.invite',
      title: 'Your invite was used',
      body: `Someone joined JRY Rentals with your invite. ${formatMoney(program.referrerAmount)} was added to your wallet.`,
      metadata: { page: 'profile' },
    })

    await recordAudit(event, admin, {
      action: 'referral.claim',
      entity: 'customer_referrals',
      entityId: saved.uuid,
      next: {
        inviteCode: code,
        referrerAmount: program.referrerAmount,
        refereeAmount: program.refereeAmount,
      } as unknown as Json,
    })

    return {
      claimed: true,
      refereeAmount: program.refereeAmount,
      message: 'Referral saved. Your wallet credit is on your Profile.',
    }
  }

  const referrerTemplate = await loadTemplate(admin, program.settings.referrerVoucherUuid)
  const refereeTemplate = await loadTemplate(admin, program.settings.refereeVoucherUuid)
  if (!referrerTemplate || !refereeTemplate) {
    throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const referrerVoucher = await mintReferralVoucher(admin, referrerTemplate, referrer.id, 'invite')
  const refereeVoucher = await mintReferralVoucher(admin, refereeTemplate, profile.id, 'join')
  if (!referrerVoucher || !refereeVoucher) {
    throw new AppError('We could not issue the referral rewards. Try again.', 500, ERROR_CODES.INTERNAL_ERROR)
  }

  const saved = await insertCustomerReferral(admin, {
    referrer_id: referrer.id,
    referee_id: profile.id,
    invite_code: code,
    referrer_voucher_id: referrerVoucher.id,
    referee_voucher_id: refereeVoucher.id,
  })

  await markInvitePrompted(admin, profile.id)

  await insertNotification(admin, {
    recipient_id: profile.id,
    type: 'referral.joined',
    title: 'Referral reward',
    body: `You joined with a referral. Your voucher ${refereeVoucher.code} is on your Profile.`,
    metadata: { page: 'profile', voucherCode: refereeVoucher.code },
  })
  await insertNotification(admin, {
    recipient_id: referrer.id,
    type: 'referral.invite',
    title: 'Your invite was used',
    body: `Someone joined JRY Rentals with your invite. Your voucher ${referrerVoucher.code} is on your Profile.`,
    metadata: { page: 'profile', voucherCode: referrerVoucher.code },
  })

  await recordAudit(event, admin, {
    action: 'referral.claim',
    entity: 'customer_referrals',
    entityId: saved.uuid,
    next: { inviteCode: code, referrerVoucher: referrerVoucher.code, refereeVoucher: refereeVoucher.code } as unknown as Json,
  })

  return {
    claimed: true,
    refereeVoucherCode: refereeVoucher.code,
    message: 'Referral saved. Your reward voucher is on your Profile.',
  }
}

export async function skipReferral(admin: Client, profileId: number, role: string) {
  if (!canInvite(role)) {
    return { skipped: true }
  }

  const profile = await findInviteProfile(admin, profileId)
  if (profile === 'missing') {
    return { skipped: true }
  }

  await markInvitePrompted(admin, profileId)
  return { skipped: true }
}

export async function getAdminReferralSettings(client: Client): Promise<AdminReferralSettingsResponse> {
  const program = await programState(client)
  return {
    ...program.publicView,
    referrerAmount: program.referrerAmount,
    refereeAmount: program.refereeAmount,
    referrerVoucherUuid: program.settings.referrerVoucherUuid,
    refereeVoucherUuid: program.settings.refereeVoucherUuid,
    walletReady: program.walletReady,
    unavailableReason: program.unavailableReason,
  }
}

export async function saveAdminReferralSettings(
  event: H3Event,
  client: Client,
  input: ReferralProgramSettingsInput,
) {
  const previous = await loadProgram(client)
  const next = {
    enabled: input.enabled,
    referrerAmount: input.referrerAmount,
    refereeAmount: input.refereeAmount,
    referrerVoucherUuid: input.referrerVoucherUuid ?? previous.referrerVoucherUuid,
    refereeVoucherUuid: input.refereeVoucherUuid ?? previous.refereeVoucherUuid,
  }
  await upsertSetting(client, REFERRAL_SETTING_KEY, next as unknown as Json)
  await recordAudit(event, client, {
    action: 'referral.settings.update',
    entity: 'settings',
    entityId: REFERRAL_SETTING_KEY,
    previous: previous as unknown as Json,
    next: next as unknown as Json,
  })

  return getAdminReferralSettings(client)
}

export async function listAdminReferralPage(
  client: Client,
  page: number,
  pageSize: number,
  inviterPage = 1,
  inviterPageSize = 20,
): Promise<AdminReferralListResponse> {
  const from = (page - 1) * pageSize
  const inviterFrom = (inviterPage - 1) * inviterPageSize
  const [result, inviters, codeCount] = await Promise.all([
    listAdminReferrals(client, from, from + pageSize - 1),
    listProfilesWithInviteCode(client, inviterFrom, inviterFrom + inviterPageSize - 1),
    countProfilesWithInviteCode(client),
  ])
  if (result === 'missing' || inviters === 'missing' || codeCount === 'missing') {
    return {
      items: [],
      inviters: [],
      total: 0,
      inviterTotal: 0,
      codeCount: 0,
      page,
      pageSize,
      inviterPage,
      inviterPageSize,
      ready: false,
    }
  }

  const profileIds = [...new Set(result.rows.flatMap(row => [row.referrer_id, row.referee_id]))]
  const voucherIds = [...new Set(result.rows.flatMap(row => [row.referrer_voucher_id, row.referee_voucher_id]).filter((id): id is number => Boolean(id)))]
  const [people, vouchers, invitedCounts] = await Promise.all([
    listProfilesByIds(client, profileIds),
    listVoucherCodesByIds(client, voucherIds),
    countReferralsByReferrerIds(client, inviters.rows.map(row => row.id)),
  ])
  if (invitedCounts === 'missing') {
    return {
      items: [],
      inviters: [],
      total: 0,
      inviterTotal: 0,
      codeCount: 0,
      page,
      pageSize,
      inviterPage,
      inviterPageSize,
      ready: false,
    }
  }
  const names = new Map(people.map(person => [person.id, `${person.first_name} ${person.last_name}`.trim() || 'Customer']))
  const codes = new Map(vouchers.map(voucher => [voucher.id, voucher.code]))

  return {
    ready: true,
    page,
    pageSize,
    inviterPage,
    inviterPageSize,
    total: result.total,
    inviterTotal: inviters.total,
    codeCount,
    inviters: inviters.rows.map(row => ({
      uuid: row.uuid,
      name: `${row.first_name} ${row.last_name}`.trim() || 'Customer',
      inviteCode: row.invite_code,
      invitedCount: invitedCounts.get(row.id) ?? 0,
    })),
    items: result.rows.map(row => ({
      uuid: row.uuid,
      inviteCode: row.invite_code,
      createdAt: row.created_at,
      referrerName: names.get(row.referrer_id) || 'Customer',
      refereeName: names.get(row.referee_id) || 'Customer',
      referrerRewardCode: row.referrer_voucher_id ? codes.get(row.referrer_voucher_id) || null : null,
      refereeRewardCode: row.referee_voucher_id ? codes.get(row.referee_voucher_id) || null : null,
      referrerAmount: row.referrer_amount == null ? null : Number(row.referrer_amount),
      refereeAmount: row.referee_amount == null ? null : Number(row.referee_amount),
    })),
  }
}
