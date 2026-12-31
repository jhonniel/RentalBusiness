import { fromMinorUnits, toMinorUnits } from './currency'
import { isRefundPayment, paymentKind } from './payment'
import { rentalPeriodDays } from './rental-window'

export interface CommissionerSaleItem {
  quantity: number
  dailyPrice: number
  lineTotal: number
  billingUnit?: 'day' | 'hour' | string | null
  commissionerDailyPrice?: number | null
}

export interface CommissionerSaleBooking {
  commissionerId?: number | null
  hostedListing?: boolean | null
  hostedFloorDaily?: number | null
  billingUnit?: 'day' | 'hour' | string | null
  startsOn: string
  endsOn: string
  totalAmount: number
  discountAmount?: number | null
  walletAmount?: number | null
  items: CommissionerSaleItem[]
  addonTotal?: number | null
}

function money(value: number) {
  return fromMinorUnits(toMinorUnits(Math.max(0, Number(value) || 0)))
}

function paymentDepositHeld(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return 0
  }
  const record = metadata as { includesDeposit?: unknown, depositReturnedAt?: unknown, nonRefundable?: unknown, depositAmount?: unknown }
  if (record.includesDeposit !== true || record.depositReturnedAt || record.nonRefundable === true) {
    return 0
  }
  return Math.max(0, Number(record.depositAmount ?? 0) || 0)
}

function paymentSaleEffect(payment: { amount: number | string, status: string, metadata?: unknown }) {
  if (isRefundPayment(payment)) {
    return -fromMinorUnits(toMinorUnits(Math.max(0, Number(payment.amount))))
  }
  if (payment.status !== 'paid' || paymentKind(payment.metadata) === 'deposit') {
    return 0
  }
  return Math.max(0, Math.round((Number(payment.amount) - paymentDepositHeld(payment.metadata)) * 100) / 100)
}

function itemCommissionerDaily(item: CommissionerSaleItem, hostedFloorDaily?: number | null) {
  const hosted = Math.max(0, Number(hostedFloorDaily) || 0)
  if (hosted > 0) {
    return hosted
  }
  return Math.max(0, Number(item.commissionerDailyPrice) || 0)
}

export function commissionerSaleBookingFromRental(rental: {
  commissioner?: { uuid: string } | null
  hostedListing?: boolean
  hostedFloorDaily?: number | null
  billingUnit?: 'day' | 'hour'
  startsOn: string
  endsOn: string
  totalAmount: number
  discountAmount?: number
  walletAmount?: number
  items: Array<{
    quantity: number
    dailyPrice: number
    lineTotal: number
    billingUnit?: 'day' | 'hour'
    product?: { commissionerDailyPrice?: number | null }
  }>
  addons?: Array<{ lineTotal: number }>
}): CommissionerSaleBooking {
  return {
    commissionerId: rental.commissioner ? 1 : null,
    hostedListing: rental.hostedListing === true,
    hostedFloorDaily: rental.hostedFloorDaily,
    billingUnit: rental.billingUnit,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    totalAmount: rental.totalAmount,
    discountAmount: rental.discountAmount,
    walletAmount: rental.walletAmount,
    items: rental.items.map(item => ({
      quantity: item.quantity,
      dailyPrice: item.dailyPrice,
      lineTotal: item.lineTotal,
      billingUnit: item.billingUnit,
      commissionerDailyPrice: item.product?.commissionerDailyPrice,
    })),
    addonTotal: (rental.addons ?? []).reduce((sum, addon) => sum + Math.max(0, addon.lineTotal), 0),
  }
}

/** True when this commissioner booking has a shop commissioner price to count as sales. */
export function bookingUsesCommissionerPrice(booking: CommissionerSaleBooking) {
  if (!booking.commissionerId && !booking.hostedListing) {
    return false
  }
  if (booking.billingUnit === 'hour' || booking.items.some(item => item.billingUnit === 'hour')) {
    return false
  }
  return booking.items.some(item => itemCommissionerDaily(item, booking.hostedFloorDaily) > 0)
}

