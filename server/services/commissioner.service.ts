import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PublicProfile } from '../../types/auth'
import type { CommissionerPromoQrLink } from '../../types/notification'
import type { AdminCalendar, AdminCalendarEvent } from '../../types/calendar'
import type { CommissionerDashboard } from '../../types/commissioner-dashboard'
import { commissionerDashboardCharts, commissionerDashboardCounts } from '../../utils/commissioner-dashboard'
import type { CalendarRentalStatus } from '../../utils/constants'
import { BUSINESS_TIMEZONE } from '../../utils/constants'
import { monthBounds, monthKey } from '../../utils/calendar'
import { commissionAmount, commissionForPaidRent, commissionStillToRecord, canReleaseCommissionerBooking, isCommissionEarned } from '../../utils/commission'
import type { CancelAdminRentalInput, CommissionerRentalQuoteQuery, ContinueCommissionerRentalInput, CreateCommissionerRentalInput, ExtendAdminRentalInput } from '../../utils/rental-validation'
import type { MarkAdminPaidInput } from '../../utils/payment-validation'
import { toCommissionerAssignedDevice, toCommissionerDeviceRecord, toCommissionerRental } from '../../utils/commissioner-rental'
import { canTransitionRentalStatus } from '../../utils/rental-status'
import { canSendFeedback, feedbackRequestStatus } from '../../utils/feedback'
import type { RentalFeedbackSummary } from '../../types/feedback'
import type { SendFeedbackLinkInput } from '../../utils/feedback-validation'
import type { SendWaiverInviteInput } from '../../utils/waiver-validation'
import { listLatestFeedbackByRentalIds, type FeedbackRequestRow } from '../repositories/feedback.repository'
import { commissionerShopSale } from '../../utils/commissioner-sales'
import { isRentalCode, toShopRental } from '../../utils/rental'
import { commissionerSaleBookingFromRow } from './commissioner-sales.service'
import { promoQrPath } from '../../utils/promo-qr'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { commissionPayoutByRentalUuid, listOwnCommissionerCommissions } from './commission.service'
import { listOwnHostedDevices } from './commissioner-hosting.service'
import { insertExpense, listRecordedCommissionExpenses, updateExpenseByUuid, voidCommissionExpenses } from '../repositories/expense.repository'
import { calendarDateInZone } from '../../utils/datetime'
import { rentalPeriodDays } from '../../utils/rental-window'
import { findLinkedCommissionerUuid } from '../repositories/customer-commissioner.repository'
import { listPromoQrsLinkedToCommissioners } from '../repositories/promo-qr.repository'
import { findProductBySlug, findProductByUuid, findProductIdByUuid, listBookableProducts } from '../repositories/product.repository'
import { getProductAddonOffers } from './addon.service'
import { accountEmails } from '../utils/account-email'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { sanitizeSearchTerm } from '../../utils/request-security'
import { effectiveProductDailyPrice, effectiveProductHourlyPrice, productHourlySaleActive, productSaleActive } from '../../utils/product-sale'
import {
  findActiveCommissionerByReferralToken,
  findProfileKeyByUuid,
} from '../repositories/profile.repository'
import { normalizeCommissionerReferralCode } from '../../utils/commissioner-referral'
import {
  deleteRentalById,
  findRentalByCode,
  findRentalByUuid,
  findRentalIdentity,
  insertRentalItem,
  insertRentalRequest,
  insertRentalStatusHistory,
  listCommissionerRentals,
  listRentalsOverlapping,
  updateRentalCommission,
  updateRentalStatus,
} from '../repositories/rental.repository'
import { listExtensionStartsByRentalIds } from '../repositories/rental-extension.repository'
import { ensureBookingCustomer } from './booking-customer'
import { notifyNewBookingEmails } from './booking-email.service'
import { buildQuote } from './rental.service'

type Client = SupabaseClient<Database>

function personName(person: { firstName?: string, lastName?: string, first_name?: string, last_name?: string }) {
  const name = `${person.firstName || person.first_name || ''} ${person.lastName || person.last_name || ''}`.trim()
  return name || 'Commissioner'
}

export async function reconcileCommissionExpense(
  client: Client,
  rental: {
    id: number
    code: string
    status: string
    commissioner: { firstName?: string, lastName?: string, first_name?: string, last_name?: string } | null | undefined
    commissionAmount: number
    productName: string
    days: number
    quantity: number
    /** True while part of the commission waits for an unpaid balance. */
    partPaid?: boolean
  },
) {
  if (!isCommissionEarned(rental.status) || !rental.commissioner || rental.commissionAmount <= 0) {
    await voidCommissionExpenses(client, rental.id)
    return null
  }

  const recorded = await listRecordedCommissionExpenses(client, rental.id)
  const collected = recorded.filter(row => row.status === 'paid').reduce((sum, row) => sum + Number(row.amount), 0)
  const [keep, ...extra] = recorded.filter(row => row.status === 'pending')
  const target = commissionStillToRecord(rental.commissionAmount, collected)

  for (const row of extra) {
    await updateExpenseByUuid(client, row.uuid, { status: 'void' })
  }

  if (target <= 0) {
    if (keep) {
      await updateExpenseByUuid(client, keep.uuid, { status: 'void' })
    }
    return null
  }

  const description = `${rental.productName} · ${rental.days} day${rental.days === 1 ? '' : 's'} × ${rental.quantity}${rental.partPaid ? ' · paid part only' : ''}${collected > 0 ? ' · balance after collected' : ''}`
  if (keep) {
    if (Number(keep.amount) !== target) {
      await updateExpenseByUuid(client, keep.uuid, {
        amount: target,
        description,
        vendor: personName(rental.commissioner),
      })
    }
    return keep.uuid
  }

  const created = await insertExpense(client, {
    name: `Commission · ${rental.code}`,
    category: 'commission',
    description,
    amount: target,
    vendor: personName(rental.commissioner),
    reference: rental.code,
    status: 'pending',
    notes: 'Commission earned on an approved booking. Mark it collected when the commissioner is paid.',
    incurred_on: calendarDateInZone(),
    rental_id: rental.id,
  })
  return created.uuid
}

