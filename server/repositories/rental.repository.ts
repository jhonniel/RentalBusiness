import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminRentalGroup, CalendarRentalStatus, RentalStatus } from '../../utils/constants'
import { BOOKED_RENTAL_STATUSES, CALENDAR_RENTAL_STATUSES, CANCELLED_RENTAL_STATUSES, DONE_RENTAL_STATUSES, OUT_RENTAL_STATUSES } from '../../utils/constants'
import { calendarDateInZone } from '../../utils/datetime'
import { addCalendarDays } from '../../utils/expense'
import { rentalCodeCandidates, type RentalHistoryRow } from '../../utils/rental'
import { businessDateTimeToUtc } from '../../utils/rental-window'
import { AppError, ERROR_CODES, queryLoadError } from '../utils/errors'
import { isSessionClient } from '../utils/session-client'
import { listRentalAddonItems } from './addon.repository'

type Client = SupabaseClient<Database>

export const RENTAL_BOOKED_ON_SALE_SETUP_MESSAGE
  = 'Paste the rental sale badge SQL (20261212020000_rental_item_booked_on_sale.sql) in Supabase to mark bookings made during a sale.'

const RENTAL_SELECT = `
  id,
  customer_id,
  uuid,
  code,
  status,
  starts_on,
  ends_on,
  pickup_at,
  return_at,
  billing_unit,
  billed_hours,
  subtotal,
  deposit_amount,
  discount_amount,
  wallet_amount,
  tax_amount,
  total_amount,
  notes,
  created_at,
  archived_at,
  commissioner_id,
  commission_per_day,
  commission_amount,
  commissioner:profiles!rental_requests_commissioner_id_fkey (
    uuid,
    first_name,
    last_name
  ),
  rental_identity_verifications (
    submitted_at
  ),
  rental_items (
    uuid,
    quantity,
    daily_price,
    line_total,
    billing_unit,
    billed_hours,
    hourly_price,
    booked_on_sale,
    products (
      uuid,
      slug,
      name,
      sku,
      deposit_amount,
      late_fee,
      hourly_late_fee,
      hourly_enabled,
      hourly_price,
      replacement_value
    )
  ),
  waiver_acceptances (
    uuid,
    signer_name,
    signer_email,
    signer_phone,
    accepted_at,
    privacy_policy_version,
    terms_version,
    waiver_versions (
      uuid,
      version,
      title,
      body
    )
  ),
  payment_transactions (
    uuid,
    amount,
    currency,
    provider,
    status,
    payment_method,
    paid_at,
    metadata,
    created_at
  ),
  receipts (
    uuid,
    receipt_number,
    issued_at,
    snapshot
  ),
  voucher_redemptions (
    uuid,
    code,
    name,
    discount_amount
  ),
  profiles!rental_requests_customer_id_fkey (
    uuid,
    first_name,
    last_name,
    phone
  )
`

let includeBookedOnSale = true
let includeArchivedAt = true
let includeWalletAmount = true
let activeRentalSelect = RENTAL_SELECT

function isMissingColumn(error: { code?: string, message?: string } | null, column: string) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return new RegExp(column, 'i').test(text)
    && (error.code === '42703' || error.code === 'PGRST204' || /column|schema cache/i.test(text))
}

function isMissingBookedOnSaleColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, 'booked_on_sale')
}

function rentalSelectFor(includeSale: boolean, includeArchive: boolean, includeWallet: boolean) {
  let select = RENTAL_SELECT
  if (!includeSale) {
    select = select.replace(/\n\s*booked_on_sale,/, '\n')
  }
  if (!includeArchive) {
    select = select.replace(/\n\s*archived_at,/, '\n')
  }
  if (!includeWallet) {
    select = select.replace(/\n\s*wallet_amount,/, '\n')
  }
  return select
}

function rentalSelectClause(client: Client) {
  return isSessionClient(client)
    ? activeRentalSelect.replace(/\n\s*commission_per_day,\n\s*commission_amount,/, '')
    : activeRentalSelect
}

let rentalSelectReady: Promise<void> | null = null
let lastSelectProbeAt = 0
const SELECT_REPROBE_MS = 15_000