/**
 * Shop sales for a commissioner booking: commissioner price for the stay,
 * minus Less per day when the booking applied it, minus voucher and wallet,
 * and never above the rent the customer pays.
 */
export function commissionerShopSale(booking: CommissionerSaleBooking): number | null {
  if (!bookingUsesCommissionerPrice(booking)) {
    return null
  }

  const days = rentalPeriodDays(booking.startsOn, booking.endsOn)
  let kitGross = 0
  let chargedKit = 0
  let kitLine = 0

  for (const item of booking.items) {
    const quantity = Math.max(1, Math.trunc(item.quantity || 1))
    const daily = itemCommissionerDaily(item, booking.hostedFloorDaily)
    kitGross += toMinorUnits(daily * days * quantity)
    chargedKit += toMinorUnits(Math.max(0, Number(item.dailyPrice) || 0) * days * quantity)
    kitLine += toMinorUnits(Math.max(0, Number(item.lineTotal) || 0))
  }

  const lessAmount = Math.max(0, chargedKit - kitLine)
  const addonTotal = toMinorUnits(Math.max(0, Number(booking.addonTotal) || 0))
  const credits = toMinorUnits(Math.max(0, Number(booking.discountAmount) || 0))
    + toMinorUnits(Math.max(0, Number(booking.walletAmount) || 0))
  const rent = toMinorUnits(Math.max(0, Number(booking.totalAmount) || 0))
  const shop = Math.max(0, kitGross - lessAmount + addonTotal - credits)
  return money(fromMinorUnits(Math.min(rent, shop)))
}

export function salesPaymentEffect(payment: {
  amount: number | string
  status: string
  metadata?: unknown
  shopSaleEffect?: number
}) {
  return typeof payment.shopSaleEffect === 'number'
    ? payment.shopSaleEffect
    : paymentSaleEffect(payment)
}

function paymentTime(payment: { paid_at?: string | null, created_at?: string | null }) {
  return Date.parse(payment.paid_at || payment.created_at || '') || 0
}

/**
 * Cap each commissioner-price booking at its shop sale as rent is collected.
 * Payments for other bookings keep the paid-rent sale effect.
 */
export function applyCommissionerShopSales<T extends {
  amount: number | string
  status: string
  metadata?: unknown
  paid_at?: string | null
  created_at?: string | null
  rental_id?: number | null
  shopSaleEffect?: number
}, K extends string | number = number>(
  payments: T[],
  shopSaleByRental: Map<K, number>,
  rentalKeyOf: (payment: T) => K | null = payment => (payment.rental_id ?? null) as K | null,
): T[] {
  if (!shopSaleByRental.size) {
    return payments
  }

  const grouped = new Map<K, T[]>()
  for (const payment of payments) {
    const rentalKey = rentalKeyOf(payment)
    if (rentalKey == null || !shopSaleByRental.has(rentalKey)) {
      continue
    }
    const current = grouped.get(rentalKey) ?? []
    current.push(payment)
    grouped.set(rentalKey, current)
  }

  const effectByPayment = new Map<T, number>()
  for (const [rentalKey, rows] of grouped) {
    const shopSale = shopSaleByRental.get(rentalKey) ?? 0
    const ordered = [...rows].sort((left, right) => paymentTime(left) - paymentTime(right))
    let collected = 0
    let counted = 0
    for (const payment of ordered) {
      collected = Math.max(0, collected + toMinorUnits(paymentSaleEffect(payment)))
      const next = Math.min(collected, toMinorUnits(shopSale))
      effectByPayment.set(payment, fromMinorUnits(next - counted))
      counted = next
    }
  }

  return payments.map((payment) => {
    const effect = effectByPayment.get(payment)
    return effect == null ? payment : { ...payment, shopSaleEffect: effect }
  })
}

export function withoutCommissionerPriceCommissions<T extends {
  category?: string | null
  rental_id?: number | null
}>(expenses: T[], rentalIds: Set<number>) {
  if (!rentalIds.size) {
    return expenses
  }
  return expenses.filter(expense => (
    expense.category !== 'commission'
    || expense.rental_id == null
    || !rentalIds.has(expense.rental_id)
  ))
}
