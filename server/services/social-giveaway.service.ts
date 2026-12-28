import { createHash, randomInt } from 'node:crypto'
import { takeSharedRateLimit } from './rate-limit.service'
import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type {
  AdminSocialGiveawayResponse,
  PublicSocialGiveawayState,
  SocialGiveawayClaimResult,
  SocialGiveawayDrawResult,
} from '../../types/social-giveaway'
import { calendarDateInZone } from '../../utils/datetime'
import { feedbackRewardLabel } from '../../utils/feedback-reward'
import {
  claimExpiresAt,
  isGiveawayLiveToday,
  pickRandomPoolUuid,
  readSocialGiveawaySettings,
  requiredLinksOpened,
  rollGiveawayWin,
  SOCIAL_GIVEAWAY_SETTING_KEY,
  type SocialGiveawayDrawInput,
  type SocialGiveawaySettingsInput,
} from '../../utils/social-giveaway'
import { generateVoucherCode } from '../../utils/voucher'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { accountEmails } from '../utils/account-email'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findSettingByKey, upsertSetting } from '../repositories/setting.repository'
import { findProfileById, findProfileIdentity } from '../repositories/profile.repository'
import { insertVoucher, updateVoucherByUuid } from '../repositories/voucher.repository'
import { listSocialLinks } from '../repositories/social-link.repository'
import { loadSocialPageSettings } from './social-link.service'
import {
  countActiveWinsOn,
  countAttemptsOn,
  countWinsForTemplate,
  expirePendingWins,
  findAttemptForVisitor,
  findClaimedWinByProfileId,
  findPoolVoucherTemplates,
  findVoucherTemplateById,
  findWinByClaimToken,
  insertAttempt,
  insertWin,
  listWinsForDay,
  markWinClaimed,
  markWinExpired,
  socialGiveawayReady,
  SOCIAL_GIVEAWAY_SETUP_MESSAGE,
} from '../repositories/social-giveaway.repository'

type Client = SupabaseClient<Database>

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

function hashVisitorKey(visitorId: string, ip: string) {
  return createHash('sha256')
    .update(`${visitorId.trim().toLowerCase()}|${ip.trim().toLowerCase()}`)
    .digest('hex')
    .slice(0, 64)
}

async function loadSettings(client: Client) {
  const row = await findSettingByKey(client, SOCIAL_GIVEAWAY_SETTING_KEY)
  return readSocialGiveawaySettings(row?.value)
}

function voucherStillInStock(
  template: { max_redemptions: number | null },
  used: number,
) {
  if (template.max_redemptions == null) {
    return true
  }
  return used < template.max_redemptions
}

async function pickStockedTemplate(client: Client, poolUuids: string[]) {
  const templates = await findPoolVoucherTemplates(client, poolUuids)
  const stocked: typeof templates = []
  for (const template of templates) {
    const used = await countWinsForTemplate(client, template.id)
    if (voucherStillInStock(template, used)) {
      stocked.push(template)
    }
  }
  if (!stocked.length) {
    return null
  }
  const uuid = pickRandomPoolUuid(stocked.map(row => row.uuid), randomInt(0, stocked.length))
  return stocked.find(row => row.uuid === uuid) ?? stocked[0] ?? null
}

