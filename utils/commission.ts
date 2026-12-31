import type {
  AdminCommission,
  AdminCommissionerRank,
  AdminCommissionerSummary,
  CommissionPayout,
} from '~/types/commission'
import { CANCELLED_RENTAL_STATUSES, SHOP_APPROVED_RENTAL_STATUSES } from './constants'
import { rentalPeriodDays } from './rental-window'

export const COMMISSIONER_RELEASE_STATUSES = ['draft', 'pending', 'awaiting_payment'] as const

export function commissionAmount(
  perDay: number,
  startsOn: string,
  endsOn: string,
  quantity: number,
  hours?: number | null,
) {
  const units = Math.max(0, quantity)
  const rate = Number.isFinite(perDay) ? Math.max(0, perDay) : 0
  const span = hours && hours > 0 ? hours / 24 : rentalPeriodDays(startsOn, endsOn)
  return Math.round(rate * span * units * 100) / 100
}

export function canReleaseCommissionerBooking(status: string) {
  return (COMMISSIONER_RELEASE_STATUSES as readonly string[]).includes(status)
}

export function canAcceptCommissionerBooking(status: string) {
  return status === 'pending'
}

export function canConfirmCommissionerBooking(rental: {
  status: string
  totalAmount: number
  depositAmount: number
  voucher?: unknown
  walletAmount?: number | null
}) {
  if (rental.status === 'paid') {
    return true
  }
  const due = Math.max(0, Number(rental.totalAmount || 0) + Number(rental.depositAmount || 0))
  return rental.status === 'awaiting_payment'
    && due === 0
    && Boolean(rental.voucher)
}

export const COMMISSION_EARNED_STATUSES = ['approved', 'ready_for_pickup', 'active', 'overdue', 'returned', 'completed'] as const

export function isCommissionEarned(rentalStatus: string) {
  return (COMMISSION_EARNED_STATUSES as readonly string[]).includes(rentalStatus)
}

/** Commission comes off the sale once the booking is fully paid and confirmed, even if the rental is not done yet. */
export function commissionDeductedFromSale(rentalStatus: string | null | undefined, fullyPaid = false) {
  return Boolean(fullyPaid)
    && Boolean(rentalStatus)
    && (SHOP_APPROVED_RENTAL_STATUSES as readonly string[]).includes(rentalStatus as string)
}

/** Later of the Manila full-payment date and the Manila confirmation date. */
export function commissionSaleDeductionDate(confirmedOn: string | null | undefined, fullyPaidOn: string | null | undefined, fallback?: string | null) {
  const confirmed = confirmedOn || fallback || null
  const paidOn = fullyPaidOn || confirmed
  if (!confirmed) {
    return paidOn
  }
  if (!paidOn) {
    return confirmed
  }
  return paidOn > confirmed ? paidOn : confirmed
}

/**
 * The commission earned so far on a booking whose rent is only partly paid.
 * The share for an unpaid balance is held back until that balance is marked paid.
 */
export function commissionForPaidRent(commission: number, rent: number, balanceDue: number) {
  const full = Math.max(0, Math.round(commission * 100))
  const total = Math.max(0, Math.round(rent * 100))
  const unpaid = Math.min(total, Math.max(0, Math.round(balanceDue * 100)))
  if (!full || !total || !unpaid) {
    return full / 100
  }
  return Math.round(full * (total - unpaid) / total) / 100
}

export function commissionStillToRecord(commissionAmount: number, collectedAmount: number) {
  return Math.max(0, Math.round((Math.max(0, commissionAmount) - Math.max(0, collectedAmount)) * 100) / 100)
}

export function canCollectCommission(expenseStatus: string, rentalStatus: string | null | undefined) {
  return expenseStatus === 'pending' && isCommissionEarned(rentalStatus || '')
}

export function commissionPayoutFromStatuses(statuses: Array<string | null | undefined>): CommissionPayout {
  if (statuses.includes('pending')) {
    return 'unclaimed'
  }
  if (statuses.includes('paid')) {
    return 'collected'
  }
  return 'not_recorded'
}

