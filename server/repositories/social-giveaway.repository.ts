import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export const SOCIAL_GIVEAWAY_SETUP_MESSAGE
  = 'Paste the social giveaway SQL in Supabase to turn on Social QR giveaways.'

function table(client: Client, name: 'social_giveaway_wins' | 'social_giveaway_attempts') {
  return (client as unknown as SupabaseClient).from(name)
}

function vouchers(client: Client) {
  return (client as unknown as SupabaseClient).from('vouchers')
}

export function isMissingGiveawayTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function failure(message: string, error: { code?: string, message?: string } | null): never {
  if (isMissingGiveawayTable(error)) {
    throw new AppError(SOCIAL_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function socialGiveawayReady(client: Client) {
  const { error } = await table(client, 'social_giveaway_wins').select('uuid').limit(1)
  return !isMissingGiveawayTable(error)
}

export async function countActiveWinsOn(client: Client, wonOn: string) {
  const { count, error } = await table(client, 'social_giveaway_wins')
    .select('uuid', { count: 'exact', head: true })
    .eq('won_on', wonOn)
    .in('status', ['pending', 'claimed'])

  if (isMissingGiveawayTable(error)) {
    return 0
  }
  if (error) {
    failure('We could not count giveaway winners.', error)
  }
  return count ?? 0
}

export async function countAttemptsOn(client: Client, attemptedOn: string) {
  const { count, error } = await table(client, 'social_giveaway_attempts')
    .select('uuid', { count: 'exact', head: true })
    .eq('attempted_on', attemptedOn)

  if (isMissingGiveawayTable(error)) {
    return 0
  }
  if (error) {
    failure('We could not count giveaway attempts.', error)
  }
  return count ?? 0
}

export async function findAttemptForVisitor(client: Client, attemptedOn: string, visitorKey: string) {
  const { data, error } = await table(client, 'social_giveaway_attempts')
    .select('uuid, outcome, win_id')
    .eq('attempted_on', attemptedOn)
    .eq('visitor_key', visitorKey)
    .maybeSingle()

  if (isMissingGiveawayTable(error)) {
    return null
  }
  if (error) {
    failure('We could not check your giveaway attempt.', error)
  }
  return data as { uuid: string, outcome: string, win_id: number | null } | null
}

export async function expirePendingWins(client: Client, nowIso: string) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .update({ status: 'expired' })
    .eq('status', 'pending')
    .lt('expires_at', nowIso)
    .select('id')

  if (isMissingGiveawayTable(error)) {
    return 0
  }
  if (error) {
    failure('We could not expire giveaway wins.', error)
  }
  return (data ?? []).length
}

export async function insertWin(client: Client, values: {
  voucherTemplateId: number
  wonOn: string
  expiresAt: string
}) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .insert({
      voucher_template_id: values.voucherTemplateId,
      won_on: values.wonOn,
      expires_at: values.expiresAt,
      status: 'pending',
    })
    .select('id, uuid, claim_token, expires_at, voucher_template_id')
    .single()

  if (error || !data) {
    failure('We could not record that win.', error)
  }
  return data as {
    id: number
    uuid: string
    claim_token: string
    expires_at: string
    voucher_template_id: number
  }
}

export async function insertAttempt(client: Client, values: {
  attemptedOn: string
  visitorKey: string
  profileId: number | null
  outcome: 'miss' | 'win' | 'blocked'
  winId: number | null
}) {
  const { data, error } = await table(client, 'social_giveaway_attempts')
    .insert({
      attempted_on: values.attemptedOn,
      visitor_key: values.visitorKey,
      profile_id: values.profileId,
      outcome: values.outcome,
      win_id: values.winId,
    })
    .select('uuid, outcome')
    .single()

  if (error?.code === '23505') {
    throw new AppError('You already tried the giveaway today.', 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error || !data) {
    failure('We could not save that giveaway attempt.', error)
  }
  return data as { uuid: string, outcome: string }
}

export async function findWinByClaimToken(client: Client, claimToken: string) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .select('id, uuid, claim_token, status, expires_at, voucher_template_id, minted_voucher_id, profile_id, won_on')
    .eq('claim_token', claimToken)
    .maybeSingle()

  if (isMissingGiveawayTable(error)) {
    return null
  }
  if (error) {
    failure('We could not load that prize.', error)
  }
  return data as {
    id: number
    uuid: string
    claim_token: string
    status: string
    expires_at: string
    voucher_template_id: number
    minted_voucher_id: number | null
    profile_id: number | null
    won_on: string
  } | null
}

export async function findClaimedWinByProfileId(client: Client, profileId: number) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .select('uuid, claimed_at')
    .eq('profile_id', profileId)
    .eq('status', 'claimed')
    .maybeSingle()

  if (isMissingGiveawayTable(error)) {
    return null
  }
  if (error) {
    failure('We could not check prior giveaway wins.', error)
  }
  return data as { uuid: string, claimed_at: string | null } | null
}

