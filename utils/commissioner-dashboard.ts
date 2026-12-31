import { adminRentalGroupOf, isOverdueAnalyticsRental } from './analytics'
import { monthKey, shiftMonth } from './calendar'
import { calendarDateInZone } from './datetime'
import { addCalendarDays } from './expense'
import type { RentalStatus } from './constants'
import type { CommissionerDashboardCharts } from '../types/commissioner-dashboard'

export interface CommissionerDashboardRental {
  status: RentalStatus | string
  startsOn: string
  endsOn: string
  pickupAt?: string | null
  returnAt?: string | null
}

export function commissionerDashboardCounts(rentals: CommissionerDashboardRental[], now = new Date()) {
  const today = calendarDateInZone(now)
  let pending = 0
  let upcoming = 0
  let active = 0
  let overdue = 0
  let done = 0
  let pickupsToday = 0
  let returnsToday = 0
  let awaitingPayment = 0

  for (const rental of rentals) {
    const row = {
      status: rental.status as RentalStatus,
      starts_on: rental.startsOn,
      ends_on: rental.endsOn,
      pickup_at: rental.pickupAt ?? null,
      return_at: rental.returnAt ?? null,
    }
    if (rental.status === 'draft' || rental.status === 'pending') {
      pending += 1
    }
    if (rental.status === 'awaiting_payment') {
      awaitingPayment += 1
    }
    if (isOverdueAnalyticsRental(row, now)) {
      overdue += 1
    }
    const group = adminRentalGroupOf(row, now, today)
    if (group === 'upcoming') {
      upcoming += 1
    }
    if (group === 'active') {
      active += 1
    }
    if (group === 'done') {
      done += 1
    }
    if (rental.status !== 'cancelled' && rental.status !== 'rejected') {
      if (rental.pickupAt && calendarDateInZone(new Date(rental.pickupAt)) === today) {
        pickupsToday += 1
      }
      if (rental.returnAt && calendarDateInZone(new Date(rental.returnAt)) === today) {
        returnsToday += 1
      }
    }
  }

  return {
    pending,
    upcoming,
    active,
    overdue,
    done,
    pickupsToday,
    returnsToday,
    awaitingPayment,
  }
}

export interface CommissionerDashboardChartRental {
  status: string
  createdAt?: string | null
  commissionAmount: number
  productName?: string | null
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  pending: 'Pending',
  awaiting_payment: 'Awaiting payment',
  paid: 'Paid',
  approved: 'Approved',
  ready_for_pickup: 'Ready for pickup',
  active: 'Active',
  overdue: 'Overdue',
  returned: 'Returned',
  completed: 'Completed',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
}

const STATUS_ORDER = [
  'pending',
  'awaiting_payment',
  'paid',
  'approved',
  'ready_for_pickup',
  'active',
  'overdue',
  'returned',
  'completed',
  'draft',
  'cancelled',
  'rejected',
]

function dayLabel(date: string) {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00Z`))
}

function monthLabel(month: string) {
  return new Intl.DateTimeFormat('en-PH', {
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`))
}

function statusLabel(status: string) {
  return STATUS_LABELS[status] ?? status.replaceAll('_', ' ')
}

function isClosedBooking(status: string) {
  return status === 'cancelled' || status === 'rejected'
}

function createdOnOf(value?: string | null) {
  if (!value) {
    return null
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return calendarDateInZone(date)
}

function productNameOf(value?: string | null) {
  return String(value ?? '').trim() || 'Equipment'
}

export function commissionerDashboardCharts(
  rentals: CommissionerDashboardChartRental[],
  commissions: { unclaimedAmount: number, collectedAmount: number, waitingAmount: number },
  now = new Date(),
): CommissionerDashboardCharts {
  const today = calendarDateInZone(now)
  const days = Array.from({ length: 14 }, (_, index) => addCalendarDays(today, index - 13))
  const months = Array.from({ length: 6 }, (_, index) => shiftMonth(monthKey(today), index - 5))
  const bookingsByDay = new Map(days.map(day => [day, 0]))
  const commissionByDay = new Map(days.map(day => [day, 0]))
  const bookingsByMonth = new Map(months.map(month => [month, 0]))
  const statusCounts = new Map<string, number>()
  const equipmentCounts = new Map<string, number>()

  for (const rental of rentals) {
    statusCounts.set(rental.status, (statusCounts.get(rental.status) ?? 0) + 1)
    if (isClosedBooking(rental.status)) {
      continue
    }

    const createdOn = createdOnOf(rental.createdAt)
    if (createdOn && bookingsByDay.has(createdOn)) {
      bookingsByDay.set(createdOn, (bookingsByDay.get(createdOn) ?? 0) + 1)
      commissionByDay.set(createdOn, (commissionByDay.get(createdOn) ?? 0) + Math.max(0, Number(rental.commissionAmount) || 0))
    }
    if (createdOn) {
      const createdMonth = monthKey(createdOn)
      if (bookingsByMonth.has(createdMonth)) {
        bookingsByMonth.set(createdMonth, (bookingsByMonth.get(createdMonth) ?? 0) + 1)
      }
    }

    const productName = productNameOf(rental.productName)
    equipmentCounts.set(productName, (equipmentCounts.get(productName) ?? 0) + 1)
  }

  const statusEntries = [...statusCounts.entries()]
    .sort((left, right) => {
      const leftIndex = STATUS_ORDER.indexOf(left[0])
      const rightIndex = STATUS_ORDER.indexOf(right[0])
      return (leftIndex === -1 ? 99 : leftIndex) - (rightIndex === -1 ? 99 : rightIndex)
    })
  const visibleStatuses = statusEntries.length
    ? statusEntries
    : ['pending', 'awaiting_payment', 'approved', 'active', 'overdue', 'completed'].map(status => [status, 0] as const)
  const equipmentBars = [...equipmentCounts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 6)
    .map(([label, value]) => ({ key: label, label, value }))

  return {
    bookingsByDay: days.map(day => ({ label: dayLabel(day), value: bookingsByDay.get(day) ?? 0 })),
    commissionByDay: days.map(day => ({ label: dayLabel(day), value: Math.round((commissionByDay.get(day) ?? 0) * 100) / 100 })),
    bookingsByMonth: months.map(month => ({ label: monthLabel(month), value: bookingsByMonth.get(month) ?? 0 })),
    statusBars: visibleStatuses.map(([status, value]) => ({
      key: status,
      label: statusLabel(status),
      value,
    })),
    equipmentBars: equipmentBars.length
      ? equipmentBars
      : [{ key: 'none', label: 'No bookings', value: 0 }],
    statusRing: visibleStatuses.map(([status, value]) => ({ label: statusLabel(status), value })),
    commissionRing: [
      { label: 'Unclaimed', value: Math.max(0, commissions.unclaimedAmount) },
      { label: 'Collected', value: Math.max(0, commissions.collectedAmount) },
      { label: 'Waiting', value: Math.max(0, commissions.waitingAmount) },
    ],
  }
}