/** Probe once; if a column was missing, re-check later so pasting the SQL mid-session recovers. */
async function ensureRentalSelect(client: Client) {
  if (
    (!includeBookedOnSale || !includeArchivedAt || !includeWalletAmount)
    && Date.now() - lastSelectProbeAt >= SELECT_REPROBE_MS
  ) {
    rentalSelectReady = null
  }
  if (!rentalSelectReady) {
    lastSelectProbeAt = Date.now()
    rentalSelectReady = (async () => {
      const [{ error: saleError }, { error: archiveError }, { error: walletError }] = await Promise.all([
        client.from('rental_items').select('booked_on_sale').limit(1),
        client.from('rental_requests').select('archived_at').limit(1),
        client.from('rental_requests').select('wallet_amount').limit(1),
      ])
      includeBookedOnSale = !isMissingBookedOnSaleColumn(saleError)
      includeArchivedAt = !isMissingColumn(archiveError, 'archived_at')
      includeWalletAmount = !isMissingColumn(walletError, 'wallet_amount')
      activeRentalSelect = rentalSelectFor(includeBookedOnSale, includeArchivedAt, includeWalletAmount)
    })()
  }
  await rentalSelectReady
}

export function rentalArchiveColumnReady() {
  return includeArchivedAt
}

export function rentalWalletColumnReady() {
  return includeWalletAmount
}

const CALENDAR_SELECT = `
  id,
  uuid,
  code,
  status,
  starts_on,
  ends_on,
  pickup_at,
  return_at,
  rental_items (
    products (
      name
    )
  ),
  profiles!rental_requests_customer_id_fkey (
    first_name,
    last_name
  )
`