export async function markWinClaimed(client: Client, winId: number, values: {
  profileId: number
  mintedVoucherId: number
  claimedAt: string
}) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .update({
      status: 'claimed',
      profile_id: values.profileId,
      minted_voucher_id: values.mintedVoucherId,
      claimed_at: values.claimedAt,
    })
    .eq('id', winId)
    .eq('status', 'pending')
    .select('uuid')
    .maybeSingle()

  if (error?.code === '23505') {
    throw new AppError(
      'This account already claimed a giveaway voucher. One prize per account.',
      409,
      ERROR_CODES.CONFLICT,
      { cause: error },
    )
  }
  if (error) {
    failure('We could not claim that prize.', error)
  }
  return data
}

export async function markWinExpired(client: Client, winId: number) {
  const { error } = await table(client, 'social_giveaway_wins')
    .update({ status: 'expired' })
    .eq('id', winId)
    .eq('status', 'pending')

  if (error && !isMissingGiveawayTable(error)) {
    failure('We could not expire that prize.', error)
  }
}

export async function listWinsForDay(client: Client, wonOn: string) {
  const { data, error } = await table(client, 'social_giveaway_wins')
    .select(`
      uuid,
      claim_token,
      status,
      won_on,
      expires_at,
      claimed_at,
      profile_id,
      voucher_template_id,
      minted_voucher_id,
      template:vouchers!social_giveaway_wins_voucher_template_id_fkey ( name, code ),
      minted:vouchers!social_giveaway_wins_minted_voucher_id_fkey ( code ),
      winner:profiles!social_giveaway_wins_profile_id_fkey ( uuid, user_id, first_name, last_name, phone )
    `)
    .eq('won_on', wonOn)
    .order('created_at', { ascending: false })
    .limit(50)

  if (isMissingGiveawayTable(error)) {
    return []
  }
  if (error) {
    // Fallback without embeds if FK names differ
    const plain = await table(client, 'social_giveaway_wins')
      .select('uuid, claim_token, status, won_on, expires_at, claimed_at, profile_id, voucher_template_id, minted_voucher_id')
      .eq('won_on', wonOn)
      .order('created_at', { ascending: false })
      .limit(50)
    if (plain.error) {
      failure('We could not load giveaway wins.', plain.error)
    }
    return (plain.data ?? []).map(row => ({
      ...(row as Record<string, unknown>),
      template: null,
      minted: null,
      winner: null,
    }))
  }
  return data ?? []
}

export async function findPoolVoucherTemplates(client: Client, uuids: string[]) {
  if (!uuids.length) {
    return [] as Array<{
      id: number
      uuid: string
      code: string
      name: string
      discount_type: 'percent' | 'fixed'
      discount_value: number
      max_redemptions: number | null
      redeemed_count: number
      min_subtotal: number
      starts_on: string | null
      ends_on: string | null
      status: string
      first_time_only?: boolean
    }>
  }

  const { data, error } = await vouchers(client)
    .select('id, uuid, code, name, discount_type, discount_value, max_redemptions, redeemed_count, min_subtotal, starts_on, ends_on, status, first_time_only')
    .in('uuid', uuids)
    .eq('status', 'active')

  if (error) {
    failure('We could not load giveaway vouchers.', error)
  }
  return (data ?? []) as Array<{
    id: number
    uuid: string
    code: string
    name: string
    discount_type: 'percent' | 'fixed'
    discount_value: number
    max_redemptions: number | null
    redeemed_count: number
    min_subtotal: number
    starts_on: string | null
    ends_on: string | null
    status: string
    first_time_only?: boolean
  }>
}

export async function countWinsForTemplate(client: Client, templateId: number) {
  const { count, error } = await table(client, 'social_giveaway_wins')
    .select('uuid', { count: 'exact', head: true })
    .eq('voucher_template_id', templateId)
    .in('status', ['pending', 'claimed'])

  if (isMissingGiveawayTable(error)) {
    return 0
  }
  if (error) {
    failure('We could not check voucher stock.', error)
  }
  return count ?? 0
}

export async function findVoucherTemplateById(client: Client, id: number) {
  const { data, error } = await vouchers(client)
    .select('id, uuid, code, name, discount_type, discount_value, max_redemptions, redeemed_count, min_subtotal, starts_on, ends_on, status, first_time_only')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    failure('We could not load that voucher.', error)
  }
  return data as {
    id: number
    uuid: string
    code: string
    name: string
    discount_type: 'percent' | 'fixed'
    discount_value: number
    max_redemptions: number | null
    redeemed_count: number
    min_subtotal: number
    starts_on: string | null
    ends_on: string | null
    status: string
    first_time_only?: boolean
  } | null
}
