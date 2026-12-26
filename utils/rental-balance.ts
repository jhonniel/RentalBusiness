import type { RentalPaymentChange } from '~/types/rental'
import { CANCELLED_RENTAL_STATUSES } from './constants'
import { fromMinorUnits, toMinorUnits } from './currency'
import { isRefundPayment, paymentKind } from './payment'
import { paidPaymentChange, paymentCollectedDeposit, paymentDepositHeld } from './rental'
import { extensionPaymentStatus, separatelyBilledExtensionTotal } from './rental-extension'

export interface BalancePaymentRow {
  amount: number | string
  status: string
  paid_at: string | null
  created_at: string
  metadata?: unknown
}

export interface BalanceExtensionRow {
  uuid: string
  added_amount: number | string
  created_at: string
  cancelled_at?: string | null
}

/** The booking's own payment: the earliest paid one that is not an extension, late fee, balance or refund. */
export function mainPaidPayment<T extends BalancePaymentRow>(payments: T[]): T | null {
  return payments
    .filter(payment => payment.status === 'paid' && paymentKind(payment.metadata) === 'booking')
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))[0] ?? null
}

/** The deposit a booking payment still holds, or null when its metadata does not say. */
export function paymentHeldDeposit(metadata: unknown): number | null {
  if (!paymentCollectedDeposit(metadata)) {
    return null
  }
  const value = Number((metadata as { depositAmount?: unknown }).depositAmount)
  return Number.isFinite(value) ? Math.max(0, value) : null
}

/**
 * Rent still to collect or to give back on a paid booking.
 * Paid so far is the booking payment, plus balances marked paid, minus refunds marked given.
 * Null when the booking has no paid booking payment or was cancelled: nothing is open then.
 */
export function rentalPaymentBalance(input: {
  status: string
  totalAmount: number
  depositAmount: number
  payments: BalancePaymentRow[]
  extensions: BalanceExtensionRow[]
}): RentalPaymentChange | null {
  if ((CANCELLED_RENTAL_STATUSES as readonly string[]).includes(input.status)) {
    return null
  }

  const main = mainPaidPayment(input.payments)
  if (!main) {
    return null
  }

  const settled = input.payments.reduce((sum, payment) => {
    if (payment.status === 'paid' && paymentKind(payment.metadata) === 'balance') {
      // A balance payment is part of the same total. Only its rent portion counts here.
      return sum + toMinorUnits(Number(payment.amount)) - toMinorUnits(paymentDepositHeld(payment.metadata))
    }
    return isRefundPayment(payment) ? sum - toMinorUnits(Number(payment.amount)) : sum
  }, 0)

  const change = paidPaymentChange({
    paidAmount: fromMinorUnits(toMinorUnits(Number(main.amount)) + settled),
    includesDeposit: paymentCollectedDeposit(main.metadata),
    heldDeposit: paymentHeldDeposit(main.metadata) ?? undefined,
    totalAmount: input.totalAmount,
    depositAmount: input.depositAmount,
    billedSeparately: separatelyBilledExtensionTotal(input.extensions.map(extension => ({
      uuid: extension.uuid,
      createdAt: extension.created_at,
      addedAmount: Number(extension.added_amount),
      cancelled: Boolean(extension.cancelled_at),
    })), main.paid_at),
  })

  return {
    ...change,
    depositDue: historicalRentOnlyPaid(main, input.payments) ? 0 : unpaidDepositDue(input),
  }
}

/**
 * Older shop payments marked the booking paid after the rent was collected.
 * Those bookings stay paid. A later partial payment against Total still leaves
 * the unpaid deposit on Balance unpaid.
 */
export function historicalRentOnlyPaid(main: BalancePaymentRow, payments: BalancePaymentRow[]) {
  if (collectedDepositAmount(payments) > 0) {
    return false
  }
  const metadata = main.metadata
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return true
  }
  return (metadata as { partial?: unknown }).partial !== true
}

/** Deposit collected so far on paid payments of this booking, including a later balance payment. */
export function collectedDepositAmount(payments: BalancePaymentRow[]) {
  return payments.reduce((sum, payment) => {
    if (payment.status !== 'paid') {
      return sum
    }
    return sum + paymentDepositHeld(payment.metadata)
  }, 0)
}

