import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminRentalQuoteQuery, CommissionerRentalQuoteQuery, CreateRentalInput, RentalQuoteQuery, RescheduleOwnRentalInput } from '../../utils/rental-validation'
import type { PublicRental, RentalQuote, RentalReschedulePreview } from '../../types/rental'
import { isBookableProductStatus } from '../../utils/constants'
import { customerBadgesFromStatuses } from '../../utils/customer-badges'
import { evaluateAvailability } from '../../utils/availability'
import { isPastBusinessDate } from '../../utils/datetime'
import { applyBookedRentalPrices } from '../../utils/booked-rental-price'
import { quoteHourlyRentalLine, quoteRentalLine } from '../../utils/pricing'
import { chargedDailyPriceFromRow, chargedHourlyDiscountFromRow, chargedHourlyPriceFromRow, chargedLongStayLessFromRow, productHourlySaleActive, productSaleActive } from '../../utils/product-sale'
import { resolveHourlyRentalWindow, resolveRentalWindow } from '../../utils/rental-window'
import { isRentalCode, toPublicRental } from '../../utils/rental'
import { rentalTotalAfterCredits, rentalWalletCap } from '../../utils/wallet'
import { canTransitionRentalStatus } from '../../utils/rental-status'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { logger } from '../utils/logger'
import { expireUnconfirmedRentals } from './cron.service'
import { getBookedQuantity, listBlockedRanges } from '../repositories/availability.repository'
import { findProductBySlug, findProductByUuid } from '../repositories/product.repository'
import { findProfileById, updateOwnProfile } from '../repositories/profile.repository'
import {
  deleteRentalById,
  findRentalByCode,
  findRentalByUuid,
  findRentalIdentity,
  insertRentalItem,
  insertRentalRequest,
  insertRentalStatusHistory,
  listBookingStatusesByCustomerIds,
  listRentals,
  updateRentalDraft,
  updateRentalItemByRentalId,
  updateRentalStatus,
} from '../repositories/rental.repository'
import { cancelOpenPaymentsByRentalId, findPaidPaymentByRentalId } from '../repositories/payment.repository'
import { getSupabaseAdminClient } from '../utils/supabase'
import { persistRentalAddonLines, quoteSelectedAddons, retainedAddonUuidsForRental } from './addon.service'
import { loadProductAssetStockOrNull, rentableStockForProduct } from './asset-stock.service'
import {
  hostedLineForQuote,
  hostedRentableStock,
  occupyingScopeFor,
  saveHostedBooking,
  type HostedQuoteContext,
} from './commissioner-hosting.service'
import { notifyNewBookingEmails } from './booking-email.service'

type Client = SupabaseClient<Database>

async function loadActiveProduct(client: Client, query: { productUuid?: string, productSlug?: string }) {
  const identifier = query.productUuid || query.productSlug || ''
  const row = query.productUuid || isUuid(identifier)
    ? await findProductByUuid(client, query.productUuid || identifier)
    : await findProductBySlug(client, identifier)

  if (!row || !row.id) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (row.status === 'coming_soon') {
    throw new AppError('That kit is available soon and cannot be booked yet.', 409, ERROR_CODES.CONFLICT)
  }

  if (!isBookableProductStatus(row.status)) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return row
}

