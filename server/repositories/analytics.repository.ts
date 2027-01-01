import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

function firstRelation<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

export async function listAnalyticsPayments(client: Client) {
  const { data, error } = await client
    .from('payment_transactions')
    .select('amount, status, paid_at, metadata, rental_id, rental_requests ( starts_on, ends_on, status )')
    .in('status', ['paid', 'refunded'])

  if (error) {
    throw new AppError('We could not load sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).map((row) => {
    const rental = firstRelation(row.rental_requests)
    return {
      amount: row.amount,
      status: row.status,
      paid_at: row.paid_at,
      metadata: row.metadata,
      rental_id: row.rental_id,
      rentalStartsOn: rental?.starts_on ?? null,
      rentalEndsOn: rental?.ends_on ?? null,
      rentalStatus: rental?.status ?? null,
    }
  })
}

export async function listAnalyticsRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select('uuid, code, status, starts_on, ends_on, pickup_at, return_at')

  if (error) {
    throw new AppError('We could not load rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsExpenses(client: Client) {
  const { data, error } = await client
    .from('expenses')
    .select('uuid, name, category, amount, status, incurred_on, rental_id')
    .order('incurred_on', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw new AppError('We could not load expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRentalStatuses(client: Client, rentalIds: number[]) {
  if (!rentalIds.length) {
    return []
  }

  const { data, error } = await client
    .from('rental_requests')
    .select('id, status, starts_on, ends_on, total_amount, deposit_amount, payment_transactions ( amount, status, paid_at, created_at, metadata )')
    .in('id', rentalIds)

  if (error) {
    throw new AppError('We could not load rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listApprovedRentalDates(client: Client, rentalIds: number[]) {
  if (!rentalIds.length) {
    return []
  }

  const { data, error } = await client
    .from('rental_status_history')
    .select('rental_id, created_at')
    .eq('to_status', 'approved')
    .in('rental_id', rentalIds)
    .order('created_at', { ascending: true })

  if (error) {
    throw new AppError('We could not load rental history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listCompletedRentalDates(client: Client, rentalIds: number[]) {
  if (!rentalIds.length) {
    return []
  }

  const { data, error } = await client
    .from('rental_status_history')
    .select('rental_id, created_at')
    .eq('to_status', 'completed')
    .in('rental_id', rentalIds)
    .order('created_at', { ascending: false })

  if (error) {
    throw new AppError('We could not load rental history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRecurringExpenses(client: Client) {
  const { data, error } = await client
    .from('recurring_expenses')
    .select('uuid, name, amount, status, next_occurrence_on')
    .eq('status', 'active')
    .order('next_occurrence_on', { ascending: true })

  if (error) {
    throw new AppError('We could not load recurring expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsProducts(client: Client) {
  const { data, error } = await client
    .from('products')
    .select('uuid, name, quantity, replacement_value, damaged_quantity, maintenance_quantity, lost_quantity')
    .neq('status', 'archived')

  if (error) {
    throw new AppError('We could not load inventory value.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRentalItems(client: Client) {
  let { data, error } = await client
    .from('rental_items')
    .select(`
      quantity,
      line_total,
      booked_on_sale,
      rental_requests ( uuid, status, starts_on, ends_on, pickup_at, return_at ),
      products ( uuid, slug, name, sku )
    `)

  if (error && /booked_on_sale/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
    ;({ data, error } = await client
      .from('rental_items')
      .select(`
        quantity,
        line_total,
        rental_requests ( uuid, status, starts_on, ends_on, pickup_at, return_at ),
        products ( uuid, slug, name, sku )
      `))
  }

  if (error) {
    throw new AppError('We could not load product rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

const OPEN_MONEY_RENTAL_SELECT = `
      id,
      status,
      total_amount,
      deposit_amount,
      payment_transactions ( amount, status, paid_at, created_at, metadata )
    `

const OPEN_MONEY_RENTAL_SELECT_WITH_ARCHIVE = `
      id,
      status,
      total_amount,
      deposit_amount,
      archived_at,
      payment_transactions ( amount, status, paid_at, created_at, metadata )
    `

function isMissingArchivedAt(error: { code?: string, message?: string } | null) {
  return Boolean(error && /archived_at/i.test(`${error.code ?? ''} ${error.message ?? ''}`))
}

/** Bookings that can still owe rent or hold a deposit. Draft, pending, completed, cancelled, rejected, and archived rows stay out of unpaid rent. */
export async function listOpenMoneyRentals(client: Client) {
  let { data, error } = await client
    .from('rental_requests')
    .select(OPEN_MONEY_RENTAL_SELECT_WITH_ARCHIVE)
    .not('status', 'in', '(draft,cancelled,rejected)')
    .is('archived_at', null)

  if (error && isMissingArchivedAt(error)) {
    ;({ data, error } = await client
      .from('rental_requests')
      .select(OPEN_MONEY_RENTAL_SELECT)
      .not('status', 'in', '(draft,cancelled,rejected)'))
  }

  if (error) {
    throw new AppError('We could not load open rental balances.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Bookings in a start-date window for Promo Sale actual-sales comparison. */
export async function listPromoSaleRentals(client: Client, startsOn: string, endsOn: string) {
  let { data, error } = await client
    .from('rental_requests')
    .select(`
      id,
      uuid,
      status,
      starts_on,
      ends_on,
      total_amount,
      deposit_amount,
      commission_amount,
      commissioner_id,
      payment_transactions ( amount, status, paid_at, created_at, metadata ),
      rental_items ( booked_on_sale )
    `)
    .lte('starts_on', endsOn)
    .gte('ends_on', startsOn)
    .not('status', 'in', '(draft,cancelled,rejected)')

  if (error && /booked_on_sale/i.test(`${error.code ?? ''} ${error.message ?? ''}`)) {
    ;({ data, error } = await client
      .from('rental_requests')
      .select(`
        id,
        uuid,
        status,
        starts_on,
        ends_on,
        total_amount,
        deposit_amount,
        commission_amount,
        commissioner_id,
        payment_transactions ( amount, status, paid_at, created_at, metadata ),
        rental_items ( uuid )
      `)
      .lte('starts_on', endsOn)
      .gte('ends_on', startsOn)
      .not('status', 'in', '(draft,cancelled,rejected)'))
  }

  if (error) {
    throw new AppError('We could not load promo sale bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Open bookings that can still convert into month sales. */
export async function listGoalPipelineRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      id,
      uuid,
      code,
      status,
      total_amount,
      deposit_amount,
      starts_on,
      payment_transactions ( amount, status, paid_at, created_at, metadata )
    `)
    .in('status', ['pending', 'awaiting_payment', 'paid'])
    .order('created_at', { ascending: false })
    .limit(80)

  if (error) {
    throw new AppError('We could not load the sales pipeline.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsCommissions(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      commission_amount,
      status,
      commissioner:profiles!rental_requests_commissioner_id_fkey ( uuid, first_name, last_name )
    `)
    .not('commissioner_id', 'is', null)
    .gt('commission_amount', 0)

  if (error) {
    throw new AppError('We could not load commissioner commissions.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Rentals with a commissioner, for attributing MTD sales toward the goal. */
export async function listGoalCommissionerRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      id,
      status,
      commissioner:profiles!rental_requests_commissioner_id_fkey ( uuid, first_name, last_name )
    `)
    .not('commissioner_id', 'is', null)

  if (error) {
    throw new AppError('We could not load commissioner bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function countCustomerProfiles(client: Client) {
  const { count, error } = await client
    .from('profiles')
    .select('uuid', { count: 'exact', head: true })
    .eq('role', 'customer')

  if (error) {
    throw new AppError('We could not count customers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}

export async function listAnalyticsAddons(client: Client) {
  const { data, error } = await client
    .from('addons')
    .select('uuid, name, quantity')
    .eq('status', 'active')

  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return []
    }
    throw new AppError('We could not load add-on stock.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsAddonItems(client: Client) {
  const { data, error } = await client
    .from('rental_addon_items')
    .select(`
      quantity,
      rental_requests ( status, starts_on, ends_on, pickup_at, return_at ),
      addons ( uuid, name )
    `)

  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') {
      return []
    }
    throw new AppError('We could not load booking add-ons.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

const COMMISSIONER_SALE_SELECT = `
  id,
  uuid,
  commissioner_id,
  starts_on,
  ends_on,
  billing_unit,
  total_amount,
  discount_amount,
  wallet_amount,
  hosted_listing,
  hosted_floor_daily,
  rental_items (
    quantity,
    daily_price,
    line_total,
    billing_unit,
    products ( commissioner_daily_price, long_stay_less, long_stay_min_days )
  ),
  rental_addon_items ( line_total )
`

const COMMISSIONER_SALE_SELECT_NO_HOSTED = `
  id,
  uuid,
  commissioner_id,
  starts_on,
  ends_on,
  billing_unit,
  total_amount,
  discount_amount,
  wallet_amount,
  rental_items (
    quantity,
    daily_price,
    line_total,
    billing_unit,
    products ( commissioner_daily_price )
  ),
  rental_addon_items ( line_total )
`

const COMMISSIONER_SALE_SELECT_BASIC = `
  id,
  uuid,
  commissioner_id,
  starts_on,
  ends_on,
  billing_unit,
  total_amount,
  discount_amount,
  rental_items (
    quantity,
    daily_price,
    line_total,
    billing_unit,
    products ( uuid )
  )
`

function missingCommissionerSaleColumn(error: { code?: string, message?: string } | null) {
  const text = `${error?.code ?? ''} ${error?.message ?? ''}`
  return /hosted_listing|hosted_floor_daily|commissioner_daily_price|wallet_amount|rental_addon_items|long_stay_less|long_stay_min_days/i.test(text)
}

/** Commissioner bookings used to count shop sales at the commissioner price. */
export async function listCommissionerSaleBookings(client: Client) {
  const load = (select: string) => client
    .from('rental_requests')
    .select(select)
    .not('commissioner_id', 'is', null)

  let { data, error } = await load(COMMISSIONER_SALE_SELECT)
  if (error && missingCommissionerSaleColumn(error)) {
    ;({ data, error } = await load(COMMISSIONER_SALE_SELECT_NO_HOSTED))
  }
  if (error && missingCommissionerSaleColumn(error)) {
    ;({ data, error } = await load(COMMISSIONER_SALE_SELECT_BASIC))
  }

  if (error) {
    throw new AppError('We could not load commissioner sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []) as Array<Record<string, unknown>>
}