/** True when a paid payment on this booking collected the deposit, even if it was later returned. */
export function bookingDepositCollected(payments: BalancePaymentRow[]) {
  return payments.some((payment) => {
    if (payment.status !== 'paid' || !payment.metadata || typeof payment.metadata !== 'object' || Array.isArray(payment.metadata)) {
      return false
    }
    return (payment.metadata as { includesDeposit?: unknown }).includesDeposit === true
  })
}

/**
 * Deposit still to collect on a paid open booking.
 * The deposit is part of Total (rent + deposit). It stays due until payments
 * against that total cover it. A later change to the deposit amount does not
 * reopen a deposit that was already collected in full.
 * The deposit is never part of sales.
 */
export function unpaidDepositDue(input: {
  status: string
  depositAmount: number
  payments: BalancePaymentRow[]
}): number {
  if (input.status === 'completed' || (CANCELLED_RENTAL_STATUSES as readonly string[]).includes(input.status)) {
    return 0
  }
  if (!mainPaidPayment(input.payments)) {
    return 0
  }

  const deposit = Math.max(0, Math.round(Number(input.depositAmount) * 100) / 100)
  const collected = Math.round(collectedDepositAmount(input.payments) * 100) / 100
  if (collected <= 0) {
    return deposit
  }
  if (collected + 0.001 >= deposit) {
    return 0
  }

  const fullCollection = input.payments.some((payment) => {
    if (payment.status !== 'paid' || !paymentCollectedDeposit(payment.metadata)) {
      return false
    }
    const metadata = payment.metadata as { partial?: unknown }
    return metadata.partial !== true
  })
  if (fullCollection) {
    return 0
  }

  return Math.max(0, Math.round((deposit - collected) * 100) / 100)
}

/** Remaining of Total (rent + deposit): unpaid rent plus the unpaid deposit portion. */
export function rentalBalanceUnpaid(balance: { balanceDue?: number, depositDue?: number } | null | undefined) {
  return Math.round((Math.max(0, balance?.balanceDue ?? 0) + Math.max(0, balance?.depositDue ?? 0)) * 100) / 100
}

/**
 * True when the booking has been paid in full.
 * Balance unpaid and an unpaid extension both keep it short of full payment.
 * A booking already marked paid after rent only still counts as fully paid.
 */
export function bookingFullyPaid(input: {
  status: string
  totalAmount: number
  depositAmount: number
  payments: BalancePaymentRow[]
  extensions?: BalanceExtensionRow[]
  pendingExtensionAmount?: number
}) {
  if ((input.pendingExtensionAmount ?? 0) > 0) {
    return false
  }
  const main = mainPaidPayment(input.payments)
  if (!main) {
    return false
  }
  const paidExtensionUuids = new Set(input.payments.flatMap((payment) => {
    const metadata = payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata)
      ? payment.metadata as { extensionUuid?: unknown }
      : {}
    return payment.status === 'paid' && paymentKind(payment.metadata) === 'extension' && typeof metadata.extensionUuid === 'string'
      ? [metadata.extensionUuid]
      : []
  }))
  const unpaidExtension = (input.extensions ?? []).some(extension => !extension.cancelled_at && extensionPaymentStatus({
    extensionCreatedAt: extension.created_at,
    extensionUuid: extension.uuid,
    mainPaidAt: main.paid_at,
    paidExtensionUuids,
  }) === 'unpaid')
  if (unpaidExtension) {
    return false
  }
  const balance = rentalPaymentBalance({
    status: input.status,
    totalAmount: input.totalAmount,
    depositAmount: input.depositAmount,
    payments: input.payments,
    extensions: input.extensions ?? [],
  })
  return rentalBalanceUnpaid(balance) === 0
}

/** Manila date of the latest payment that can finish Total or an extension. */
export function bookingFullyPaidOn(payments: BalancePaymentRow[]) {
  const paid = payments
    .filter(payment => payment.status === 'paid' && payment.paid_at && ['booking', 'balance', 'extension'].includes(paymentKind(payment.metadata)))
    .sort((left, right) => Date.parse(right.paid_at || '') - Date.parse(left.paid_at || ''))[0]
  return paid?.paid_at ?? null
}