export async function buildQuote(client: Client, query: RentalQuoteQuery | AdminRentalQuoteQuery | CommissionerRentalQuoteQuery, options?: {
  exceptRentalUuid?: string
  allowPastStart?: boolean
  confirmedOnly?: boolean
  allowComplimentary?: boolean
  host?: string | null
  hostedCommissionerId?: number
}): Promise<RentalQuote & {
  productId: number
  hasBlockedDates: boolean
  hosted: HostedQuoteContext | null
  hostedCommissionAmount: number
}> {
  const product = await loadActiveProduct(client, query)
  const hourly = typeof query.hours === 'number'
  const window = hourly
    ? resolveHourlyRentalWindow({
        startsOn: query.startsOn,
        pickupTime: query.pickupTime,
        hours: query.hours,
      })
    : resolveRentalWindow(query)
  if (!options?.allowPastStart && isPastBusinessDate(window.startsOn)) {
    throw new AppError('Those dates are in the past.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const hostToken = options?.host || ('host' in query ? String(query.host || '') : '')
  const scope = await occupyingScopeFor({
    host: hostToken || null,
    exceptRentalUuid: options?.exceptRentalUuid,
    commissionerId: options?.hostedCommissionerId,
    productUuid: product.uuid,
  })
  if (scope.hosted && hourly) {
    throw new AppError('Commissioner storefront bookings are daily rentals.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  const booked = await getBookedQuantity(client, product.id, window.startsOn, window.endsOn, {
    pickupAt: window.pickupAt,
    returnAt: window.returnAt,
    exceptRentalUuid: options?.exceptRentalUuid,
    confirmedOnly: options?.confirmedOnly,
    scope: { hosted: scope.hosted, commissionerId: scope.commissionerId },
  })
  const blockedRanges = await listBlockedRanges(client, product.id, window.startsOn, window.endsOn)
  const hasBlockedDates = blockedRanges.length > 0
  const availability = evaluateAvailability({
    ...(scope.hosted && scope.commissionerId
      ? await hostedRentableStock(scope.commissionerId, product.uuid)
      : rentableStockForProduct(product, await loadProductAssetStockOrNull())),
    bookedQuantity: booked,
    requestedQuantity: query.quantity,
    hasBlockedDates,
  })
  const hourlyPrice = chargedHourlyPriceFromRow(product)
  if (hourly && (!product.hourly_enabled || !(hourlyPrice > 0))) {
    throw new AppError('Hourly rental is not available for this equipment.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  const hostedLine = scope.context && !hourly
    ? hostedLineForQuote(scope.context, {
        longStayLess: Number(product.long_stay_less ?? 0),
        longStayMinDays: Number(product.long_stay_min_days ?? 3),
        quantity: query.quantity,
        days: window.days,
        depositAmount: Number(product.deposit_amount),
      })
    : null
  const line = hourly
    ? quoteHourlyRentalLine({
        hourlyPrice,
        depositAmount: Number(product.deposit_amount),
        quantity: query.quantity,
        hours: window.hours,
        hourlyDiscount: chargedHourlyDiscountFromRow(product),
        hourlyLess: Number(product.hourly_less ?? 0),
        hourlyLessHours: Number(product.hourly_less_hours ?? 0),
        hourlyLessMinHours: Number(product.hourly_less_min_hours ?? 1),
      })
    : hostedLine ?? quoteRentalLine({
      dailyPrice: chargedDailyPriceFromRow(product),
      weeklyPrice: product.weekly_price === null ? null : Number(product.weekly_price),
      monthlyPrice: product.monthly_price === null ? null : Number(product.monthly_price),
      depositAmount: Number(product.deposit_amount),
      longStayLess: chargedLongStayLessFromRow(product),
      longStayMinDays: Number(product.long_stay_min_days ?? 3),
      quantity: query.quantity,
      days: window.days,
    })

  const billingUnit = hourly ? 'hour' as const : 'day' as const
  const days = 'days' in line ? line.days : window.days
  const bookedOnSale = hourly
    ? productHourlySaleActive(
        product.hourly_price === null || product.hourly_price === undefined ? null : Number(product.hourly_price),
        product.sale_hourly_price === null || product.sale_hourly_price === undefined
          ? null
          : Number(product.sale_hourly_price),
        product.sale_hourly_ends_at ?? null,
      )
    : hostedLine
      ? false
      : productSaleActive(
          Number(product.daily_price),
          product.sale_daily_price === null || product.sale_daily_price === undefined
            ? null
            : Number(product.sale_daily_price),
          product.sale_ends_at ?? null,
          Date.now(),
          product.sale_starts_at ?? null,
        )
  let exceptRentalId: number | undefined
  let retainUuids: string[] | undefined
  if (options?.exceptRentalUuid) {
    const identity = await findRentalIdentity(client, options.exceptRentalUuid)
    exceptRentalId = identity?.id
    if (identity?.id) {
      retainUuids = await retainedAddonUuidsForRental(client, identity.id)
    }
  }
  const addonQuote = await quoteSelectedAddons(client, product.id, query.addons ?? [], {
    exceptRentalId,
    retainUuids,
    allowComplimentary: options?.allowComplimentary,
  })
  const subtotal = line.lineTotal + addonQuote.total

  const liveQuote = {
    product: {
      uuid: product.uuid,
      slug: product.slug,
      name: product.name,
      sku: product.sku,
    },
    startsOn: window.startsOn,
    endsOn: window.endsOn,
    pickupTime: window.pickupTime,
    pickupAt: window.pickupAt,
    returnAt: window.returnAt,
    days,
    hours: hourly ? window.hours : null,
    billingUnit,
    hourlyPrice: hourly ? hourlyPrice : null,
    quantity: line.quantity,
    dailyPrice: hostedLine ? hostedLine.dailyPrice : chargedDailyPriceFromRow(product),
    bookedOnSale,
    rentAmount: line.rentAmount,
    lessAmount: line.lessAmount,
    lineTotal: line.lineTotal,
    depositAmount: line.depositAmount,
    subtotal,
    totalAmount: subtotal,
    available: availability.available,
    canFulfill: availability.canFulfill,
    addons: addonQuote.lines,
    addonTotal: addonQuote.total,
    productId: product.id,
    hasBlockedDates,
    hosted: scope.context,
    hostedCommissionAmount: hostedLine?.commissionAmount ?? 0,
  }

  if (!options?.exceptRentalUuid) {
    return liveQuote
  }

  const existing = await findRentalByUuid(client, options.exceptRentalUuid)
  if (!existing) {
    return liveQuote
  }

  const items = Array.isArray(existing.rental_items) ? existing.rental_items : []
  const locked = applyBookedRentalPrices(liveQuote, {
    startsOn: existing.starts_on,
    endsOn: existing.ends_on,
    billingUnit: existing.billing_unit === 'hour' ? 'hour' : 'day',
    billedHours: existing.billed_hours ?? null,
    items: items.map(item => ({
      quantity: Number(item.quantity),
      dailyPrice: Number(item.daily_price),
      lineTotal: Number(item.line_total),
      billingUnit: item.billing_unit === 'hour' ? 'hour' : 'day',
      billedHours: item.billed_hours ?? null,
      hourlyPrice: item.hourly_price ?? null,
      bookedOnSale: item.booked_on_sale === true,
    })),
  }, {
    dailyPrice: liveQuote.dailyPrice,
    hourlyPrice: liveQuote.hourlyPrice,
    longStayLess: hostedLine ? Number(product.long_stay_less ?? 0) : chargedLongStayLessFromRow(product),
    longStayMinDays: Number(product.long_stay_min_days ?? 3),
    hourlyDiscount: chargedHourlyDiscountFromRow(product),
    hourlyLess: Number(product.hourly_less ?? 0),
    hourlyLessHours: Number(product.hourly_less_hours ?? 0),
    hourlyLessMinHours: Number(product.hourly_less_min_hours ?? 1),
  })

  return {
    ...liveQuote,
    ...locked,
    productId: product.id,
    hasBlockedDates,
    hosted: liveQuote.hosted,
    hostedCommissionAmount: liveQuote.hostedCommissionAmount,
  }
}

export async function quoteRental(
  client: Client,
  query: RentalQuoteQuery | AdminRentalQuoteQuery,
  options: { confirmedOnly?: boolean, allowComplimentary?: boolean } = {},
) {
  const exceptRentalUuid = 'exceptRentalUuid' in query ? query.exceptRentalUuid : undefined
  const {
    productId: _productId,
    hasBlockedDates: _hasBlockedDates,
    hosted: _hosted,
    hostedCommissionAmount: _hostedCommissionAmount,
    ...quote
  } = await buildQuote(client, query, {
    exceptRentalUuid,
    allowPastStart: Boolean(exceptRentalUuid),
    confirmedOnly: options.confirmedOnly,
    allowComplimentary: options.allowComplimentary,
    host: 'host' in query ? query.host : undefined,
  })
  return quote
}

export async function createRental(
  event: H3Event,
  client: Client,
  profile: { userId: string, profileId: number },
  input: CreateRentalInput,
) {
  await expireUnconfirmedRentals(event).catch(() => undefined)
  const quote = await buildQuote(client, input, { host: input.host || null })

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'Those dates are not available. Another request already holds that kit.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  if (input.status === 'pending') {
    throw new AppError(
      'Sign the waiver and upload identity documents before submitting this request.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const admin = getSupabaseAdminClient()
  await updateOwnProfile(admin, profile.userId, {
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone || null,
  })

  const created = await insertRentalRequest(admin, {
    customer_id: profile.profileId,
    starts_on: quote.startsOn,
    ends_on: quote.endsOn,
    pickup_at: quote.pickupAt,
    return_at: quote.returnAt,
    billing_unit: quote.billingUnit,
    billed_hours: quote.billingUnit === 'hour' ? quote.hours : null,
    status: 'draft',
    subtotal: quote.subtotal,
    deposit_amount: quote.depositAmount,
    discount_amount: 0,
    tax_amount: 0,
    total_amount: quote.totalAmount,
    notes: input.notes || null,
  })

  try {
    await insertRentalItem(admin, {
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

    await persistRentalAddonLines(admin, created.id, quote.addons ?? [])

    await insertRentalStatusHistory(admin, {
      rentalId: created.id,
      fromStatus: null,
      toStatus: 'draft',
      changedBy: profile.profileId,
      note: 'Customer started a rental request.',
    })
  }
  catch (error) {
    await deleteRentalById(admin, created.id)
    throw error
  }

  try {
    if (quote.hosted) {
      await saveHostedBooking(created.uuid, quote.hosted, quote.hostedCommissionAmount)
    }
    else {
      const { applyBookingCommissioner } = await import('./commissioner.service')
      await applyBookingCommissioner(getSupabaseAdminClient(), {
        id: created.id,
        uuid: created.uuid,
        code: created.code,
        status: 'draft',
      }, profile.profileId, {
        productUuid: quote.product.uuid,
        productName: quote.product.name,
        startsOn: quote.startsOn,
        endsOn: quote.endsOn,
        quantity: quote.quantity,
        hours: quote.hours,
      }, {
        referralCommissionerUuid: input.commissionerUuid || null,
      })
    }
  }
  catch (error) {
    if (quote.hosted) {
      await deleteRentalById(admin, created.id)
      throw error
    }
    logger.warn('Commissioner was not applied to a new booking', {
      rentalCode: created.code,
      error: error instanceof Error ? error.message : String(error),
    })
  }

  const row = await findRentalByUuid(client, created.uuid)
  if (!row) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = toPublicRental(row)
  await recordAudit(event, client, {
    action: 'rental.create',
    entity: 'rental_requests',
    entityId: rental.uuid,
    next: { code: rental.code, status: rental.status },
  })

  return rental
}

export async function listOwnRentals(
  client: Client,
  query: { status?: import('../../utils/constants').RentalStatus, page: number, pageSize: number },
  event?: H3Event,
  customerId?: number,
) {
  if (event) {
    await expireUnconfirmedRentals(event).catch(() => undefined)
  }

  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listRentals(client, {
    status: query.status,
    from,
    to: from + query.pageSize - 1,
    hideArchived: true,
    customerId,
  })

  return {
    items: rows.filter(row => !(row as { archived_at?: string | null }).archived_at).map(toPublicRental),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

/** Badges shown beside a customer: Returning Client on the avatar, verified after the name. */
export async function getCustomerBadgeStatus(customerId: number) {
  const statuses = await listBookingStatusesByCustomerIds(getSupabaseAdminClient(), [customerId])
  return customerBadgesFromStatuses(statuses.get(customerId))
}

export async function getOwnRental(client: Client, identifier: string, event?: H3Event) {
  if (event) {
    await expireUnconfirmedRentals(event).catch(() => undefined)
  }

  const row = isUuid(identifier)
    ? await findRentalByUuid(client, identifier)
    : isRentalCode(identifier)
      ? await findRentalByCode(client, identifier)
      : null

  if (!row || (row as { archived_at?: string | null }).archived_at) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return toPublicRental(row)
}

export async function submitOwnRental(event: H3Event, client: Client, profileId: number, identifier: string) {
  const rental = await getOwnRental(client, identifier)

  if (rental.status !== 'draft' || !canTransitionRentalStatus(rental.status, 'pending')) {
    throw new AppError('That rental cannot be submitted.', 409, ERROR_CODES.CONFLICT)
  }

  if (!rental.waiver) {
    throw new AppError('Sign the rental waiver before submitting this request.', 409, ERROR_CODES.CONFLICT)
  }

  if (!rental.identity) {
    throw new AppError('Upload a government ID and selfie before submitting this request.', 409, ERROR_CODES.CONFLICT)
  }

  const item = rental.items[0]
  if (!item) {
    throw new AppError('That rental has no equipment.', 409, ERROR_CODES.CONFLICT)
  }

  await expireUnconfirmedRentals(event).catch(() => undefined)
  const quote = await buildQuote(client, {
    productUuid: item.product.uuid,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    pickupTime: rental.pickupTime,
    quantity: item.quantity,
    hours: rental.billedHours ?? undefined,
  }, {
    exceptRentalUuid: rental.uuid,
  })

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'That quantity is not available for the selected dates.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity || identity.customer_id !== profileId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const admin = getSupabaseAdminClient()
  const row = await updateRentalStatus(admin, rental.uuid, 'pending', 'draft')
  await insertRentalStatusHistory(admin, {
    rentalId: identity.id,
    fromStatus: rental.status,
    toStatus: 'pending',
    changedBy: profileId,
    note: 'Customer submitted a rental request.',
  })

  const next = toPublicRental(row)
  await recordAudit(event, client, {
    action: 'rental.submit',
    entity: 'rental_requests',
    entityId: next.uuid,
    previous: { status: rental.status },
    next: { code: next.code, status: next.status },
  })

  await notifyNewBookingEmails(next)

  return next
}

export async function rescheduleOwnRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  input: RescheduleOwnRentalInput,
): Promise<RentalReschedulePreview | PublicRental> {
  const rental = await getOwnRental(client, identifier)
  if (rental.status !== 'draft') {
    throw new AppError('Only a draft booking can be rescheduled. Contact the shop to change a submitted booking.', 409, ERROR_CODES.CONFLICT)
  }

  const item = rental.items[0]
  if (!item) {
    throw new AppError('That rental has no equipment.', 409, ERROR_CODES.CONFLICT)
  }

  const admin = getSupabaseAdminClient()
  await expireUnconfirmedRentals(event).catch(() => undefined)
  const quote = await buildQuote(admin, {
    productUuid: item.product.uuid,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    pickupTime: input.pickupTime,
    quantity: item.quantity,
    hours: input.hours ?? rental.billedHours ?? undefined,
  }, {
    exceptRentalUuid: rental.uuid,
  })

  const discountAmount = Math.min(rental.discountAmount, quote.totalAmount)
  const walletAmount = Math.min(rental.walletAmount ?? 0, rentalWalletCap(quote.totalAmount, discountAmount))
  const totalAmount = rentalTotalAfterCredits(quote.totalAmount, discountAmount, walletAmount)
  const preview: RentalReschedulePreview = {
    startsOn: quote.startsOn,
    endsOn: quote.endsOn,
    pickupTime: quote.pickupTime,
    pickupAt: quote.pickupAt,
    returnAt: quote.returnAt,
    days: quote.days,
    rentAmount: quote.rentAmount,
    lessAmount: quote.lessAmount,
    discountAmount,
    walletAmount,
    totalAmount,
    depositAmount: quote.depositAmount,
    amountDue: Math.round((totalAmount + quote.depositAmount) * 100) / 100,
    available: quote.available,
    canFulfill: quote.canFulfill,
  }

  if (input.preview) {
    return preview
  }

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'Those dates are not available. Another booking already holds that kit.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const identity = await findRentalIdentity(admin, rental.uuid)
  if (!identity || identity.customer_id !== profileId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const schedule = {
    startsOn: quote.startsOn,
    endsOn: quote.endsOn,
    pickupAt: quote.pickupAt,
    returnAt: quote.returnAt,
    notes: rental.notes,
    subtotal: quote.subtotal,
    depositAmount: quote.depositAmount,
    totalAmount,
    billingUnit: quote.billingUnit,
    billedHours: quote.hours,
  }
  await updateRentalDraft(admin, rental.uuid, schedule)
  await updateRentalItemByRentalId(admin, identity.id, {
    quantity: quote.quantity,
    dailyPrice: quote.dailyPrice,
    lineTotal: quote.lineTotal,
    billingUnit: quote.billingUnit,
    billedHours: quote.hours,
    hourlyPrice: quote.hourlyPrice,
    bookedOnSale: quote.bookedOnSale,
  })
  await updateRentalDraft(admin, rental.uuid, schedule)
  const { recastRentalWallet } = await import('./wallet.service')
  await recastRentalWallet(admin, rental.uuid)

  if (identity.commissioner_id) {
    const commissioner = await findProfileById(admin, identity.commissioner_id)
    if (commissioner) {
      const { syncAssignedCommission } = await import('./commissioner.service')
      await syncAssignedCommission(admin, { id: identity.id, uuid: rental.uuid, code: rental.code }, {
        commissionerUuid: commissioner.uuid,
        productUuid: item.product.uuid,
        productName: item.product.name,
        startsOn: quote.startsOn,
        endsOn: quote.endsOn,
        days: quote.days,
        hours: quote.hours,
        quantity: quote.quantity,
      })
    }
  }

  await insertRentalStatusHistory(admin, {
    rentalId: identity.id,
    fromStatus: rental.status,
    toStatus: rental.status,
    changedBy: profileId,
    note: 'Customer rescheduled the draft booking.',
  })

  await recordAudit(event, client, {
    action: 'rental.schedule.customer',
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { startsOn: rental.startsOn, endsOn: rental.endsOn, pickupTime: rental.pickupTime, totalAmount: rental.totalAmount },
    next: { startsOn: quote.startsOn, endsOn: quote.endsOn, pickupTime: quote.pickupTime, totalAmount },
  })

  return getOwnRental(client, rental.uuid)
}

export async function getOwnRentalCalendar(client: Client, identifier: string) {
  const rental = await getOwnRental(client, identifier)
  const item = rental.items[0]
  if (!item) {
    throw new AppError('That rental has no equipment.', 409, ERROR_CODES.CONFLICT)
  }

  const { getProductAvailabilityCalendar } = await import('./availability.service')
  return getProductAvailabilityCalendar(client, {
    productUuid: item.product.uuid,
    quantity: item.quantity,
    exceptRentalUuid: rental.uuid,
  })
}

export async function cancelOwnRental(event: H3Event, client: Client, profileId: number, identifier: string) {
  const rental = await getOwnRental(client, identifier)
  if (!['draft', 'pending', 'awaiting_payment'].includes(rental.status) || !canTransitionRentalStatus(rental.status, 'cancelled')) {
    throw new AppError('That rental can no longer be cancelled.', 409, ERROR_CODES.CONFLICT)
  }

  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity || identity.customer_id !== profileId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const admin = getSupabaseAdminClient()
  if (await findPaidPaymentByRentalId(admin, identity.id)) {
    throw new AppError('A paid rental cannot be cancelled here.', 409, ERROR_CODES.CONFLICT)
  }

  if (rental.status === 'awaiting_payment') {
    await cancelOpenPaymentsByRentalId(admin, identity.id)
  }

  const { restoreRentalWallet } = await import('./wallet.service')
  await restoreRentalWallet(admin, identity.id, identity.customer_id, rental.uuid)

  const row = await updateRentalStatus(admin, rental.uuid, 'cancelled', rental.status)
  await import('./registered-device.service').then(({ releaseDevicesForRental }) =>
    releaseDevicesForRental(admin, identity.id),
  )
  await insertRentalStatusHistory(admin, {
    rentalId: identity.id,
    fromStatus: rental.status,
    toStatus: 'cancelled',
    changedBy: profileId,
    note: 'Customer cancelled the request.',
  })

  const next = toPublicRental(row)
  await recordAudit(event, client, {
    action: 'rental.cancel',
    entity: 'rental_requests',
    entityId: next.uuid,
    previous: { status: rental.status },
    next: { status: 'cancelled' },
  })

  return next
}