export async function insertRentalRequest(client: Client, values: Database['public']['Tables']['rental_requests']['Insert']) {
  const { data, error } = await client
    .from('rental_requests')
    .insert(values)
    .select('id, uuid, code')
    .single()

  if (error || !data) {
    throw new AppError('We could not create that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function insertRentalItem(client: Client, values: Database['public']['Tables']['rental_items']['Insert']) {
  await ensureRentalSelect(client)
  const payload = !includeBookedOnSale
    ? (({ booked_on_sale: _bookedOnSale, ...rest }) => rest)(values)
    : values

  const { data, error } = await client
    .from('rental_items')
    .insert(payload)
    .select('uuid')
    .single()

  if (error || !data) {
    throw new AppError('We could not add that equipment to the rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function deleteRentalById(client: Client, id: number) {
  const { error } = await client
    .from('rental_requests')
    .delete()
    .eq('id', id)

  if (error) {
    throw new AppError('We could not remove that draft rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function deleteRentalByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('rental_requests')
    .delete()
    .eq('uuid', uuid)
    .select('uuid')
    .maybeSingle()

  if (error) {
    throw new AppError('We could not delete that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  if (!data) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
}

export async function updateRentalDiscount(client: Client, uuid: string, values: {
  discountAmount: number
  totalAmount: number
  walletAmount?: number
}) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .update({
      discount_amount: values.discountAmount,
      total_amount: values.totalAmount,
      ...(includeWalletAmount && values.walletAmount !== undefined
        ? { wallet_amount: values.walletAmount }
        : {}),
    })
    .eq('uuid', uuid)
    .select(rentalSelectClause(client))
    .single()

  if (error || !data) {
    throw new AppError('We could not apply that voucher.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return withAddonItems(client, data)
}

export async function updateRentalDraft(
  client: Client,
  uuid: string,
  values: {
    startsOn: string
    endsOn: string
    pickupAt: string
    returnAt: string
    notes: string | null
    subtotal: number
    depositAmount: number
    totalAmount: number
    billingUnit?: 'day' | 'hour'
    billedHours?: number | null
  },
) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .update({
      starts_on: values.startsOn,
      ends_on: values.endsOn,
      pickup_at: values.pickupAt,
      return_at: values.returnAt,
      ...(values.billingUnit
        ? {
            billing_unit: values.billingUnit,
            billed_hours: values.billingUnit === 'hour' ? values.billedHours ?? null : null,
          }
        : {}),
      notes: values.notes,
      subtotal: values.subtotal,
      deposit_amount: values.depositAmount,
      total_amount: values.totalAmount,
    })
    .eq('uuid', uuid)
    .eq('status', 'draft')
    .select(rentalSelectClause(client))
    .single()

  if (error || !data) {
    throw new AppError('We could not update that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return withAddonItems(client, data)
}

export async function updateRentalSchedule(
  client: Client,
  uuid: string,
  values: {
    startsOn: string
    endsOn: string
    pickupAt: string
    returnAt: string
    notes: string | null
    subtotal: number
    depositAmount: number
    totalAmount: number
    billingUnit?: 'day' | 'hour'
    billedHours?: number | null
  },
) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .update({
      starts_on: values.startsOn,
      ends_on: values.endsOn,
      pickup_at: values.pickupAt,
      return_at: values.returnAt,
      ...(values.billingUnit
        ? {
            billing_unit: values.billingUnit,
            billed_hours: values.billingUnit === 'hour' ? values.billedHours ?? null : null,
          }
        : {}),
      notes: values.notes,
      subtotal: values.subtotal,
      deposit_amount: values.depositAmount,
      total_amount: values.totalAmount,
    })
    .eq('uuid', uuid)
    .select(rentalSelectClause(client))
    .single()

  if (error || !data) {
    throw new AppError('We could not update that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return withAddonItems(client, data)
}

export async function updateRentalCommission(
  client: Client,
  uuid: string,
  values: {
    commissionerId: number | null
    commissionPerDay: number
    commissionAmount: number
  },
) {
  const { error } = await client
    .from('rental_requests')
    .update({
      commissioner_id: values.commissionerId,
      commission_per_day: values.commissionPerDay,
      commission_amount: values.commissionAmount,
    })
    .eq('uuid', uuid)

  if (error) {
    throw new AppError('We could not assign that commissioner.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function updateRentalItemByRentalId(
  client: Client,
  rentalId: number,
  values: {
    quantity: number
    dailyPrice: number
    lineTotal: number
    billingUnit?: 'day' | 'hour'
    billedHours?: number | null
    hourlyPrice?: number | null
    bookedOnSale?: boolean
  },
) {
  await ensureRentalSelect(client)
  const payload = {
    quantity: values.quantity,
    daily_price: values.dailyPrice,
    line_total: values.lineTotal,
    ...(values.billingUnit
      ? {
          billing_unit: values.billingUnit,
          billed_hours: values.billingUnit === 'hour' ? values.billedHours ?? null : null,
          hourly_price: values.billingUnit === 'hour' ? values.hourlyPrice ?? null : null,
        }
      : {}),
    ...(values.bookedOnSale === undefined || !includeBookedOnSale
      ? {}
      : { booked_on_sale: values.bookedOnSale }),
  }
  const { error } = await client
    .from('rental_items')
    .update(payload)
    .eq('rental_id', rentalId)

  if (error) {
    throw new AppError('We could not update that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function updateRentalStatus(client: Client, uuid: string, status: RentalStatus, expectedStatus?: RentalStatus) {
  await ensureRentalSelect(client)
  let query = client
    .from('rental_requests')
    .update({ status })
    .eq('uuid', uuid)
  if (expectedStatus) {
    query = query.eq('status', expectedStatus)
  }
  const { data, error } = await query
    .select(rentalSelectClause(client))
    .single()

  if (error || !data) {
    throw new AppError('We could not update that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return withAddonItems(client, data)
}

export async function archiveRentalRequest(client: Client, uuid: string) {
  await ensureRentalSelect(client)
  const archivedAt = new Date().toISOString()
  const payload = includeArchivedAt
    ? { status: 'cancelled' as const, archived_at: archivedAt }
    : { status: 'cancelled' as const }
  const { data, error } = await client
    .from('rental_requests')
    .update(payload)
    .eq('uuid', uuid)
    .in('status', ['draft', 'pending'])
    .select(rentalSelectClause(client))
    .single()

  if (error || !data) {
    throw new AppError('We could not archive that rental.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return withAddonItems(client, data)
}

const RENTAL_HISTORY_LIMIT = 100

export async function listRentalStatusHistory(client: Client, rentalId: number): Promise<RentalHistoryRow[]> {
  const { data, error } = await client
    .from('rental_status_history')
    .select('uuid, from_status, to_status, note, created_at, changed_by_profile:profiles!rental_status_history_changed_by_fkey ( first_name, last_name )')
    .eq('rental_id', rentalId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(RENTAL_HISTORY_LIMIT)

  if (error) {
    throw new AppError('We could not load the rental history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []) as unknown as RentalHistoryRow[]
}

export async function insertRentalStatusHistory(client: Client, values: {
  rentalId: number
  fromStatus: string | null
  toStatus: string
  changedBy?: number | null
  note?: string
}) {
  const { error } = await client
    .from('rental_status_history')
    .insert({
      rental_id: values.rentalId,
      from_status: values.fromStatus,
      to_status: values.toStatus,
      changed_by: values.changedBy ?? null,
      note: values.note ?? null,
    })

  if (error) {
    throw new AppError('We could not record the rental status.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

async function withAddonItems<T extends { id?: number } | null>(client: Client, row: T): Promise<T> {
  if (!row?.id) {
    return row
  }
  const rental_addon_items = await listRentalAddonItems(client, row.id)
  return { ...row, rental_addon_items }
}

async function withAddonItemsMany<T extends { id?: number }>(client: Client, rows: T[]): Promise<T[]> {
  return Promise.all(rows.map(row => withAddonItems(client, row)))
}

export async function findRentalByUuid(client: Client, uuid: string) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .select(rentalSelectClause(client))
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw queryLoadError('We could not load that rental.', error)
  }

  return withAddonItems(client, data)
}

export async function findRentalByCode(client: Client, code: string) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .select(rentalSelectClause(client))
    .in('code', rentalCodeCandidates(code))
    .limit(1)
    .maybeSingle()

  if (error) {
    throw queryLoadError('We could not load that rental.', error)
  }

  return withAddonItems(client, data)
}

export async function listCommissionerRentals(client: Client, commissionerId: number) {
  await ensureRentalSelect(client)
  const { data, error } = await client
    .from('rental_requests')
    .select(rentalSelectClause(client))
    .eq('commissioner_id', commissionerId)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error) {
    throw new AppError('We could not load those bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return withAddonItemsMany(client, data ?? [])
}

export async function findRentalIdentityById(client: Client, id: number) {
  const { data, error } = await client
    .from('rental_requests')
    .select('id, uuid, code, status, customer_id, commissioner_id')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that rental.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function findRentalIdentity(client: Client, uuid: string) {
  const { data, error } = await client
    .from('rental_requests')
    .select('id, uuid, code, status, customer_id, commissioner_id')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that rental.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function listRentals(client: Client, filters: {
  status?: RentalStatus
  group?: AdminRentalGroup
  /** The instant that splits upcoming from active bookings. */
  now?: string
  search?: string
  /** `admin` = pending → active → done → cancelled with mixed date direction. Default keeps newest first. */
  sort?: 'recent' | 'admin'
  from: number
  to: number
  hideArchived?: boolean
  customerId?: number
}) {
  await ensureRentalSelect(client)
  let query = client
    .from('rental_requests')
    .select(rentalSelectClause(client), { count: 'exact' })

  if (filters.customerId != null) {
    query = query.eq('customer_id', filters.customerId)
  }

  if (filters.sort === 'admin') {
    query = query
      .order('admin_sort_bucket', { ascending: true })
      .order('admin_sort_oldest_first', { ascending: true, nullsFirst: false })
      .order('admin_sort_newest_first', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
  }
  else {
    query = query.order('created_at', { ascending: false })
  }

  query = query.range(filters.from, filters.to)

  const now = filters.now ?? new Date().toISOString()
  const today = calendarDateInZone(now)
  const liveActive = `status.in.(${OUT_RENTAL_STATUSES.join(',')}),and(status.in.(${BOOKED_RENTAL_STATUSES.join(',')}),pickup_at.lte."${now}",return_at.gt."${now}")`

  if (filters.status === 'overdue') {
    // Live overdue: already marked overdue, or still out past return_at / ends_on.
    const open = [...BOOKED_RENTAL_STATUSES, 'active'].join(',')
    query = query.or(
      `status.eq.overdue,and(status.in.(${open}),return_at.lte."${now}"),and(status.in.(${open}),return_at.is.null,ends_on.lt.${today})`,
    )
  }
  else if (filters.status === 'active') {
    // Live active: stored active/overdue, or a booked rental between pickup and return.
    query = query.or(liveActive)
  }
  else if (filters.status) {
    query = query.eq('status', filters.status)
  }

  if (filters.group === 'upcoming') {
    query = query.in('status', [...BOOKED_RENTAL_STATUSES]).gt('pickup_at', now)
  }
  else if (filters.group === 'active') {
    query = query.or(liveActive)
  }
  else if (filters.group === 'done') {
    query = query.in('status', [...DONE_RENTAL_STATUSES])
  }
  else if (filters.group === 'cancelled') {
    query = query.in('status', [...CANCELLED_RENTAL_STATUSES])
  }

  if (filters.search) {
    const codes = rentalCodeCandidates(filters.search)
    query = codes.length > 1
      ? query.or(codes.map(code => `code.ilike.%${code}%`).join(','))
      : query.ilike('code', `%${filters.search}%`)
  }

  if (filters.hideArchived && includeArchivedAt) {
    query = query.is('archived_at', null)
  }

  const { data, error, count } = await query

  if (error) {
    throw queryLoadError('We could not load rentals.', error)
  }

  return { rows: await withAddonItemsMany(client, data ?? []), total: count ?? 0 }
}

export async function listPendingRentalIdentities(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select('id, uuid, code, status, customer_id, commissioner_id, updated_at')
    .in('status', ['draft', 'pending'])
    .order('updated_at', { ascending: true })
    .limit(200)

  if (error) {
    throw new AppError('We could not load pending rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listRentalsByDate(client: Client, filters: {
  statuses: RentalStatus[]
  column: 'starts_on' | 'ends_on'
  on: string
  before?: boolean
}) {
  let query = client
    .from('rental_requests')
    .select('uuid, code, status, starts_on, ends_on, customer_id')
    .in('status', filters.statuses)

  query = filters.before
    ? query.lt(filters.column, filters.on)
    : query.eq(filters.column, filters.on)

  const { data, error } = await query

  if (error) {
    throw new AppError('We could not load scheduled rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listRentalsOverlapping(client: Client, filters: {
  startsOn: string
  endsOn: string
  status?: CalendarRentalStatus
  commissionerId?: number
}) {
  const startInstant = businessDateTimeToUtc(filters.startsOn, '00:00')
  const endExclusive = businessDateTimeToUtc(addCalendarDays(filters.endsOn, 1), '00:00')
  let query = client
    .from('rental_requests')
    .select(CALENDAR_SELECT)
    .or(`and(starts_on.lte.${filters.endsOn},ends_on.gte.${filters.startsOn}),and(pickup_at.lt."${endExclusive}",return_at.gt."${startInstant}")`)
    .order('starts_on', { ascending: true })
    .limit(300)

  query = filters.status
    ? query.eq('status', filters.status)
    : query.in('status', [...CALENDAR_RENTAL_STATUSES])

  if (filters.commissionerId != null) {
    query = query.eq('commissioner_id', filters.commissionerId)
  }

  const { data, error } = await query

  if (error) {
    throw new AppError('We could not load the rental calendar.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/**
 * Prior bookings for first-time voucher checks.
 * Counts rentals for the same customer account that already progressed past a draft
 * (excluding cancelled/rejected and the rental currently applying the voucher).
 */
export async function countPriorCustomerBookings(
  client: Client,
  customerId: number,
  excludeRentalUuid: string,
) {
  const { count, error } = await client
    .from('rental_requests')
    .select('id', { count: 'exact', head: true })
    .eq('customer_id', customerId)
    .neq('uuid', excludeRentalUuid)
    .not('status', 'in', '(draft,cancelled,rejected)')

  if (error) {
    throw new AppError('We could not check booking history for that voucher.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}

/**
 * Booking statuses per customer, for the customer badges. One query for the whole list.
 * Leaves out drafts and cancelled or rejected bookings, which earn no badge.
 */
export async function listBookingStatusesByCustomerIds(client: Client, customerIds: number[]) {
  const statuses = new Map<number, RentalStatus[]>()
  const ids = [...new Set(customerIds)]
  if (!ids.length) {
    return statuses
  }

  const { data, error } = await client
    .from('rental_requests')
    .select('customer_id, status')
    .in('customer_id', ids)
    .not('status', 'in', '(draft,cancelled,rejected)')

  if (error) {
    throw new AppError('We could not check customer bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  for (const row of data ?? []) {
    const list = statuses.get(row.customer_id) ?? []
    list.push(row.status as RentalStatus)
    statuses.set(row.customer_id, list)
  }

  return statuses
}

export async function findCalendarRentalsByCode(client: Client, search: string) {
  const codes = rentalCodeCandidates(search)
  const { data, error } = await client
    .from('rental_requests')
    .select(CALENDAR_SELECT)
    .or(codes.map(code => `code.ilike.%${code}%`).join(','))
    .in('status', [...CALENDAR_RENTAL_STATUSES])
    .order('starts_on', { ascending: false })
    .limit(8)

  if (error) {
    throw new AppError('We could not search the rental calendar.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Own draft and pending windows for one kit. Used by the signed-in Check availability calendar. */
export async function listOwnDraftPendingRanges(
  client: Client,
  customerId: number,
  productId: number,
) {
  const { data, error } = await client
    .from('rental_requests')
    .select('starts_on, ends_on, pickup_at, return_at, rental_items!inner(product_id)')
    .eq('customer_id', customerId)
    .in('status', ['draft', 'pending'])
    .eq('rental_items.product_id', productId)

  if (error) {
    throw new AppError('We could not load your bookings for those dates.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).map(row => ({
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    pickupAt: row.pickup_at,
    returnAt: row.return_at,
  }))
}