export function isWaitingCommission(rentalStatus: string, amount: number) {
  return amount > 0
    && !isCommissionEarned(rentalStatus)
    && !(CANCELLED_RENTAL_STATUSES as readonly string[]).includes(rentalStatus)
}

export function commissionerPayoutLabel(payout: CommissionPayout | undefined, rentalStatus: string) {
  if (payout === 'collected') {
    return 'Collected'
  }
  if (payout === 'unclaimed' || isCommissionEarned(rentalStatus)) {
    return 'Unclaimed'
  }
  if ((CANCELLED_RENTAL_STATUSES as readonly string[]).includes(rentalStatus)) {
    return 'None'
  }
  return 'After approval'
}

export function summarizeCommissions(items: AdminCommission[]): AdminCommissionerSummary[] {
  const totals = new Map<string, AdminCommissionerSummary>()

  for (const item of items) {
    const current = totals.get(item.commissioner.uuid) ?? {
      uuid: item.commissioner.uuid,
      firstName: item.commissioner.firstName,
      lastName: item.commissioner.lastName,
      unclaimedAmount: 0,
      collectedAmount: 0,
      unclaimedCount: 0,
      promoQrs: [],
    }
    if (item.status === 'unclaimed') {
      current.unclaimedAmount = Math.round((current.unclaimedAmount + item.amount) * 100) / 100
      current.unclaimedCount += 1
    }
    else {
      current.collectedAmount = Math.round((current.collectedAmount + item.amount) * 100) / 100
    }
    totals.set(item.commissioner.uuid, current)
  }

  return [...totals.values()].sort((left, right) => (
    right.unclaimedAmount - left.unclaimedAmount
    || right.collectedAmount - left.collectedAmount
    || `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`)
  ))
}

function personSortKey(person: { firstName: string, lastName: string }) {
  return `${person.firstName} ${person.lastName}`.trim().toLowerCase()
}

/**
 * Builds commissioner leaderboard rows from earned commissions and permanent customer links.
 * Sorted by total commission amount (highest first); the UI can re-sort by linked customers.
 */
export function buildCommissionerRankings(
  commissioners: Array<{ uuid: string, firstName: string, lastName: string }>,
  items: AdminCommission[],
  linkedCustomersByUuid: Map<string, number> | Record<string, number>,
): AdminCommissionerRank[] {
  const linked = linkedCustomersByUuid instanceof Map
    ? linkedCustomersByUuid
    : new Map(Object.entries(linkedCustomersByUuid))

  const ranks = new Map<string, AdminCommissionerRank>()
  for (const person of commissioners) {
    ranks.set(person.uuid, {
      uuid: person.uuid,
      firstName: person.firstName,
      lastName: person.lastName,
      commissionAmount: 0,
      bookings: 0,
      linkedCustomers: linked.get(person.uuid) ?? 0,
    })
  }

  for (const item of items) {
    const current = ranks.get(item.commissioner.uuid) ?? {
      uuid: item.commissioner.uuid,
      firstName: item.commissioner.firstName,
      lastName: item.commissioner.lastName,
      commissionAmount: 0,
      bookings: 0,
      linkedCustomers: linked.get(item.commissioner.uuid) ?? 0,
    }
    current.commissionAmount = Math.round((current.commissionAmount + item.amount) * 100) / 100
    current.bookings += 1
    ranks.set(item.commissioner.uuid, current)
  }

  return [...ranks.values()].sort((left, right) => (
    right.commissionAmount - left.commissionAmount
    || right.linkedCustomers - left.linkedCustomers
    || personSortKey(left).localeCompare(personSortKey(right))
  ))
}

export function sortCommissionerRanksByLinkedCustomers(ranks: AdminCommissionerRank[]) {
  return [...ranks].sort((left, right) => (
    right.linkedCustomers - left.linkedCustomers
    || right.commissionAmount - left.commissionAmount
    || personSortKey(left).localeCompare(personSortKey(right))
  ))
}
