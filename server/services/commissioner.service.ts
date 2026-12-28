import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PublicProfile } from '../../types/auth'
import type { CommissionerPromoQrLink } from '../../types/notification'
import { commissionAmount, commissionForPaidRent, commissionStillToRecord, canReleaseCommissionerBooking, isCommissionEarned } from '../../utils/commission'
import type { CreateCommissionerRentalInput, rentalQuoteQuerySchema } from '../../utils/rental-validation'
import type { z } from 'zod'
import { canTransitionRentalStatus } from '../../utils/rental-status'
import { isRentalCode, toShopRental } from '../../utils/rental'
import { promoQrPath } from '../../utils/promo-qr'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { commissionPayoutByRentalUuid } from './commission.service'
import { commissionPayoutFromStatuses } from '../../utils/commission'
import { insertExpense, listRecordedCommissionExpenses, updateExpenseByUuid, voidCommissionExpenses } from '../repositories/expense.repository'
import { calendarDateInZone } from '../../utils/datetime'
import { rentalPeriodDays } from '../../utils/rental-window'
import { findLinkedCommissionerUuid } from '../repositories/customer-commissioner.repository'
import { listPromoQrsLinkedToCommissioners } from '../repositories/promo-qr.repository'
import { findProductByUuid, listBookableProducts } from '../repositories/product.repository'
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
  updateRentalCommission,
  updateRentalStatus,
} from '../repositories/rental.repository'
import { ensureBookingCustomer } from './booking-customer'
import { notifyNewBookingEmails } from './booking-email.service'
import { buildQuote } from './rental.service'

type Client = SupabaseClient<Database>
type QuoteInput = z.infer<typeof rentalQuoteQuerySchema>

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

export async function listCommissionerEquipment(client: Client) {
  const rows = await listBookableProducts(client)
  return {
    items: rows.map(row => ({
      uuid: row.uuid,
      name: row.name,
      sku: row.sku,
      commissionPerDay: Number(row.commission_per_day ?? 0),
    })),
  }
}

export async function quoteCommissionerRental(client: Client, input: QuoteInput) {
  const quote = await buildQuote(client, input, { confirmedOnly: true })
  const product = quote.product.uuid ? await findProductByUuid(client, quote.product.uuid) : null
  const commissionPerDay = Number(product?.commission_per_day ?? 0)
  return {
    ...quote,
    commissionPerDay,
    commissionAmount: commissionAmount(commissionPerDay, quote.startsOn, quote.endsOn, quote.quantity, quote.hours),
  }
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
  })

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'Those dates are not available. Another request already holds that kit.',
      409,
      ERROR_CODES.CONFLICT,
    )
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

  return rental
}

export async function listOwnCommissionerRentals(client: Client, profileId: number) {
  const [rows, payouts] = await Promise.all([
    listCommissionerRentals(client, profileId),
    commissionPayoutByRentalUuid(client, profileId),
  ])
  return {
    items: rows.map(row => ({
      ...toShopRental(row),
      commissionStatus: payouts.get(row.uuid) ?? 'not_recorded',
    })),
    page: 1,
    pageSize: rows.length,
    total: rows.length,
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
  const { row, identity } = await loadOwnedRental(client, profileId, identifier)
  const expenses = await listRecordedCommissionExpenses(client, identity.id)
  return {
    ...toShopRental(row),
    commissionStatus: commissionPayoutFromStatuses(expenses.map(expense => expense.status)),
  }
}

export async function cancelCommissionerRental(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
) {
  const { identity } = await loadOwnedRental(client, profileId, identifier)
  if (!canReleaseCommissionerBooking(identity.status) || !canTransitionRentalStatus(identity.status, 'cancelled')) {
    throw new AppError('That booking can no longer be cancelled.', 409, ERROR_CODES.CONFLICT)
  }

  await voidCommissionExpenses(client, identity.id)
  const { restoreRentalWallet } = await import('./wallet.service')
  await restoreRentalWallet(client, identity.id, identity.customer_id, identity.uuid)
  const row = await updateRentalStatus(client, identity.uuid, 'cancelled')
  await insertRentalStatusHistory(client, {
    rentalId: identity.id,
    fromStatus: identity.status,
    toStatus: 'cancelled',
    changedBy: profileId,
    note: 'Commissioner cancelled the booking.',
  })

  const rental = toShopRental(row)
  await recordAudit(event, client, {
    action: 'rental.cancel',
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { status: identity.status },
    next: { status: 'cancelled', source: 'commissioner' },
  })

  return rental
}
