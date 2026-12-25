import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { VoucherDiscountType, VoucherStatus } from '../../utils/constants'
import type { VoucherUsageRedemption } from '../../utils/voucher'
import { VOUCHER_MOST_USED_LIMIT } from '../../utils/voucher'
import { AppError, ERROR_CODES } from '../utils/errors'

const USAGE_PAGE_SIZE = 500

type Client = SupabaseClient<Database>

const VOUCHER_SELECT = `
  uuid,
  code,
  name,
  discount_type,
  discount_value,
  max_redemptions,
  redeemed_count,
  min_subtotal,
  starts_on,
  ends_on,
  status,
  first_time_only,
  owner_profile_id,
  created_at
`

export async function listVouchers(client: Client, filters: {
  search?: string
  status?: VoucherStatus
  from: number
  to: number
}) {
  let query = client
    .from('vouchers')
    .select(VOUCHER_SELECT, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(filters.from, filters.to)

  if (filters.status) {
    query = query.eq('status', filters.status)
  }

  if (filters.search) {
    query = query.or(`code.ilike.%${filters.search}%,name.ilike.%${filters.search}%`)
  }

  const { data, error, count } = await query
  if (error) {
    throw new AppError('We could not load vouchers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return { rows: data ?? [], total: count ?? 0 }
}

/** Global voucher stats for the admin Vouchers page (not limited to the current page). */
export async function summarizeAdminVouchers(client: Client) {
  const [active, feedback, giveaway, redemptions] = await Promise.all([
    client.from('vouchers').select('uuid', { count: 'exact', head: true }).eq('status', 'active'),
    client.from('vouchers').select('uuid', { count: 'exact', head: true }).like('name', 'Feedback ·%'),
    client.from('vouchers').select('uuid', { count: 'exact', head: true }).like('name', 'Giveaway ·%'),
    client.from('voucher_redemptions').select('uuid', { count: 'exact', head: true }),
  ])

  if (active.error || feedback.error || giveaway.error || redemptions.error) {
    throw new AppError('We could not load voucher totals.', 500, ERROR_CODES.INTERNAL_ERROR, {
      cause: active.error || feedback.error || giveaway.error || redemptions.error,
    })
  }

  const feedbackGiven = feedback.count ?? 0
  const giveawayGiven = giveaway.count ?? 0
  return {
    active: active.count ?? 0,
    feedbackGiven,
    giveawayGiven,
    given: feedbackGiven + giveawayGiven,
    timesUsed: redemptions.count ?? 0,
  }
}

function redemptionDiscountType(value: unknown): VoucherDiscountType | null {
  const voucher = Array.isArray(value) ? value[0] : value
  if (!voucher || typeof voucher !== 'object' || !('discount_type' in voucher)) {
    return null
  }
  const discountType = (voucher as { discount_type?: string }).discount_type
  return discountType === 'percent' || discountType === 'fixed' ? discountType : null
}

/** Shop-wide voucher usage rows for the admin dashboard charts. Pages on the server. */
export async function loadAdminVoucherUsage(client: Client) {
  const [total, used, mostUsed] = await Promise.all([
    client.from('vouchers').select('uuid', { count: 'exact', head: true }),
    client.from('vouchers').select('uuid', { count: 'exact', head: true }).gt('redeemed_count', 0),
    client
      .from('vouchers')
      .select('uuid, code, name, redeemed_count, discount_type')
      .gt('redeemed_count', 0)
      .order('redeemed_count', { ascending: false })
      .order('code', { ascending: true })
      .limit(VOUCHER_MOST_USED_LIMIT),
  ])

  if (total.error || used.error || mostUsed.error) {
    throw new AppError('We could not load voucher usage.', 500, ERROR_CODES.INTERNAL_ERROR, {
      cause: total.error || used.error || mostUsed.error,
    })
  }

  const redemptions: VoucherUsageRedemption[] = []
  for (let from = 0; ; from += USAGE_PAGE_SIZE) {
    const { data, error } = await client
      .from('voucher_redemptions')
      .select('name, discount_amount, redeemed_at, vouchers(discount_type)')
      .order('redeemed_at', { ascending: true })
      .range(from, from + USAGE_PAGE_SIZE - 1)

    if (error) {
      throw new AppError('We could not load voucher usage.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
    }

    for (const row of data ?? []) {
      redemptions.push({
        name: row.name,
        discountAmount: Number(row.discount_amount),
        redeemedAt: row.redeemed_at,
        discountType: redemptionDiscountType(row.vouchers),
      })
    }

    if ((data ?? []).length < USAGE_PAGE_SIZE) {
      break
    }
  }

  return {
    totalVouchers: total.count ?? 0,
    usedCodes: used.count ?? 0,
    mostUsed: (mostUsed.data ?? []).map(row => ({
      uuid: row.uuid,
      code: row.code,
      name: row.name,
      redeemed_count: row.redeemed_count,
      discount_type: row.discount_type as VoucherDiscountType,
    })),
    redemptions,
  }
}

/**
 * Active personal codes of one customer (feedback thank-you, giveaway prize), newest first.
 * `earnedVoucherIds` adds codes the customer earned before vouchers carried an owner.
 */
export async function listActiveVouchersByOwner(
  client: Client,
  ownerProfileId: number,
  earnedVoucherIds: number[] = [],
  limit = 20,
) {
  const query = client
    .from('vouchers')
    .select(VOUCHER_SELECT)
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(limit)

  // Both values are numbers resolved on the server, never text from the request.
  const { data, error } = await (earnedVoucherIds.length
    ? query.or(`owner_profile_id.eq.${ownerProfileId},id.in.(${earnedVoucherIds.join(',')})`)
    : query.eq('owner_profile_id', ownerProfileId))

  if (error) {
    throw new AppError('We could not load your vouchers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function findVoucherByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('vouchers')
    .select(VOUCHER_SELECT)
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that voucher.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function findVoucherByCode(client: Client, code: string) {
  const { data, error } = await client
    .from('vouchers')
    .select(`id, ${VOUCHER_SELECT}`)
    .eq('code', code)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not check that voucher.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function insertVoucher(client: Client, values: Database['public']['Tables']['vouchers']['Insert']) {
  const { data, error } = await client
    .from('vouchers')
    .insert(values)
    .select(VOUCHER_SELECT)
    .single()

  if (error || !data) {
    if (error?.code === '23505') {
      throw new AppError('That voucher code is already in use.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not save that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function updateVoucherByUuid(
  client: Client,
  uuid: string,
  values: Database['public']['Tables']['vouchers']['Update'],
) {
  const { data, error } = await client
    .from('vouchers')
    .update(values)
    .eq('uuid', uuid)
    .select(VOUCHER_SELECT)
    .single()

  if (error || !data) {
    if (error?.code === '23505') {
      throw new AppError('That voucher code is already in use.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not update that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function incrementVoucherRedemption(client: Client, voucherId: number, maxRedemptions: number | null) {
  const { data: current, error: loadError } = await client
    .from('vouchers')
    .select('redeemed_count')
    .eq('id', voucherId)
    .single()

  if (loadError || !current) {
    throw new AppError('We could not update that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: loadError })
  }

  if (maxRedemptions !== null && current.redeemed_count >= maxRedemptions) {
    throw new AppError('That voucher has already been used up.', 409, ERROR_CODES.CONFLICT)
  }

  const { error } = await client
    .from('vouchers')
    .update({ redeemed_count: current.redeemed_count + 1 })
    .eq('id', voucherId)

  if (error) {
    throw new AppError('We could not update that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function decrementVoucherRedemption(client: Client, voucherId: number) {
  const { data: current, error: loadError } = await client
    .from('vouchers')
    .select('redeemed_count')
    .eq('id', voucherId)
    .single()

  if (loadError || !current) {
    return
  }

  await client
    .from('vouchers')
    .update({ redeemed_count: Math.max(0, current.redeemed_count - 1) })
    .eq('id', voucherId)
}

export async function findRedemptionByRentalId(client: Client, rentalId: number) {
  const { data, error } = await client
    .from('voucher_redemptions')
    .select('uuid, voucher_id, code, name, discount_amount')
    .eq('rental_id', rentalId)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that voucher.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function insertRedemption(client: Client, values: Database['public']['Tables']['voucher_redemptions']['Insert']) {
  const { data, error } = await client
    .from('voucher_redemptions')
    .insert(values)
    .select('uuid, code, name, discount_amount')
    .single()

  if (error || !data) {
    throw new AppError('We could not apply that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function deleteRedemptionByRentalId(client: Client, rentalId: number) {
  const { error } = await client
    .from('voucher_redemptions')
    .delete()
    .eq('rental_id', rentalId)

  if (error) {
    throw new AppError('We could not remove that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}