export async function getPublicGiveawayState(
  pageCode: string,
  visitorId: string | null,
  ip: string,
): Promise<PublicSocialGiveawayState> {
  const admin = getSupabaseAdminClient()
  const ready = await socialGiveawayReady(admin)
  if (!ready) {
    return {
      live: false,
      requiredLinkUuids: [],
      alreadyAttempted: false,
      winnersRemainingHint: false,
    }
  }

  await expirePendingWins(admin, new Date().toISOString())
  const [page, settings] = await Promise.all([
    loadSocialPageSettings(admin),
    loadSettings(admin),
  ])
  if (!page.code || page.code !== pageCode) {
    throw new AppError('Links page not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const today = calendarDateInZone()
  const live = isGiveawayLiveToday(settings, today)
  let alreadyAttempted = false
  if (visitorId) {
    const existing = await findAttemptForVisitor(admin, today, hashVisitorKey(visitorId, ip))
    alreadyAttempted = Boolean(existing)
  }
  const winnersToday = live ? await countActiveWinsOn(admin, today) : 0

  return {
    live,
    requiredLinkUuids: live ? settings.requiredSocialLinkUuids : [],
    alreadyAttempted,
    winnersRemainingHint: live && winnersToday < settings.maxWinnersPerDay,
  }
}

export async function drawSocialGiveaway(
  event: H3Event,
  input: SocialGiveawayDrawInput,
  ip: string,
  userId: string | null,
): Promise<SocialGiveawayDrawResult> {
  const admin = getSupabaseAdminClient()
  if (!await socialGiveawayReady(admin)) {
    throw new AppError(SOCIAL_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  await expirePendingWins(admin, new Date().toISOString())
  const page = await loadSocialPageSettings(admin)
  if (!page.code || page.code !== input.pageCode) {
    throw new AppError('Links page not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const settings = await loadSettings(admin)
  const today = calendarDateInZone()
  const visitorKey = hashVisitorKey(input.visitorId, ip)

  let profileId: number | null = null
  if (userId) {
    const identity = await findProfileIdentity(admin, userId).catch(() => null)
    profileId = identity?.id ?? null
  }

  if (profileId) {
    const priorClaim = await findClaimedWinByProfileId(admin, profileId)
    if (priorClaim) {
      return {
        outcome: 'blocked',
        message: 'This account already claimed a giveaway voucher. One prize per account.',
      }
    }
  }

  const existing = await findAttemptForVisitor(admin, today, visitorKey)
  if (existing) {
    return {
      outcome: 'blocked',
      message: 'You already tried the giveaway today. Come back tomorrow.',
    }
  }

  if (!isGiveawayLiveToday(settings, today)) {
    return {
      outcome: 'blocked',
      message: 'No giveaway today. Follow us anyway — and check back another day.',
    }
  }

  if (!requiredLinksOpened(settings.requiredSocialLinkUuids, input.openedLinkUuids) || !input.followed) {
    throw new AppError('Open each required social button and confirm you followed.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const links = await listSocialLinks(admin, true)
  const activeUuids = new Set((links ?? []).map(row => String((row as { uuid: string }).uuid)))
  if (!settings.requiredSocialLinkUuids.every(uuid => activeUuids.has(uuid))) {
    throw new AppError('Giveaway links are being updated. Try again shortly.', 409, ERROR_CODES.CONFLICT)
  }

  // The visitor id comes from the browser, so the network address bounds repeat draws.
  if (!await takeSharedRateLimit(`social-giveaway-daily:${ip}`, 20, 24 * 60 * 60_000)) {
    return {
      outcome: 'blocked',
      message: 'Too many giveaway tries from this network today. Come back tomorrow.',
    }
  }

  const winnersSoFar = await countActiveWinsOn(admin, today)
  const won = rollGiveawayWin({
    winChancePercent: settings.winChancePercent,
    winnersSoFar,
    maxWinnersPerDay: settings.maxWinnersPerDay,
    rollUnit: randomInt(0, 10000) / 100,
  })

  if (!won) {
    await insertAttempt(admin, {
      attemptedOn: today,
      visitorKey,
      profileId,
      outcome: 'miss',
      winId: null,
    })
    return {
      outcome: 'miss',
      message: 'Not this time — thanks for following. Try again another day.',
    }
  }

  const template = await pickStockedTemplate(admin, settings.voucherPoolUuids)
  if (!template) {
    await insertAttempt(admin, {
      attemptedOn: today,
      visitorKey,
      profileId,
      outcome: 'miss',
      winId: null,
    })
    return {
      outcome: 'miss',
      message: 'Prizes are paused while stock refreshes. Thanks for following!',
    }
  }

  const win = await insertWin(admin, {
    voucherTemplateId: template.id,
    wonOn: today,
    expiresAt: claimExpiresAt(settings.claimTtlHours),
  })
  await insertAttempt(admin, {
    attemptedOn: today,
    visitorKey,
    profileId,
    outcome: 'win',
    winId: win.id,
  })

  await recordAudit(event, admin, {
    action: 'social_giveaway.win',
    entity: 'social_giveaway_wins',
    entityId: win.uuid,
    next: { wonOn: today, templateUuid: template.uuid } as unknown as Json,
  })

  return {
    outcome: 'win',
    message: userId
      ? 'You won! Save it to this account — the voucher only works when you are signed in as the winner.'
      : 'You won! Create an account (or sign in) to claim — the voucher only works on that account.',
    claimToken: win.claim_token,
    expiresAt: win.expires_at,
    prizeLabel: feedbackRewardLabel({
      discountType: template.discount_type,
      discountValue: Number(template.discount_value),
    }),
  }
}

async function mintGiveawayVoucher(
  client: Client,
  template: NonNullable<Awaited<ReturnType<typeof findVoucherTemplateById>>>,
  ownerProfileId: number,
) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const created = await insertVoucher(client, {
        code: generateVoucherCode(),
        name: `Giveaway · ${template.name}`,
        discount_type: template.discount_type,
        discount_value: template.discount_value,
        max_redemptions: 1,
        min_subtotal: template.min_subtotal,
        starts_on: calendarDateInZone(),
        ends_on: template.ends_on,
        status: 'active',
        first_time_only: Boolean(template.first_time_only),
        owner_profile_id: ownerProfileId,
      })
      const row = await findPoolVoucherTemplates(client, [created.uuid])
      const minted = row[0]
      if (minted) {
        return minted
      }
    }
    catch (error) {
      if (!(error instanceof AppError && error.statusCode === 409)) {
        throw error
      }
    }
  }
  return null
}

export async function claimSocialGiveaway(
  event: H3Event,
  claimToken: string,
  userId: string,
): Promise<SocialGiveawayClaimResult> {
  const admin = getSupabaseAdminClient()
  if (!await socialGiveawayReady(admin)) {
    throw new AppError(SOCIAL_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  await expirePendingWins(admin, new Date().toISOString())
  const identity = await findProfileIdentity(admin, userId)
  if (!identity) {
    throw new AppError('Your profile is not available yet.', 404, ERROR_CODES.NOT_FOUND)
  }

  const win = await findWinByClaimToken(admin, claimToken)
  if (!win) {
    throw new AppError('That prize was not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (win.status === 'claimed') {
    throw new AppError('That prize was already claimed.', 409, ERROR_CODES.CONFLICT)
  }
  if (win.status === 'expired' || Date.parse(win.expires_at) <= Date.now()) {
    if (win.status === 'pending') {
      await markWinExpired(admin, win.id)
    }
    throw new AppError('That prize expired and went back into the pool.', 410, ERROR_CODES.CONFLICT)
  }

  const priorClaim = await findClaimedWinByProfileId(admin, identity.id)
  if (priorClaim) {
    await markWinExpired(admin, win.id)
    throw new AppError(
      'This account already claimed a giveaway voucher. One prize per account.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const template = await findVoucherTemplateById(admin, win.voucher_template_id)
  if (!template || template.status !== 'active') {
    await markWinExpired(admin, win.id)
    throw new AppError('That prize is no longer available.', 409, ERROR_CODES.CONFLICT)
  }

  const used = await countWinsForTemplate(admin, template.id)
  // This pending win already counts in `used`; stock check allows current pending.
  if (template.max_redemptions != null && used > template.max_redemptions) {
    await markWinExpired(admin, win.id)
    throw new AppError('That prize ran out of stock.', 409, ERROR_CODES.CONFLICT)
  }

  const minted = await mintGiveawayVoucher(admin, template, identity.id)
  if (!minted) {
    throw new AppError('We could not create your voucher code. Try again.', 500, ERROR_CODES.INTERNAL_ERROR)
  }

  let claimed
  try {
    claimed = await markWinClaimed(admin, win.id, {
      profileId: identity.id,
      mintedVoucherId: minted.id,
      claimedAt: new Date().toISOString(),
    })
  }
  catch (error) {
    // Unique one-claimed-per-profile raced; return the pending win to the pool
    // and disable the unused minted code.
    await markWinExpired(admin, win.id)
    await updateVoucherByUuid(admin, minted.uuid, { status: 'disabled' }).catch(() => null)
    throw error
  }
  if (!claimed) {
    await updateVoucherByUuid(admin, minted.uuid, { status: 'disabled' }).catch(() => null)
    throw new AppError('That prize was already claimed.', 409, ERROR_CODES.CONFLICT)
  }

  await recordAudit(event, admin, {
    action: 'social_giveaway.claim',
    entity: 'social_giveaway_wins',
    entityId: win.uuid,
    next: { code: minted.code, profileUuid: identity.uuid } as unknown as Json,
  })

  return {
    code: minted.code,
    name: minted.name,
    discountType: minted.discount_type,
    discountValue: Number(minted.discount_value),
    label: feedbackRewardLabel({
      discountType: minted.discount_type,
      discountValue: Number(minted.discount_value),
    }),
  }
}

export async function getAdminSocialGiveaway(client: Client): Promise<AdminSocialGiveawayResponse> {
  const ready = await socialGiveawayReady(client)
  const today = calendarDateInZone()
  if (!ready) {
    return {
      ready: false,
      settings: readSocialGiveawaySettings(null),
      today,
      liveToday: false,
      winnersToday: 0,
      attemptsToday: 0,
      wins: [],
    }
  }

  await expirePendingWins(client, new Date().toISOString())
  const settings = await loadSettings(client)
  const [winnersToday, attemptsToday, wins] = await Promise.all([
    countActiveWinsOn(client, today),
    countAttemptsOn(client, today),
    listWinsForDay(client, today),
  ])

  type WinnerEmbed = {
    uuid?: string
    user_id?: string
    first_name?: string
    last_name?: string
    phone?: string | null
  }

  const winRows = await Promise.all(wins.map(async (row) => {
    const raw = row as Record<string, unknown>
    let winner = first(raw.winner as WinnerEmbed | WinnerEmbed[] | null)
    if (!winner && raw.profile_id != null) {
      const profile = await findProfileById(client, Number(raw.profile_id)).catch(() => null)
      if (profile) {
        winner = {
          uuid: profile.uuid,
          user_id: profile.user_id,
          first_name: profile.first_name,
          last_name: profile.last_name,
          phone: profile.phone,
        }
      }
    }
    return { raw, winner }
  }))

  const emails = await accountEmails(winRows.map(({ winner }) => winner?.user_id ?? null))

  return {
    ready: true,
    settings,
    today,
    liveToday: isGiveawayLiveToday(settings, today),
    winnersToday,
    attemptsToday,
    wins: winRows.map(({ raw, winner }) => {
      const template = first(raw.template as { name?: string, code?: string } | Array<{ name?: string, code?: string }> | null)
      const minted = first(raw.minted as { code?: string } | Array<{ code?: string }> | null)
      const email = winner?.user_id ? (emails.get(winner.user_id) || null) : null
      return {
        uuid: String(raw.uuid),
        claimToken: String(raw.claim_token),
        status: raw.status as 'pending' | 'claimed' | 'expired',
        wonOn: String(raw.won_on),
        expiresAt: String(raw.expires_at),
        claimedAt: (raw.claimed_at as string | null) ?? null,
        prizeName: String(template?.name || 'Voucher'),
        prizeCode: minted?.code ? String(minted.code) : null,
        winner: winner?.uuid
          ? {
              uuid: String(winner.uuid),
              firstName: String(winner.first_name || ''),
              lastName: String(winner.last_name || ''),
              email,
              phone: winner.phone ? String(winner.phone) : null,
            }
          : null,
      }
    }),
  }
}

export async function saveAdminSocialGiveaway(
  event: H3Event,
  client: Client,
  input: SocialGiveawaySettingsInput,
) {
  if (!await socialGiveawayReady(client)) {
    throw new AppError(SOCIAL_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const previous = await loadSettings(client)
  const templates = await findPoolVoucherTemplates(client, input.voucherPoolUuids)
  if (input.enabledOn && templates.length !== input.voucherPoolUuids.length) {
    throw new AppError('Every pool voucher must be an active voucher.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const links = await listSocialLinks(client, false)
  const linkUuids = new Set((links ?? []).map(row => String((row as { uuid: string }).uuid)))
  if (input.requiredSocialLinkUuids.some(uuid => !linkUuids.has(uuid))) {
    throw new AppError('Required social buttons must exist on Social Media.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const normalized = {
    ...input,
    // "Winners on" always means the current Manila calendar day at save time.
    enabledOn: input.enabledOn ? calendarDateInZone() : null,
  }
  await upsertSetting(client, SOCIAL_GIVEAWAY_SETTING_KEY, normalized as unknown as Json)
  await recordAudit(event, client, {
    action: 'social_giveaway.settings.update',
    entity: 'settings',
    entityId: SOCIAL_GIVEAWAY_SETTING_KEY,
    previous: previous as unknown as Json,
    next: normalized as unknown as Json,
  })
  return getAdminSocialGiveaway(client)
}