export async function assignedCommission(
  client: Client,
  commissionerUuid: string,
  window: { productUuid: string, startsOn: string, endsOn: string, quantity: number, hours?: number | null },
) {
  const commissioner = await findProfileKeyByUuid(client, commissionerUuid)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('Choose a commissioner.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const product = await findProductByUuid(client, window.productUuid)
  const commissionPerDay = Number(product?.commission_per_day ?? 0)
  return {
    commissioner,
    commissionPerDay,
    commissionAmount: commissionAmount(commissionPerDay, window.startsOn, window.endsOn, window.quantity, window.hours),
  }
}

export async function applyLinkedCommissioner(
  client: Client,
  rental: { id: number, uuid: string, code: string, status: string },
  customerProfileId: number,
  booking: { productUuid: string, productName: string, startsOn: string, endsOn: string, quantity: number, hours?: number | null },
) {
  const commissionerUuid = await findLinkedCommissionerUuid(client, customerProfileId)
  if (!commissionerUuid) {
    return null
  }

  return syncAssignedCommission(client, rental, {
    commissionerUuid,
    productUuid: booking.productUuid,
    productName: booking.productName,
    startsOn: booking.startsOn,
    endsOn: booking.endsOn,
    days: rentalPeriodDays(booking.startsOn, booking.endsOn),
    hours: booking.hours,
    quantity: booking.quantity,
  })
}

/** Resolve a public share token (`referral_code` or legacy uuid) to an active commissioner. */
export async function resolveCommissionerReferralToken(client: Client, rawToken: string) {
  const token = normalizeCommissionerReferralCode(rawToken)
  if (!token) {
    throw new AppError('Commissioner link not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const commissioner = await findActiveCommissionerByReferralToken(client, token)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('Commissioner link not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return {
    uuid: commissioner.uuid,
    referralCode: commissioner.referral_code || null,
  }
}

/**
 * Assigns commission on a new customer booking.
 * Referral link (`commissionerUuid`) wins over a permanently linked customer commissioner.
 * Admin can still reassign later via PATCH /api/admin/rentals/[id]/commissioner.
 */
export async function applyBookingCommissioner(
  client: Client,
  rental: { id: number, uuid: string, code: string, status: string },
  customerProfileId: number,
  booking: { productUuid: string, productName: string, startsOn: string, endsOn: string, quantity: number, hours?: number | null },
  options?: { referralCommissionerUuid?: string | null },
) {
  const referral = String(options?.referralCommissionerUuid || '').trim()
  if (referral) {
    try {
      return await syncAssignedCommission(client, rental, {
        commissionerUuid: referral,
        productUuid: booking.productUuid,
        productName: booking.productName,
        startsOn: booking.startsOn,
        endsOn: booking.endsOn,
        days: rentalPeriodDays(booking.startsOn, booking.endsOn),
        hours: booking.hours,
        quantity: booking.quantity,
      })
    }
    catch (error) {
      // Invalid or non-commissioner uuid — fall back to a profile link when present.
      if (!(error instanceof AppError) || error.statusCode !== 422) {
        throw error
      }
    }
  }

  return applyLinkedCommissioner(client, rental, customerProfileId, booking)
}

export async function syncAssignedCommission(
  client: Client,
  rental: { id: number, uuid: string, code: string, status?: string },
  input: {
    commissionerUuid?: string
    productUuid: string
    productName: string
    startsOn: string
    endsOn: string
    days: number
    hours?: number | null
    quantity: number
    /** The rent this commission is earned on and how much of it is still unpaid. Its share waits until it is paid. */
    paidRent?: { rent: number, balanceDue: number }
  },
) {
  const { hostedContextForRental, hostedLineForQuote } = await import('./commissioner-hosting.service')
  const hosted = await hostedContextForRental(rental.uuid)
  if (hosted) {
    if (input.commissionerUuid && input.commissionerUuid !== hosted.commissionerUuid) {
      throw new AppError('A commissioner storefront booking stays with that commissioner.', 409, ERROR_CODES.CONFLICT)
    }
    const product = await findProductByUuid(client, input.productUuid)
    const line = hostedLineForQuote(hosted, {
      longStayLess: Number(product?.long_stay_less ?? 0),
      longStayMinDays: Number(product?.long_stay_min_days ?? 3),
      quantity: input.quantity,
      days: input.days,
      depositAmount: 0,
    })
    const saved = await findRentalByUuid(client, rental.uuid) as unknown as Record<string, unknown> | null
    const shopSale = saved
      ? commissionerShopSale(commissionerSaleBookingFromRow({
          ...saved,
          commissioner_id: hosted.commissionerId,
          hosted_listing: true,
          hosted_floor_daily: hosted.floorDailyPrice,
          rental_items: saved.rental_items,
          rental_addon_items: saved.rental_addon_items,
        }))
      : null
    const creditedRent = Number(saved?.total_amount ?? line.lineTotal) || 0
    const full = shopSale == null
      ? line.commissionAmount
      : Math.max(0, Math.round((creditedRent - shopSale) * 100) / 100)
    const amount = input.paidRent ? commissionForPaidRent(full, input.paidRent.rent, input.paidRent.balanceDue) : full
    const commissioner = await findProfileKeyByUuid(client, hosted.commissionerUuid)
    await updateRentalCommission(client, rental.uuid, {
      commissionerId: hosted.commissionerId,
      commissionPerDay: 0,
      commissionAmount: amount,
    })
    await reconcileCommissionExpense(client, {
      id: rental.id,
      code: rental.code,
      status: rental.status ?? 'draft',
      commissioner: commissioner
        ? { id: commissioner.id, uuid: commissioner.uuid, first_name: commissioner.first_name, last_name: commissioner.last_name }
        : null,
      commissionAmount: amount,
      productName: input.productName,
      days: input.days,
      quantity: input.quantity,
      partPaid: amount < full,
    })
    return {
      commissionerUuid: hosted.commissionerUuid,
      commissionAmount: amount,
    }
  }

  const assigned = input.commissionerUuid
    ? await assignedCommission(client, input.commissionerUuid, input)
    : null
  const full = assigned?.commissionAmount ?? 0
  const amount = input.paidRent ? commissionForPaidRent(full, input.paidRent.rent, input.paidRent.balanceDue) : full

  await updateRentalCommission(client, rental.uuid, {
    commissionerId: assigned?.commissioner.id ?? null,
    commissionPerDay: assigned?.commissionPerDay ?? 0,
    commissionAmount: amount,
  })
  await reconcileCommissionExpense(client, {
    id: rental.id,
    code: rental.code,
    status: rental.status ?? 'draft',
    commissioner: assigned?.commissioner ?? null,
    commissionAmount: amount,
    productName: input.productName,
    days: input.days,
    quantity: input.quantity,
    partPaid: amount < full,
  })

  return {
    commissionerUuid: assigned?.commissioner.uuid ?? null,
    commissionAmount: amount,
  }
}

/** After a voucher or wallet change, keep a hosted booking’s commissioner share as rent minus the shop sale. */
export async function resyncHostedCommissionForRental(client: Client, rentalUuid: string) {
  const { hostedContextForRental } = await import('./commissioner-hosting.service')
  const hosted = await hostedContextForRental(rentalUuid)
  if (!hosted) {
    return
  }
  const row = await findRentalByUuid(client, rentalUuid)
  const rental = row ? toShopRental(row as Parameters<typeof toShopRental>[0]) : null
  const item = rental?.items[0]
  const rentalId = Number((row as { id?: number } | null)?.id)
  if (!row || !rental || !item?.product?.uuid || !Number.isFinite(rentalId)) {
    return
  }
  await syncAssignedCommission(client, {
    id: rentalId,
    uuid: rental.uuid,
    code: rental.code,
    status: rental.status,
  }, {
    commissionerUuid: hosted.commissionerUuid,
    productUuid: item.product.uuid,
    productName: item.product.name,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    days: rentalPeriodDays(rental.startsOn, rental.endsOn),
    hours: rental.billedHours,
    quantity: item.quantity,
  })
}

async function loadOwnedRental(client: Client, profileId: number, identifier: string) {
  const row = isUuid(identifier)
    ? await findRentalByUuid(client, identifier)
    : isRentalCode(identifier)
      ? await findRentalByCode(client, identifier)
      : null
  const identity = row ? await findRentalIdentity(client, row.uuid) : null

  if (!row || !identity || identity.commissioner_id !== profileId) {
    throw new AppError('Booking not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return { row, identity }
}

export async function assertOwnCommissionerRental(client: Client, profileId: number, identifier: string) {
  await loadOwnedRental(client, profileId, identifier)
}

type BookableProductRow = {
  uuid: string
  slug?: string | null
  name: string
  sku: string
  commission_per_day?: number | null
  daily_price?: number | null
  hourly_enabled?: boolean | null
  hourly_price?: number | null
  hourly_discount?: string | null
  hourly_less?: number | null
  hourly_less_hours?: number | null
  hourly_less_min_hours?: number | null
  sale_daily_price?: number | string | null
  sale_starts_at?: string | null
  sale_ends_at?: string | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
}

function toCommissionerBookingProduct(row: BookableProductRow, hosted: { listedDailyPrice: number } | null) {
  const dailyPrice = Number(row.daily_price ?? 0)
  const saleDailyPrice = row.sale_daily_price === null || row.sale_daily_price === undefined ? null : Number(row.sale_daily_price)
  const saleActive = productSaleActive(dailyPrice, saleDailyPrice, row.sale_ends_at ?? null, Date.now(), row.sale_starts_at ?? null)
  const hourlyPrice = row.hourly_price === null || row.hourly_price === undefined ? null : Number(row.hourly_price)
  const saleHourlyPrice = row.sale_hourly_price === null || row.sale_hourly_price === undefined ? null : Number(row.sale_hourly_price)
  const hourlySaleActive = Boolean(row.hourly_enabled) && productHourlySaleActive(hourlyPrice, saleHourlyPrice, row.sale_hourly_ends_at ?? null)
  return {
    uuid: row.uuid,
    slug: row.slug || '',
    name: row.name,
    sku: row.sku,
    dailyPrice,
    saleActive,
    effectiveDailyPrice: effectiveProductDailyPrice(dailyPrice, saleDailyPrice, row.sale_ends_at ?? null, Date.now(), row.sale_starts_at ?? null),
    hourlyEnabled: Boolean(row.hourly_enabled),
    hourlyPrice,
    hourlySaleActive,
    effectiveHourlyPrice: effectiveProductHourlyPrice(hourlyPrice, saleHourlyPrice, row.sale_hourly_ends_at ?? null),
    hourlyDiscount: row.hourly_discount === 'per_hour' || row.hourly_discount === 'hours' ? row.hourly_discount : 'none',
    hourlyLess: Number(row.hourly_less ?? 0),
    hourlyLessHours: Math.min(24, Math.max(0, Math.trunc(Number(row.hourly_less_hours ?? 0)))),
    hourlyLessMinHours: Math.min(24, Math.max(1, Math.trunc(Number(row.hourly_less_min_hours ?? 1)) || 1)),
    commissionPerDay: hosted ? 0 : Number(row.commission_per_day ?? 0),
    hosted: Boolean(hosted),
    listedDailyPrice: hosted?.listedDailyPrice ?? null,
  }
}

async function commissionerVisibleProductUuids(commissionerId: number) {
  const { assignedProductUuidsForCommissioner } = await import('./commissioner-hosting.service')
  const { outgoingBorrowedProductUuids } = await import('./commissioner-borrow.service')
  const [assigned, requested] = await Promise.all([
    assignedProductUuidsForCommissioner(commissionerId),
    outgoingBorrowedProductUuids(commissionerId),
  ])
  return new Set([...assigned, ...requested])
}

export async function assertCommissionerVisibleProduct(commissionerId: number, productUuid: string) {
  const visible = await commissionerVisibleProductUuids(commissionerId)
  if (!visible.has(productUuid)) {
    throw new AppError('Equipment not found.', 404, ERROR_CODES.NOT_FOUND)
  }
}

export async function listCommissionerEquipment(client: Client, commissionerId?: number) {
  const rows = await listBookableProducts(client) as unknown as BookableProductRow[]
  const { hostedContextForCommissioner } = await import('./commissioner-hosting.service')
  const visible = commissionerId ? await commissionerVisibleProductUuids(commissionerId) : null
  const items = []
  for (const row of rows) {
    if (visible && !visible.has(row.uuid)) {
      continue
    }
    const hosted = commissionerId
      ? await hostedContextForCommissioner(commissionerId, '', row.uuid)
      : null
    items.push(toCommissionerBookingProduct(row, hosted))
  }
  return { items }
}

export async function getCommissionerEquipment(client: Client, commissionerId: number, productUuid: string) {
  await assertCommissionerVisibleProduct(commissionerId, productUuid)
  const row = await findProductByUuid(client, productUuid)
  if (!row || row.status !== 'active') {
    throw new AppError('Equipment not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { hostedContextForCommissioner } = await import('./commissioner-hosting.service')
  const hosted = await hostedContextForCommissioner(commissionerId, '', productUuid)
  const productId = row.id ?? (await findProductIdByUuid(client, productUuid))?.id
  const addons = productId ? await getProductAddonOffers(client, productId, { bookableOnly: true }) : []
  return {
    ...toCommissionerBookingProduct(row, hosted),
    addons,
  }
}

async function ownCommissionerCustomerIds(client: Client, commissionerId: number) {
  const ids = new Set<number>()
  const { data: rentals, error } = await client
    .from('rental_requests')
    .select('customer_id')
    .eq('commissioner_id', commissionerId)
  if (error) {
    throw new AppError('We could not load those clients.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  for (const row of rentals ?? []) {
    if (row.customer_id) {
      ids.add(row.customer_id)
    }
  }

  const { data: linked, error: linkedError } = await (client as unknown as SupabaseClient)
    .from('profiles')
    .select('id')
    .eq('role', 'customer')
    .eq('assigned_commissioner_id', commissionerId)
  if (linkedError && linkedError.code !== '42703' && linkedError.code !== 'PGRST204') {
    throw new AppError('We could not load those clients.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: linkedError })
  }
  for (const row of (linked ?? []) as Array<{ id: number }>) {
    ids.add(row.id)
  }
  return [...ids]
}

export async function listOwnCommissionerCustomers(client: Client, commissionerId: number, search?: string) {
  const term = sanitizeSearchTerm(search)
  if (!term) {
    return { items: [] }
  }

  const ids = await ownCommissionerCustomerIds(client, commissionerId)
  if (!ids.length) {
    return { items: [] }
  }

  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, user_id, first_name, last_name, phone')
    .eq('role', 'customer')
    .in('id', ids)
    .or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%`)
    .order('first_name', { ascending: true })
    .limit(50)
  if (error) {
    throw new AppError('We could not load those clients.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  const emails = await accountEmails((data ?? []).map(row => row.user_id))
  return {
    items: (data ?? []).map((row) => {
      const email = emails.get(row.user_id) || null
      return {
        uuid: row.uuid,
        firstName: row.first_name,
        lastName: row.last_name,
        email: isPlaceholderBookingEmail(email) ? null : email,
        phone: row.phone,
      }
    }),
  }
}

export async function assertOwnCommissionerCustomer(client: Client, commissionerId: number, customerUuid: string) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, role')
    .eq('uuid', customerUuid)
    .maybeSingle()
  if (error) {
    throw new AppError('We could not load that client.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  if (!data || data.role !== 'customer') {
    throw new AppError('Client not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const ids = await ownCommissionerCustomerIds(client, commissionerId)
  if (!ids.includes(data.id)) {
    throw new AppError('Client not found.', 404, ERROR_CODES.NOT_FOUND)
  }
}

function savedCommissionerAddonSelections(addons: Array<{
  quantity: number
  unitPrice: number
  addon: { uuid: string, catalogUnitPrice?: number }
}> | null | undefined) {
  return (addons ?? []).map(line => ({
    uuid: line.addon.uuid,
    quantity: line.quantity,
    complimentary: line.unitPrice === 0 && (line.addon.catalogUnitPrice ?? 0) > 0,
  }))
}

export async function quoteCommissionerRental(client: Client, input: CommissionerRentalQuoteQuery, commissioner?: { id: number, uuid: string }) {
  let quoteInput = input
  let allowComplimentary = false
  if (!input.exceptRentalUuid && commissioner) {
    const productUuid = input.productUuid
      || (input.productSlug ? (await findProductBySlug(client, input.productSlug))?.uuid : undefined)
    if (!productUuid) {
      throw new AppError('Equipment not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    await assertCommissionerVisibleProduct(commissioner.id, productUuid)
  }
  if (input.exceptRentalUuid) {
    if (!commissioner) {
      throw new AppError('Booking not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    const owned = await getOwnCommissionerRental(client, commissioner.id, input.exceptRentalUuid)
    quoteInput = {
      ...input,
      hours: owned.billingUnit === 'hour' ? (owned.billedHours ?? undefined) : undefined,
      addons: savedCommissionerAddonSelections(owned.addons),
    }
    allowComplimentary = true
  }
  const quote = await buildQuote(client, quoteInput, {
    confirmedOnly: true,
    hostedCommissionerId: commissioner?.id,
    exceptRentalUuid: input.exceptRentalUuid,
    allowPastStart: Boolean(input.exceptRentalUuid),
    allowComplimentary,
  })
  if (quote.hosted) {
    const paymentChange = input.exceptRentalUuid
      ? await previewCommissionerPaymentChange(client, input.exceptRentalUuid, quote)
      : null
    return {
      ...quote,
      commissionPerDay: 0,
      commissionAmount: quote.hostedCommissionAmount,
      ...(paymentChange ? { paymentChange } : {}),
    }
  }
  const product = quote.product.uuid ? await findProductByUuid(client, quote.product.uuid) : null
  const commissionPerDay = Number(product?.commission_per_day ?? 0)
  const paymentChange = input.exceptRentalUuid
    ? await previewCommissionerPaymentChange(client, input.exceptRentalUuid, quote)
    : null
  return {
    ...quote,
    commissionPerDay,
    commissionAmount: commissionAmount(commissionPerDay, quote.startsOn, quote.endsOn, quote.quantity, quote.hours),
    ...(paymentChange ? { paymentChange } : {}),
  }
}

async function previewCommissionerPaymentChange(
  client: Client,
  rentalUuid: string,
  quote: { totalAmount: number, depositAmount: number },
) {
  const { previewAdminRentalPaymentChange } = await import('./admin-rental.service')
  return previewAdminRentalPaymentChange(client, rentalUuid, quote)
}

export async function createCommissionerRental(
  event: H3Event,
  client: Client,
  _commissioner: PublicProfile,
  profileId: number,
  input: CreateCommissionerRentalInput,
) {
  const quote = await quoteCommissionerRental(client, {
    productUuid: input.productUuid,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    pickupTime: input.pickupTime,
    quantity: input.quantity,
    hours: input.hours,
    addons: input.addons ?? [],
  }, { id: profileId, uuid: _commissioner.uuid })

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'Those dates are not available. Another request already holds that kit.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  if (input.customerUuid) {
    await assertOwnCommissionerCustomer(client, profileId, input.customerUuid)
  }

  const customerId = await ensureBookingCustomer(client, input, { keepExistingContact: true })

  const created = await insertRentalRequest(client, {
    customer_id: customerId,
    commissioner_id: profileId,
    commission_per_day: quote.commissionPerDay,
    commission_amount: quote.commissionAmount,
    starts_on: quote.startsOn,
    ends_on: quote.endsOn,
    pickup_at: quote.pickupAt,
    return_at: quote.returnAt,
    billing_unit: quote.billingUnit,
    billed_hours: quote.billingUnit === 'hour' ? quote.hours : null,
    status: 'pending',
    subtotal: quote.subtotal,
    deposit_amount: quote.depositAmount,
    discount_amount: 0,
    tax_amount: 0,
    total_amount: quote.totalAmount,
    notes: input.notes || null,
  })

  try {
    await insertRentalItem(client, {
      rental_id: created.id,
      product_id: quote.productId,
      quantity: quote.quantity,
      daily_price: quote.dailyPrice,
      line_total: quote.lineTotal,
      billing_unit: quote.billingUnit,
      billed_hours: quote.billingUnit === 'hour' ? quote.hours : null,
      hourly_price: quote.billingUnit === 'hour' ? quote.hourlyPrice : null,
      booked_on_sale: quote.bookedOnSale,
    })

    const { persistRentalAddonLines } = await import('./addon.service')
    await persistRentalAddonLines(client, created.id, quote.addons ?? [])

    await insertRentalStatusHistory(client, {
      rentalId: created.id,
      fromStatus: null,
      toStatus: 'pending',
      changedBy: profileId,
      note: 'Commissioner booked equipment for a client.',
    })
  }
  catch (error) {
    await deleteRentalById(client, created.id)
    throw error
  }

  if (quote.hosted) {
    const { saveHostedBooking } = await import('./commissioner-hosting.service')
    try {
      await saveHostedBooking(created.uuid, quote.hosted, quote.commissionAmount)
    }
    catch (error) {
      await deleteRentalById(client, created.id)
      throw error
    }
  }

  const row = await findRentalByUuid(client, created.uuid)
  if (!row) {
    throw new AppError('Booking not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = toShopRental(row)
  await recordAudit(event, client, {
    action: 'rental.create',
    entity: 'rental_requests',
    entityId: rental.uuid,
    next: {
      code: rental.code,
      status: rental.status,
      source: 'commissioner',
      commissionAmount: quote.commissionAmount,
    },
  })

  await notifyNewBookingEmails(rental)

  return toCommissionerRental(rental)
}

function commissionerFeedbackSummary(row: FeedbackRequestRow | undefined): RentalFeedbackSummary {
  return row
    ? { status: feedbackRequestStatus(row), averageRating: row.average_rating === null ? null : Number(row.average_rating) }
    : { status: 'not_sent', averageRating: null }
}

export async function listOwnCommissionerRentals(client: Client, profileId: number) {
  const [rows, payouts] = await Promise.all([
    listCommissionerRentals(client, profileId),
    commissionPayoutByRentalUuid(client, profileId),
  ])
  const doneIds = rows.filter(row => canSendFeedback(toShopRental(row).status)).map(row => row.id)
  const feedback = await listLatestFeedbackByRentalIds(client, doneIds).catch(() => new Map<number, FeedbackRequestRow>())
  return {
    items: rows.map((row) => {
      const rental = toShopRental(row)
      return toCommissionerRental({
        ...rental,
        commissionStatus: payouts.get(row.uuid) ?? 'not_recorded',
        feedback: canSendFeedback(rental.status)
          ? commissionerFeedbackSummary(feedback.get(row.id))
          : null,
      })
    }),
    page: 1,
    pageSize: rows.length,
    total: rows.length,
  }
}

export async function getOwnCommissionerDashboard(client: Client, profileId: number): Promise<CommissionerDashboard> {
  const [{ items }, commissions, hosted] = await Promise.all([
    listOwnCommissionerRentals(client, profileId),
    listOwnCommissionerCommissions(client, profileId),
    listOwnHostedDevices(profileId),
  ])
  const counts = commissionerDashboardCounts(items.map(item => ({
    status: item.status,
    startsOn: item.startsOn,
    endsOn: item.endsOn,
    pickupAt: item.pickupAt,
    returnAt: item.returnAt,
  })))

  return {
    timezone: BUSINESS_TIMEZONE,
    today: calendarDateInZone(),
    ...counts,
    unclaimedAmount: commissions.unclaimedAmount,
    collectedAmount: commissions.collectedAmount,
    waitingAmount: commissions.waitingAmount,
    unclaimedCount: commissions.unclaimedCount,
    collectedCount: commissions.collectedCount,
    waitingCount: commissions.waitingCount,
    assignedDevices: hosted.items.length,
    charts: commissionerDashboardCharts(items.map(item => ({
      status: item.status,
      createdAt: item.createdAt,
      commissionAmount: item.commissionAmount ?? 0,
      productName: item.items[0]?.product?.name || item.code,
    })), {
      unclaimedAmount: commissions.unclaimedAmount,
      collectedAmount: commissions.collectedAmount,
      waitingAmount: commissions.waitingAmount,
    }),
    recent: items.slice(0, 6).map(item => ({
      uuid: item.uuid,
      code: item.code,
      status: item.status,
      pickupAt: item.pickupAt,
      returnAt: item.returnAt,
      productName: item.items[0]?.product?.name || item.code,
      customerName: item.customer
        ? `${item.customer.firstName} ${item.customer.lastName}`.trim() || null
        : null,
      commissionAmount: item.commissionAmount ?? 0,
    })),
  }
}

function calendarPersonName(value: unknown): string | null {
  if (!value) {
    return null
  }

  const row = Array.isArray(value) ? value[0] : value
  if (!row || typeof row !== 'object') {
    return null
  }

  const record = row as { name?: string, first_name?: string, last_name?: string }
  if (record.name) {
    return record.name
  }

  const full = [record.first_name, record.last_name].filter(Boolean).join(' ').trim()
  return full || null
}

function toCommissionerCalendarEvent(
  row: Awaited<ReturnType<typeof listRentalsOverlapping>>[number],
  originalEndsOn: string | null,
): AdminCalendarEvent {
  const items = Array.isArray(row.rental_items) ? row.rental_items : []
  const product = calendarPersonName(items[0]?.products)

  return {
    originalEndsOn,
    uuid: row.uuid,
    code: row.code,
    status: row.status as CalendarRentalStatus,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    pickupAt: row.pickup_at,
    returnAt: row.return_at,
    productName: product || row.code,
    customerName: calendarPersonName(row.profiles),
  }
}

async function commissionerCalendarOriginalEnds(client: Client, rentalIds: number[]) {
  const rows = await listExtensionStartsByRentalIds(client, rentalIds).catch(() => [])
  const ends = new Map<number, string>()
  for (const row of rows) {
    if (row.cancelled_at || ends.has(row.rental_id)) {
      continue
    }
    ends.set(row.rental_id, row.previous_return_at ? calendarDateInZone(row.previous_return_at) : row.previous_ends_on)
  }
  return ends
}

export async function getOwnCommissionerCalendar(client: Client, profileId: number, query: {
  month?: string
  status?: CalendarRentalStatus
}): Promise<AdminCalendar> {
  const month = query.month || monthKey(calendarDateInZone())
  const { startsOn, endsOn } = monthBounds(month)
  const rows = await listRentalsOverlapping(client, {
    startsOn,
    endsOn,
    status: query.status,
    commissionerId: profileId,
  })
  const originalEnds = await commissionerCalendarOriginalEnds(client, rows.map(row => row.id))

  return {
    month,
    startsOn,
    endsOn,
    timezone: BUSINESS_TIMEZONE,
    items: rows.map(row => toCommissionerCalendarEvent(row, originalEnds.get(row.id) ?? null)),
    blockedDates: [],
  }
}

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

/** Promotion QRs the shop linked to this commissioner (voucher bookings credit them). */
export async function listOwnCommissionerPromoQrs(
  client: Client,
  profile: PublicProfile,
): Promise<{ items: CommissionerPromoQrLink[] }> {
  const origin = siteOrigin()
  const key = profile.uuid.toLowerCase()
  const items = (await listPromoQrsLinkedToCommissioners(client))
    .filter(row => row.commissionerUuid.toLowerCase() === key)
    .map(row => ({
      uuid: row.uuid,
      name: row.name,
      code: row.code,
      pageUrl: `${origin}${promoQrPath(row.code)}`,
      isActive: row.isActive,
    }))
  return { items }
}

export async function getOwnCommissionerRental(client: Client, profileId: number, identifier: string) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { getAdminRental } = await import('./admin-rental.service')
  return toCommissionerRental(await getAdminRental(client, identity.uuid), { includeClientContact: true })
}

export async function getOwnCommissionerRentalFeedback(client: Client, profileId: number, identifier: string) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { getAdminRentalFeedback } = await import('./feedback.service')
  return getAdminRentalFeedback(client, identity.uuid)
}

export async function sendOwnCommissionerWaiverInvite(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: SendWaiverInviteInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { sendCommissionerWaiverInvite } = await import('./waiver.service')
  return sendCommissionerWaiverInvite(event, client, profileId, identity.uuid, input)
}

export async function sendOwnCommissionerFeedbackLink(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: SendFeedbackLinkInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { sendFeedbackLink } = await import('./feedback.service')
  return sendFeedbackLink(event, client, profileId, identity.uuid, input)
}

export async function getOwnCommissionerRentalDevices(client: Client, profileId: number, identifier: string) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { getRentalAssignedDevices } = await import('./registered-device.service')
  const { hostedContextForRental, listOwnHostedDevices } = await import('./commissioner-hosting.service')
  const [rental, assigned, hosted, hostedListing] = await Promise.all([
    getOwnCommissionerRental(client, profileId, identity.uuid),
    getRentalAssignedDevices(client, identity.uuid),
    listOwnHostedDevices(profileId),
    hostedContextForRental(identity.uuid),
  ])
  const assignedUuids = new Set(assigned.items.map(device => device.uuid))
  const productUuids = new Set(rental.items.map(item => item.product.uuid))
  const { listPeerHostedDevices, approvedBorrowsForRental } = await import('./commissioner-borrow.service')
  const [peers, approvedBorrows] = await Promise.all([
    listPeerHostedDevices(profileId, identity.uuid),
    approvedBorrowsForRental(identity.id),
  ])
  const approvedAssetUuids = new Set(approvedBorrows.flatMap((row) => {
    const asset = Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets
    return asset?.uuid ? [asset.uuid] : []
  }))

  return {
    hostedListing: Boolean(hostedListing),
    canAssign: true,
    ready: assigned.ready,
    setupRequired: hosted.setupRequired || peers.setupRequired,
    message: hosted.message || peers.message,
    items: assigned.items.map(toCommissionerAssignedDevice),
    history: assigned.history.map(toCommissionerDeviceRecord),
    assignable: hostedListing
      ? hosted.items.flatMap((item) => {
          if (!item.asset || assignedUuids.has(item.asset.uuid)) {
            return []
          }
          if (item.product?.uuid && productUuids.size && !productUuids.has(item.product.uuid)) {
            return []
          }
          return [{
            uuid: item.asset.uuid,
            assetCode: item.asset.assetCode,
            serialNumber: item.asset.serialNumber,
            status: item.asset.status,
            productName: item.product?.name || 'Equipment',
          }]
        })
      : [],
    borrowed: peers.items.filter(item => approvedAssetUuids.has(item.uuid) && !assignedUuids.has(item.uuid)),
    peers: peers.items,
  }
}

export async function assignOwnCommissionerRentalDevice(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  deviceUuid: string,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const rental = await getOwnCommissionerRental(client, profileId, identity.uuid)
  const { findRegisteredDeviceByUuid } = await import('../repositories/registered-device.repository')
  const { findHostedDeviceByAssetId } = await import('../repositories/commissioner-hosting.repository')
  const { hostedContextForRental } = await import('./commissioner-hosting.service')
  const { assignRegisteredDevice } = await import('./registered-device.service')

  const hostedListing = await hostedContextForRental(identity.uuid)
  const device = await findRegisteredDeviceByUuid(client, deviceUuid)
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const hosted = await findHostedDeviceByAssetId(device.id)
  const ownDevice = Boolean(hosted && hosted.commissioner_id === profileId)
  if (ownDevice && !hostedListing) {
    throw new AppError('The shop assigns shop devices on this booking. Assign a borrowed device the owner approved.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  if (!ownDevice) {
    const { approvedBorrowForRentalAsset } = await import('./commissioner-borrow.service')
    if (!hosted || !(await approvedBorrowForRentalAsset(identity.id, device.id))) {
      throw new AppError('Assign a device assigned to you, or a borrowed device the owner approved.', 422, ERROR_CODES.VALIDATION_ERROR)
    }
  }

  await assignRegisteredDevice(event, client, deviceUuid, { rentalCode: rental.code })
  return getOwnCommissionerRentalDevices(client, profileId, identity.uuid)
}

export async function continueOwnCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  commissionerUuid: string,
  identifier: string,
  input: ContinueCommissionerRentalInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const rental = await getOwnCommissionerRental(client, profileId, identity.uuid)
  const { canModifyAdminRental } = await import('../../utils/waiver-invite')
  if (!canModifyAdminRental(rental)) {
    throw new AppError('That booking can no longer be changed.', 409, ERROR_CODES.CONFLICT)
  }
  const { continueAdminRental } = await import('./admin-rental.service')
  const saved = await continueAdminRental(event, client, profileId, identity.uuid, {
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    pickupTime: input.pickupTime,
    quantity: input.quantity,
    hours: rental.billingUnit === 'hour' ? (rental.billedHours ?? undefined) : undefined,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
    notes: input.notes,
    commissionerUuid,
    addons: savedCommissionerAddonSelections(rental.addons),
  })
  return {
    ...await getOwnCommissionerRental(client, profileId, identity.uuid),
    paymentChange: saved.paymentChange ?? null,
  }
}

export async function confirmOwnCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { confirmAdminRental } = await import('./admin-rental.service')
  await confirmAdminRental(event, client, profileId, identity.uuid, 'commissioner')
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function approveOwnCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { approveAdminRental } = await import('./admin-rental.service')
  await approveAdminRental(event, client, profileId, identity.uuid, 'commissioner')
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function markOwnCommissionerRentalBalancePaid(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: MarkAdminPaidInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { markAdminRentalBalancePaid } = await import('./admin-rental.service')
  await markAdminRentalBalancePaid(event, client, profileId, identity.uuid, input, 'commissioner')
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function markOwnCommissionerRentalPaid(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: MarkAdminPaidInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { markAdminRentalPaid } = await import('./admin-rental.service')
  await markAdminRentalPaid(event, client, profileId, identity.uuid, input, 'commissioner')
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function extendOwnCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: ExtendAdminRentalInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { extendAdminRental } = await import('./admin-rental.service')
  const result = await extendAdminRental(event, client, profileId, identity.uuid, input, 'commissioner')
  if (input.preview) {
    return result
  }
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function listOwnCommissionerRentalExtensions(client: Client, profileId: number, identifier: string) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { listAdminRentalExtensions } = await import('./admin-rental.service')
  const items = await listAdminRentalExtensions(client, identity.uuid)
  return items.map(item => ({
    ...item,
    canCancel: false,
    canEdit: false,
    canEditDates: false,
  }))
}

export async function markOwnCommissionerRentalExtensionPaid(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  extensionUuid: string,
  input: MarkAdminPaidInput,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  const { markAdminRentalExtensionPaid } = await import('./admin-rental.service')
  await markAdminRentalExtensionPaid(event, client, identity.uuid, extensionUuid, input, 'commissioner')
  return getOwnCommissionerRental(client, profileId, identity.uuid)
}

export async function cancelCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: CancelAdminRentalInput = {},
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  if (!canReleaseCommissionerBooking(identity.status) || !canTransitionRentalStatus(identity.status, 'cancelled')) {
    throw new AppError('That booking can no longer be cancelled.', 409, ERROR_CODES.CONFLICT)
  }

  await voidCommissionExpenses(client, identity.id)
  const { restoreRentalWallet } = await import('./wallet.service')
  await restoreRentalWallet(client, identity.id, identity.customer_id, identity.uuid)
  const row = await updateRentalStatus(client, identity.uuid, 'cancelled')
  const reason = input.reason?.trim() || ''
  await insertRentalStatusHistory(client, {
    rentalId: identity.id,
    fromStatus: identity.status,
    toStatus: 'cancelled',
    changedBy: profileId,
    note: [
      'Commissioner cancelled the booking.',
      reason ? `Reason: ${reason}` : '',
    ].filter(Boolean).join(' '),
  })

  const rental = toCommissionerRental(toShopRental(row))
  await recordAudit(event, client, {
    action: 'rental.cancel',
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { status: identity.status },
    next: { status: 'cancelled', source: 'commissioner' },
  })

  return rental
}
