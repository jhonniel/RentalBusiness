import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { REFERRAL_SETUP_MESSAGE } from '../../utils/referral'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export function isMissingReferralSchema(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /invite_code|invite_prompted_at|customer_referrals/i.test(text)
    && (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

function referrals(client: Client) {
  return (client as unknown as SupabaseClient).from('customer_referrals')
}

function profiles(client: Client) {
  return (client as unknown as SupabaseClient).from('profiles')
}

function missingOrThrow(error: { code?: string, message?: string } | null, message: string) {
  if (isMissingReferralSchema(error)) {
    return 'missing' as const
  }
  throw new AppError(message, 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function findInviteProfile(client: Client, profileId: number) {
  const { data, error } = await profiles(client)
    .select('id, uuid, role, invite_code, invite_prompted_at, deleted_at')
    .eq('id', profileId)
    .maybeSingle()

  if (error) {
    return missingOrThrow(error, 'We could not load the referral profile.')
  }

  return data as {
    id: number
    uuid: string
    role: string
    invite_code: string | null
    invite_prompted_at: string | null
    deleted_at: string | null
  } | null
}

export async function findProfileByInviteCode(client: Client, code: string) {
  const { data, error } = await profiles(client)
    .select('id, uuid, role, invite_code, deleted_at')
    .ilike('invite_code', code)
    .maybeSingle()

  if (error) {
    return missingOrThrow(error, 'We could not check that referral code.')
  }

  return data as {
    id: number
    uuid: string
    role: string
    invite_code: string | null
    deleted_at: string | null
  } | null
}

export async function inviteCodeIsTaken(client: Client, code: string) {
  const invite = await findProfileByInviteCode(client, code)
  if (invite === 'missing') {
    return 'missing' as const
  }
  if (invite) {
    return true
  }

  const { data, error } = await profiles(client)
    .select('id')
    .ilike('referral_code', code)
    .limit(1)

  if (error) {
    if (error.code === '42703' || error.code === 'PGRST204') {
      return false
    }
    throw new AppError('We could not check that referral code.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return Boolean(data?.length)
}

export async function saveInviteCode(client: Client, profileId: number, code: string) {
  const { error } = await profiles(client)
    .update({ invite_code: code })
    .eq('id', profileId)
    .is('invite_code', null)

  if (error) {
    if (error.code === '23505' || /invite code must be unique/i.test(error.message || '')) {
      return 'taken' as const
    }
    return missingOrThrow(error, 'We could not save your invite code.')
  }

  return 'saved' as const
}

export async function markInvitePrompted(client: Client, profileId: number) {
  const { error } = await profiles(client)
    .update({ invite_prompted_at: new Date().toISOString() })
    .eq('id', profileId)
    .is('invite_prompted_at', null)

  if (error) {
    return missingOrThrow(error, 'We could not save the referral step.')
  }

  return true
}

export async function customerHasRental(client: Client, customerId: number) {
  const { count, error } = await (client as unknown as SupabaseClient)
    .from('rental_requests')
    .select('id', { count: 'exact', head: true })
    .eq('customer_id', customerId)

  if (error) {
    throw new AppError('We could not check that account.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (count ?? 0) > 0
}

export async function findReferralByReferee(client: Client, refereeId: number) {
  const { data, error } = await referrals(client)
    .select('uuid, referrer_id, referee_id')
    .eq('referee_id', refereeId)
    .maybeSingle()

  if (error) {
    return missingOrThrow(error, 'We could not load that referral.')
  }

  return data as { uuid: string, referrer_id: number, referee_id: number } | null
}

export async function countReferralsByReferrer(client: Client, referrerId: number) {
  const { count, error } = await referrals(client)
    .select('uuid', { count: 'exact', head: true })
    .eq('referrer_id', referrerId)

  if (error) {
    return missingOrThrow(error, 'We could not count referrals.')
  }

  return count ?? 0
}

export async function countReferralsByReferrerIds(client: Client, referrerIds: number[]) {
  const counts = new Map<number, number>()
  if (!referrerIds.length) {
    return counts
  }

  const { data, error } = await referrals(client)
    .select('referrer_id')
    .in('referrer_id', referrerIds)

  if (error) {
    return missingOrThrow(error, 'We could not count referrals.')
  }

  for (const row of data ?? []) {
    const referrerId = (row as { referrer_id: number }).referrer_id
    counts.set(referrerId, (counts.get(referrerId) ?? 0) + 1)
  }

  return counts
}

export async function countProfilesWithInviteCode(client: Client) {
  const { count, error } = await profiles(client)
    .select('id', { count: 'exact', head: true })
    .not('invite_code', 'is', null)
    .is('deleted_at', null)
    .in('role', ['customer', 'commissioner'])

  if (error) {
    return missingOrThrow(error, 'We could not count invite codes.')
  }

  return count ?? 0
}

export async function listProfilesWithInviteCode(client: Client, from: number, to: number) {
  const { data, error, count } = await profiles(client)
    .select('id, uuid, first_name, last_name, invite_code', { count: 'exact' })
    .not('invite_code', 'is', null)
    .is('deleted_at', null)
    .in('role', ['customer', 'commissioner'])
    .order('last_name', { ascending: true })
    .order('first_name', { ascending: true })
    .range(from, to)

  if (error) {
    return missingOrThrow(error, 'We could not load invite codes.')
  }

  return {
    rows: (data ?? []) as Array<{
      id: number
      uuid: string
      first_name: string
      last_name: string
      invite_code: string
    }>,
    total: count ?? 0,
  }
}

export async function insertCustomerReferral(client: Client, values: {
  referrer_id: number
  referee_id: number
  invite_code: string
  referrer_voucher_id: number | null
  referee_voucher_id: number | null
  referrer_amount?: number | null
  referee_amount?: number | null
}) {
  const payload = {
    referrer_id: values.referrer_id,
    referee_id: values.referee_id,
    invite_code: values.invite_code,
    referrer_voucher_id: values.referrer_voucher_id,
    referee_voucher_id: values.referee_voucher_id,
    ...(values.referrer_amount != null ? { referrer_amount: values.referrer_amount } : {}),
    ...(values.referee_amount != null ? { referee_amount: values.referee_amount } : {}),
  }
  const { data, error } = await referrals(client)
    .insert(payload)
    .select('uuid')
    .single()

  if (error) {
    if (error.code === '23505') {
      throw new AppError('This account already used a referral.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    if (isMissingReferralSchema(error)) {
      throw new AppError(REFERRAL_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not save that referral.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data as { uuid: string }
}

export async function listAdminReferrals(client: Client, from: number, to: number) {
  const withAmounts = await referrals(client)
    .select('uuid, invite_code, created_at, referrer_id, referee_id, referrer_voucher_id, referee_voucher_id, referrer_amount, referee_amount', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to)

  const result = withAmounts.error && /referrer_amount|referee_amount/i.test(`${withAmounts.error.code ?? ''} ${withAmounts.error.message ?? ''}`)
    ? await referrals(client)
        .select('uuid, invite_code, created_at, referrer_id, referee_id, referrer_voucher_id, referee_voucher_id', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(from, to)
    : withAmounts

  if (result.error) {
    return missingOrThrow(result.error, 'We could not load referrals.')
  }

  return {
    rows: (result.data ?? []) as Array<{
      uuid: string
      invite_code: string
      created_at: string
      referrer_id: number
      referee_id: number
      referrer_voucher_id: number | null
      referee_voucher_id: number | null
      referrer_amount?: number | null
      referee_amount?: number | null
    }>,
    total: result.count ?? 0,
  }
}

export async function listProfilesByIds(client: Client, ids: number[]) {
  if (!ids.length) {
    return []
  }

  const { data, error } = await profiles(client)
    .select('id, first_name, last_name')
    .in('id', ids)

  if (error) {
    throw new AppError('We could not load referral names.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []) as Array<{ id: number, first_name: string, last_name: string }>
}

export async function listVoucherCodesByIds(client: Client, ids: number[]) {
  if (!ids.length) {
    return []
  }

  const { data, error } = await client
    .from('vouchers')
    .select('id, code')
    .in('id', ids)

  if (error) {
    throw new AppError('We could not load referral rewards.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function countReferralMints(client: Client, namePrefix: string) {
  const { count, error } = await client
    .from('vouchers')
    .select('uuid', { count: 'exact', head: true })
    .like('name', `${namePrefix}%`)

  if (error) {
    throw new AppError('We could not count referral rewards.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}
