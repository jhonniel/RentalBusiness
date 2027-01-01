import type {
  AnalyticsKpis,
  AnalyticsPoint,
  CommissionerRank,
  DashboardOpenMoney,
  DashboardTodayOps,
  DashboardUtilization,
  PromoSaleComparison,
  SalesDelta,
  TopProduct,
  UtilizationTopItem,
} from '~/types/analytics'
import type { AdminRentalGroup, PaymentStatus, RentalStatus } from './constants'
import { BOOKED_RENTAL_STATUSES, CANCELLED_RENTAL_STATUSES, DONE_RENTAL_STATUSES, OUT_RENTAL_STATUSES } from './constants'
import { commissionDeductedFromSale, commissionSaleDeductionDate, isCommissionEarned } from './commission'
import { calendarDateInZone } from './datetime'
import { isRefundPayment, paymentKind } from './payment'
import { salesPaymentEffect } from './commissioner-sales'
import { amountToPay, isAdminRentalLate, paymentCollectedDeposit, paymentDepositHeld } from './rental'
import { bookingFullyPaid, historicalRentOnlyPaid, mainPaidPayment, rentalPaymentBalance, unpaidDepositDue, type BalanceExtensionRow, type BalancePaymentRow } from './rental-balance'
import { extensionPaymentStatus, rentalActualSale } from './rental-extension'
import { allocateSaleAcrossDays, commissionSaleDays, paymentSaleDays, rentalSaleDays, saleAmountInRange } from './sale-dates'

export interface AnalyticsPaymentRow {
  amount: number
  status: PaymentStatus
  paid_at: string | null
  metadata?: unknown
  rental_id?: number | null
  /** Shop sale counted for this payment when a commissioner booking uses the commissioner price. */
  shopSaleEffect?: number
  rentalStartsOn?: string | null
  rentalEndsOn?: string | null
  rentalStatus?: string | null
}

export interface AnalyticsRentalRow {
  status: RentalStatus
  starts_on: string
  ends_on?: string
  pickup_at?: string | null
  return_at?: string | null
}

export interface AnalyticsExpenseRow {
  amount: number
  status: string
  category?: string
  incurred_on?: string
  rental_id?: number | null
  /** Booking status for a linked commission. Sales deduct it once the booking is fully paid and confirmed, even before it is done. */
  rentalStatus?: string | null
  /** Manila date the booking was marked done. */
  completedOn?: string | null
  /** Manila date the shop confirmed the booking. */
  confirmedOn?: string | null
  /** True when Total and any extension are fully paid. */
  fullyPaid?: boolean | null
  /** Manila date the booking became fully paid. */
  fullyPaidOn?: string | null
  rentalStartsOn?: string | null
  rentalEndsOn?: string | null
}

export interface AnalyticsProductRow {
  uuid?: string
  name?: string
  quantity: number
  replacement_value: number | null
  damaged_quantity?: number | null
  maintenance_quantity?: number | null
  lost_quantity?: number | null
}

export interface AnalyticsRentalItemRow {
  quantity: number
  rentalStatus: RentalStatus
  product: {
    uuid: string
    name: string
    sku: string
  }
  rentalUuid?: string
  bookedOnSale?: boolean
  lineTotal?: number
  startsOn?: string
  endsOn?: string
  pickupAt?: string | null
  returnAt?: string | null
}

export interface OpenMoneyRentalRow {
  status: string
  totalAmount: number
  depositAmount: number
  payments: BalancePaymentRow[]
  extensions?: BalanceExtensionRow[]
  archivedAt?: string | null
}

const TODAY_OPS_STATUSES = [...BOOKED_RENTAL_STATUSES, ...OUT_RENTAL_STATUSES] as const

export function lastCalendarDays(count: number, today: string = calendarDateInZone()): string[] {
  const [year, month, day] = today.split('-').map(Number)
  const start = Date.UTC(year, month - 1, day)
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start - (count - 1 - index) * 86_400_000)
    return date.toISOString().slice(0, 10)
  })
}

export function monthStart(today: string = calendarDateInZone()): string {
  return `${today.slice(0, 7)}-01`
}

export function previousMonthRange(today: string = calendarDateInZone()) {
  const [year, month] = today.split('-').map(Number) as [number, number]
  const lastDay = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10)
  return { startsOn: monthStart(lastDay), endsOn: lastDay }
}

export function netRevenueShare(netRevenue: number, totalSales: number): SalesDelta | null {
  if (totalSales <= 0) {
    return null
  }
  const percent = Math.round(Math.abs(netRevenue / totalSales) * 100)
  if (percent === 0) {
    return { direction: 'flat', percent: 0 }
  }
  return { direction: netRevenue > 0 ? 'up' : 'down', percent }
}

export function salesDelta(current: number, previous: number): SalesDelta {
  const change = current - previous
  if (previous <= 0) {
    return { direction: current > 0 ? 'up' : 'flat', percent: current > 0 ? null : 0 }
  }
  const percent = Math.round(Math.abs(change / previous) * 100)
  if (percent === 0) {
    return { direction: 'flat', percent: 0 }
  }
  return { direction: change > 0 ? 'up' : 'down', percent }
}

/** Days in an Asia/Manila month, stopping at today when the month is still open. */
export function calendarDaysInMonth(month: string, today: string = calendarDateInZone()): string[] {
  const [year, monthNumber] = month.split('-').map(Number)
  if (!year || !monthNumber || monthNumber < 1 || monthNumber > 12) {
    return []
  }

  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const days: string[] = []
  for (let day = 1; day <= lastDay; day += 1) {
    const label = `${month}-${String(day).padStart(2, '0')}`
    if (label > today) {
      break
    }
    days.push(label)
  }
  return days
}

/** Months in an Asia/Manila year, stopping at the current month when the year is still open. */
export function calendarMonthsInYear(year: string, today: string = calendarDateInZone()): string[] {
  if (!/^\d{4}$/.test(year)) {
    return []
  }

  const months: string[] = []
  for (let month = 1; month <= 12; month += 1) {
    const label = `${year}-${String(month).padStart(2, '0')}`
    if (label > today.slice(0, 7)) {
      break
    }
    months.push(label)
  }
  return months
}

export function paidSalesOn(payments: AnalyticsPaymentRow[], startOn: string, endOn: string): number {
  return payments.reduce((sum, payment) => {
    if (!countsInSales(payment) || !payment.paid_at) {
      return sum
    }

    const paidOn = calendarDateInZone(payment.paid_at)
    if (paidOn < startOn || paidOn > endOn) {
      return sum
    }

    return sum + (isRefundPayment(payment) ? -Number(payment.amount) : Number(payment.amount))
  }, 0)
}

const COMMITTED_RENTAL_STATUSES = [...BOOKED_RENTAL_STATUSES, ...OUT_RENTAL_STATUSES] as const

function rentalWindow(row: AnalyticsRentalRow) {
  const start = Date.parse(row.pickup_at || `${row.starts_on}T00:00:00+08:00`)
  const end = Date.parse(row.return_at || `${row.ends_on || row.starts_on}T00:00:00+08:00`)
  const returnAt = row.return_at ? end : end + (Number.isNaN(end) ? 0 : 86_400_000)
  if (Number.isNaN(start) || Number.isNaN(returnAt)) {
    return null
  }

  return { start, end: returnAt }
}

export function isOngoingRental(row: AnalyticsRentalRow, now = new Date()): boolean {
  if (!(COMMITTED_RENTAL_STATUSES as readonly string[]).includes(row.status)) {
    return false
  }

  if ((OUT_RENTAL_STATUSES as readonly string[]).includes(row.status)) {
    return true
  }

  const window = rentalWindow(row)
  if (!window) {
    return false
  }

  const instant = now.getTime()
  return window.start <= instant && instant < window.end
}

/** Which Rentals group a booking is in right now. Null for drafts, requests still waiting, and bookings past their return that are not marked done. */
export function adminRentalGroupOf(
  row: AnalyticsRentalRow,
  now = new Date(),
  today = calendarDateInZone(now),
): AdminRentalGroup | null {
  if ((DONE_RENTAL_STATUSES as readonly string[]).includes(row.status)) {
    return 'done'
  }
  if ((CANCELLED_RENTAL_STATUSES as readonly string[]).includes(row.status)) {
    return 'cancelled'
  }
  if (isOngoingRental(row, now)) {
    return 'active'
  }
  const ahead = row.pickup_at ? Date.parse(row.pickup_at) > now.getTime() : row.starts_on >= today
  return (BOOKED_RENTAL_STATUSES as readonly string[]).includes(row.status) && ahead ? 'upcoming' : null
}

/** Past return time and still out — dashboard Overdue counts these live (does not wait for the cron status flip). */
export function isOverdueAnalyticsRental(row: AnalyticsRentalRow, now = new Date()) {
  return isAdminRentalLate({
    status: row.status,
    returnAt: row.return_at,
    endsOn: row.ends_on || row.starts_on,
  }, now)
}

function isRentPayment(metadata: unknown) {
  return paymentKind(metadata) === 'booking'
}

/** Paid payments, and refunds given back to the customer, which come off sales on the day they were given. */
function countsInSales(payment: AnalyticsPaymentRow) {
  return payment.status === 'paid' || isRefundPayment(payment)
}

/** The Manila date each rental was first paid. */
export function rentalSaleDates(payments: AnalyticsPaymentRow[]): Map<number, string> {
  const first = new Map<number, string>()
  for (const payment of payments) {
    if (payment.status !== 'paid' || !payment.paid_at || payment.rental_id == null || !isRentPayment(payment.metadata)) {
      continue
    }
    const current = first.get(payment.rental_id)
    if (!current || Date.parse(payment.paid_at) < Date.parse(current)) {
      first.set(payment.rental_id, payment.paid_at)
    }
  }
  return new Map([...first].map(([rentalId, paidAt]) => [rentalId, calendarDateInZone(paidAt)]))
}

function paymentDays(payment: AnalyticsPaymentRow): string[] {
  return paymentSaleDays({
    startsOn: payment.rentalStartsOn,
    endsOn: payment.rentalEndsOn,
    status: payment.rentalStatus,
    kind: paymentKind(payment.metadata),
    paidAt: payment.paid_at,
  })
}

function rentalDatesById(payments: AnalyticsPaymentRow[]) {
  const dates = new Map<number, { startsOn: string, endsOn: string, status: string | null }>()
  for (const payment of payments) {
    if (payment.rental_id == null || !payment.rentalStartsOn || !payment.rentalEndsOn || dates.has(payment.rental_id)) {
      continue
    }
    dates.set(payment.rental_id, {
      startsOn: payment.rentalStartsOn,
      endsOn: payment.rentalEndsOn,
      status: payment.rentalStatus ?? null,
    })
  }
  return dates
}

export function saleReportExpenses<T extends {
  category: string
  status: string
  incurred_on: string
  amount: number
  rental_id?: number | null
  rentalStatus?: string | null
  completedOn?: string | null
  confirmedOn?: string | null
  fullyPaid?: boolean | null
  fullyPaidOn?: string | null
  rentalStartsOn?: string | null
  rentalEndsOn?: string | null
}>(expenses: T[], startsOn: string, endsOn: string): T[] {
  return expenses.flatMap((expense) => {
    if (expense.category !== 'commission') {
      return expense.incurred_on >= startsOn && expense.incurred_on <= endsOn ? [expense] : []
    }
    const countedOn = commissionSaleDate(expense)
    if (!countedOn) {
      return []
    }
    const days = commissionSaleDays({
      startsOn: expense.rentalStartsOn,
      endsOn: expense.rentalEndsOn,
      status: expense.rentalStatus,
      fallbackOn: countedOn,
    })
    return allocateSaleAcrossDays(Number(expense.amount), days)
      .filter(part => part.date >= startsOn && part.date <= endsOn && part.amount !== 0)
      .map(part => ({ ...expense, incurred_on: part.date, amount: part.amount }))
  })
}

/**
 * Date a commission comes off sales.
 * A booking commission comes off once the booking is fully paid and confirmed, even if the rental is not done.
 * It comes off on the later of the Manila full-payment date and the Manila confirmation date.
 * A commission with no booking still comes off on the day it was recorded.
 */
export function commissionSaleDate(expense: AnalyticsExpenseRow): string | null {
  if (expense.category !== 'commission' || expense.status === 'void') {
    return null
  }
  if (expense.rental_id == null) {
    return expense.incurred_on ?? null
  }
  if (!commissionDeductedFromSale(expense.rentalStatus, expense.fullyPaid === true)) {
    return null
  }
  return commissionSaleDeductionDate(expense.confirmedOn, expense.fullyPaidOn, expense.incurred_on)
}

export function actualSalesOn(
  payments: AnalyticsPaymentRow[],
  expenses: AnalyticsExpenseRow[],
  startOn: string,
  endOn: string,
  _saleDates: Map<number, string> = rentalSaleDates(payments),
): number {
  const sales = payments.reduce((sum, payment) => {
    if (!countsInSales(payment) || !payment.paid_at) {
      return sum
    }
    const days = paymentDays(payment)
    return sum + allocateSaleAcrossDays(salesPaymentEffect(payment), days)
      .filter(part => part.date >= startOn && part.date <= endOn)
      .reduce((partSum, part) => partSum + Math.round(part.amount * 100), 0)
  }, 0)
  const rentalDates = rentalDatesById(payments)
  const commissions = expenses.reduce((sum, expense) => {
    const countedOn = commissionSaleDate(expense)
    if (!countedOn) {
      return sum
    }
    const rental = expense.rental_id == null ? null : rentalDates.get(expense.rental_id)
    const days = commissionSaleDays({
      startsOn: expense.rentalStartsOn ?? rental?.startsOn,
      endsOn: expense.rentalEndsOn ?? rental?.endsOn,
      status: expense.rentalStatus ?? rental?.status,
      fallbackOn: countedOn,
    })
    return sum + allocateSaleAcrossDays(Number(expense.amount), days)
      .filter(part => part.date >= startOn && part.date <= endOn)
      .reduce((partSum, part) => partSum + Math.round(part.amount * 100), 0)
  }, 0)
  return (sales - commissions) / 100
}

export function buildKpis(input: {
  payments: AnalyticsPaymentRow[]
  rentals: AnalyticsRentalRow[]
  expenses: AnalyticsExpenseRow[]
  products: AnalyticsProductRow[]
  customerCount: number
  today?: string
  now?: Date
}): AnalyticsKpis {
  const today = input.today ?? calendarDateInZone()
  const now = input.now ?? new Date()
  const saleDates = rentalSaleDates(input.payments)
  const groups = input.rentals.map(row => adminRentalGroupOf(row, now, today))
  const totalSales = actualSalesOn(input.payments, input.expenses, '1970-01-01', today, saleDates)
  const todaySales = actualSalesOn(input.payments, input.expenses, today, today, saleDates)
  const monthSales = actualSalesOn(input.payments, input.expenses, monthStart(today), today, saleDates)
  const lastMonth = previousMonthRange(today)
  const lastMonthSales = actualSalesOn(input.payments, input.expenses, lastMonth.startsOn, lastMonth.endsOn, saleDates)
  const totalExpenses = input.expenses
    .filter(expense => expense.status !== 'void' && expense.category !== 'commission')
    .reduce((sum, expense) => sum + Number(expense.amount), 0)
  const totalCommissions = input.expenses
    .filter(expense => expense.status !== 'void' && expense.category === 'commission')
    .reduce((sum, expense) => sum + Math.round(Number(expense.amount) * 100), 0) / 100

  return {
    totalSales,
    todaySales,
    monthSales,
    lastMonthSales,
    monthSalesDelta: salesDelta(monthSales, lastMonthSales),
    pendingRentals: input.rentals.filter(row => ['pending', 'awaiting_payment'].includes(row.status)).length,
    activeRentals: groups.filter(group => group === 'active').length,
    upcomingRentals: groups.filter(group => group === 'upcoming').length,
    overdueRentals: input.rentals.filter(row => isOverdueAnalyticsRental(row, now)).length,
    doneRentals: groups.filter(group => group === 'done').length,
    cancelledRentals: groups.filter(group => group === 'cancelled').length,
    totalExpenses,
    totalCommissions,
    totalSpent: Math.round((totalExpenses + totalCommissions) * 100) / 100,
    netRevenue: totalSales - totalExpenses,
    netRevenueShare: netRevenueShare(totalSales - totalExpenses, totalSales),
    totalCustomers: input.customerCount,
    inventoryValue: input.products.reduce((sum, product) => (
      sum + Number(product.quantity) * Number(product.replacement_value ?? 0)
    ), 0),
  }
}

export function salesByDay(payments: AnalyticsPaymentRow[], days: string[], expenses: AnalyticsExpenseRow[] = []): AnalyticsPoint[] {
  const saleDates = rentalSaleDates(payments)
  return days.map(label => ({
    label,
    value: actualSalesOn(payments, expenses, label, label, saleDates),
  }))
}

export function salesByMonth(payments: AnalyticsPaymentRow[], months: string[], expenses: AnalyticsExpenseRow[] = [], today: string = calendarDateInZone()): AnalyticsPoint[] {
  const saleDates = rentalSaleDates(payments)
  return months.map((month) => {
    const days = calendarDaysInMonth(month, today)
    const startsOn = days[0] ?? `${month}-01`
    const endsOn = days[days.length - 1] ?? startsOn
    return {
      label: month,
      value: actualSalesOn(payments, expenses, startsOn, endsOn, saleDates),
    }
  })
}

/** Asia/Manila months and years that have a counted rental day or commission on the sales chart. */
export function salesPeriodsWithData(
  payments: AnalyticsPaymentRow[],
  expenses: AnalyticsExpenseRow[],
  today: string = calendarDateInZone(),
): { months: string[], years: string[] } {
  const dates = new Set<string>()
  const rentalDates = rentalDatesById(payments)

  for (const payment of payments) {
    if (!countsInSales(payment) || !payment.paid_at) {
      continue
    }
    for (const day of paymentDays(payment)) {
      if (day <= today) {
        dates.add(day)
      }
    }
  }

  for (const expense of expenses) {
    if (expense.category !== 'commission' || expense.status === 'void') {
      continue
    }
    const countedOn = commissionSaleDate(expense)
    if (!countedOn) {
      continue
    }
    const rental = expense.rental_id == null ? null : rentalDates.get(expense.rental_id)
    for (const day of commissionSaleDays({
      startsOn: expense.rentalStartsOn ?? rental?.startsOn,
      endsOn: expense.rentalEndsOn ?? rental?.endsOn,
      status: expense.rentalStatus ?? rental?.status,
      fallbackOn: countedOn,
    })) {
      if (day <= today) {
        dates.add(day)
      }
    }
  }

  const months = [...new Set([...dates].map(date => date.slice(0, 7)))].sort().reverse()
  const years = [...new Set(months.map(month => month.slice(0, 4)))].sort().reverse()
  return { months, years }
}

export function rentalsByStatus(rentals: AnalyticsRentalRow[]): AnalyticsPoint[] {
  const counts = new Map<string, number>()
  for (const rental of rentals) {
    counts.set(rental.status, (counts.get(rental.status) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1])
    .map(([label, value]) => ({ label, value }))
}

export interface AnalyticsCommissionRow {
  commissionAmount: number
  status: RentalStatus
  commissioner: {
    uuid: string
    firstName: string
    lastName: string
  } | null
}

export function commissionerRanks(rows: AnalyticsCommissionRow[]): CommissionerRank[] {
  const totals = new Map<string, CommissionerRank>()

  for (const row of rows) {
    if (!row.commissioner || row.commissionAmount <= 0 || !isCommissionEarned(row.status)) {
      continue
    }

    const current = totals.get(row.commissioner.uuid) ?? {
      uuid: row.commissioner.uuid,
      firstName: row.commissioner.firstName,
      lastName: row.commissioner.lastName,
      commissionAmount: 0,
      bookings: 0,
    }
    current.commissionAmount = Math.round((current.commissionAmount + row.commissionAmount) * 100) / 100
    current.bookings += 1
    totals.set(row.commissioner.uuid, current)
  }

  return [...totals.values()].sort((left, right) => {
    const amount = right.commissionAmount - left.commissionAmount
    if (amount !== 0) {
      return amount
    }
    return `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`)
  })
}

export function topRentedProducts(items: AnalyticsRentalItemRow[], limit = 5): TopProduct[] {
  const totals = new Map<string, TopProduct>()

  for (const item of items) {
    if (['draft', 'cancelled', 'rejected'].includes(item.rentalStatus)) {
      continue
    }

    const current = totals.get(item.product.uuid) ?? {
      uuid: item.product.uuid,
      name: item.product.name,
      sku: item.product.sku,
      quantity: 0,
    }
    current.quantity += item.quantity
    totals.set(item.product.uuid, current)
  }

  return [...totals.values()]
    .sort((left, right) => right.quantity - left.quantity)
    .slice(0, limit)
}

export interface PromoSaleBookingRow {
  uuid: string
  status: RentalStatus | string
  startsOn: string
  endsOn?: string
  /** True when any kit line was charged during a sale. */
  bookedOnSale: boolean
  totalAmount: number
  depositAmount: number
  /** Commission to deduct from this booking’s sale once it is fully paid and confirmed, even before it is done. */
  commissionAmount: number
  payments: BalancePaymentRow[]
  extensions?: BalanceExtensionRow[]
  /** When set, actual sales use this commissioner-price amount instead of rent minus commission. */
  shopSale?: number | null
}

/** Compare sale-priced vs regular-priced bookings using actual sales (after discounts and unpaid balance; commission comes off once the booking is fully paid and confirmed, even before it is done). */
export function promoSaleComparison(
  bookings: PromoSaleBookingRow[],
  startsOn: string,
  endsOn: string,
): PromoSaleComparison {
  let saleRentAmount = 0
  let regularRentAmount = 0
  let saleBookings = 0
  let regularBookings = 0

  for (const booking of bookings) {
    if (['draft', 'cancelled', 'rejected'].includes(booking.status)) {
      continue
    }
    const days = rentalSaleDays(booking.startsOn || '', booking.endsOn || booking.startsOn || '')
    const daysInRange = days.filter(day => day >= startsOn && day <= endsOn)
    if (!days.length || !daysInRange.length) {
      continue
    }

    const balance = rentalPaymentBalance({
      status: booking.status,
      totalAmount: booking.totalAmount,
      depositAmount: booking.depositAmount,
      payments: booking.payments,
      extensions: booking.extensions ?? [],
    })
    const actual = rentalActualSale({
      totalAmount: booking.totalAmount,
      commissionAmount: Math.max(0, booking.commissionAmount),
      payments: booking.payments,
      extensions: booking.extensions ?? [],
      pendingBalance: balance?.balanceDue ?? 0,
      shopSale: booking.shopSale,
      status: booking.status,
      fullyPaid: bookingFullyPaid({
        status: booking.status,
        totalAmount: booking.totalAmount,
        depositAmount: booking.depositAmount,
        payments: booking.payments,
        extensions: booking.extensions ?? [],
      }),
    })

    const portion = saleAmountInRange(actual, days, startsOn, endsOn)
    if (booking.bookedOnSale) {
      saleBookings += 1
      saleRentAmount = Math.round((saleRentAmount + portion) * 100) / 100
    }
    else {
      regularBookings += 1
      regularRentAmount = Math.round((regularRentAmount + portion) * 100) / 100
    }
  }

  const total = saleBookings + regularBookings
  let leader: PromoSaleComparison['leader'] = 'none'
  if (total > 0) {
    if (saleBookings === regularBookings) {
      leader = 'tie'
    }
    else {
      leader = saleBookings > regularBookings ? 'sale' : 'regular'
    }
  }

  return {
    startsOn,
    endsOn,
    saleBookings,
    regularBookings,
    saleRentAmount,
    regularRentAmount,
    leader,
  }
}

function rentalCalendarDay(iso: string | null | undefined, fallback: string): string {
  if (iso) {
    return calendarDateInZone(iso)
  }
  return fallback
}

/** Pickups due today, returns due today, and awaiting-payment count. */
export function dashboardTodayOps(
  rentals: AnalyticsRentalRow[],
  today: string = calendarDateInZone(),
): DashboardTodayOps {
  let pickupsToday = 0
  let returnsToday = 0
  let awaitingPayment = 0

  for (const rental of rentals) {
    if (rental.status === 'awaiting_payment') {
      awaitingPayment += 1
    }
    if (!(TODAY_OPS_STATUSES as readonly string[]).includes(rental.status)) {
      continue
    }
    const pickupDay = rentalCalendarDay(rental.pickup_at, rental.starts_on)
    const returnDay = rentalCalendarDay(rental.return_at, rental.ends_on || rental.starts_on)
    if (pickupDay === today) {
      pickupsToday += 1
    }
    if (returnDay === today) {
      returnsToday += 1
    }
  }

  return { pickupsToday, returnsToday, awaitingPayment }
}

function paidExtensionUuids(payments: BalancePaymentRow[]) {
  return new Set(payments.flatMap((payment) => {
    if (payment.status !== 'paid' || paymentKind(payment.metadata) !== 'extension') {
      return []
    }
    const uuid = payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata)
      ? (payment.metadata as { extensionUuid?: unknown }).extensionUuid
      : null
    return typeof uuid === 'string' ? [uuid] : []
  }))
}

/** Unpaid extensions billed after the booking payment. */
function unpaidExtensionDue(rental: OpenMoneyRentalRow): number {
  const main = mainPaidPayment(rental.payments)
  if (!main) {
    return 0
  }

  const paidUuids = paidExtensionUuids(rental.payments)
  const total = (rental.extensions ?? [])
    .filter(extension => !extension.cancelled_at && extensionPaymentStatus({
      extensionCreatedAt: extension.created_at,
      extensionUuid: extension.uuid,
      mainPaidAt: main.paid_at,
      paidExtensionUuids: paidUuids,
    }) === 'unpaid')
    .reduce((sum, extension) => sum + Math.round(Number(extension.added_amount) * 100), 0)

  return total / 100
}

function rentalClosedForOpenMoney(rental: OpenMoneyRentalRow) {
  return rental.status === 'draft'
    || rental.status === 'pending'
    || rental.status === 'completed'
    || Boolean(rental.archivedAt)
    || (CANCELLED_RENTAL_STATUSES as readonly string[]).includes(rental.status)
}

/** Rent still to collect on one booking: awaiting payment, a paid-booking balance, or an unpaid extension. */
function openRentDue(rental: OpenMoneyRentalRow): number {
  if (rentalClosedForOpenMoney(rental)) {
    return 0
  }

  const balance = rentalPaymentBalance({
    status: rental.status,
    totalAmount: rental.totalAmount,
    depositAmount: rental.depositAmount,
    payments: rental.payments,
    extensions: rental.extensions ?? [],
  })
  const balanceDue = balance?.balanceDue ?? 0
  const waitingForFirstPayment = rental.status === 'awaiting_payment'
    && !mainPaidPayment(rental.payments)
  const bookingDue = balanceDue > 0
    ? balanceDue
    : waitingForFirstPayment
      ? amountToPay({ totalAmount: rental.totalAmount })
      : 0

  return Math.round((bookingDue + unpaidExtensionDue(rental)) * 100) / 100
}

const DEPOSIT_CLOSED_STATUSES = ['draft', 'pending', 'awaiting_payment', 'completed', ...CANCELLED_RENTAL_STATUSES] as const

function paymentDepositReleased(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return false
  }
  const record = metadata as { depositReturnedAt?: unknown, nonRefundable?: unknown }
  return Boolean(record.depositReturnedAt) || record.nonRefundable === true
}

/**
 * Deposit still held on one booking.
 * A collected deposit is held until the booking is finished or that deposit is returned
 * or kept as non-refundable. An older rent-only payment still holds the kit deposit
 * once the booking is fully paid. A partial Total payment does not hold it yet.
 */
export function rentalDepositHeld(rental: OpenMoneyRentalRow): number {
  if (rental.archivedAt || (DEPOSIT_CLOSED_STATUSES as readonly string[]).includes(rental.status)) {
    return 0
  }

  const released = rental.payments.some(payment => payment.status === 'paid' && paymentDepositReleased(payment.metadata))
  if (released) {
    return 0
  }

  const main = mainPaidPayment(rental.payments)
  const legacyHold = Boolean(main && historicalRentOnlyPaid(main, rental.payments))
  if (!legacyHold && unpaidDepositDue({
    status: rental.status,
    depositAmount: rental.depositAmount,
    payments: rental.payments,
  }) > 0) {
    return 0
  }

  const collected = rental.payments.find(payment => (
    payment.status === 'paid' && paymentCollectedDeposit(payment.metadata)
  ))
  if (!collected && !legacyHold) {
    return 0
  }

  const fromPayment = rental.payments.reduce((sum, payment) => {
    if (payment.status !== 'paid' || paymentDepositReleased(payment.metadata)) {
      return sum
    }
    return sum + paymentDepositHeld(payment.metadata)
  }, 0)
  if (fromPayment > 0) {
    return Math.round(fromPayment * 100) / 100
  }

  return Math.max(0, Number(rental.depositAmount) || 0)
}

/** True when Total and any unpaid extension are fully collected. */
function rentalFullyPaid(rental: OpenMoneyRentalRow) {
  return bookingFullyPaid({
    status: rental.status,
    totalAmount: rental.totalAmount,
    depositAmount: rental.depositAmount,
    payments: rental.payments,
    extensions: rental.extensions ?? [],
  })
}

/** Unpaid rent balances and deposits the shop still holds. */
export function dashboardOpenMoney(
  rentals: OpenMoneyRentalRow[],
): DashboardOpenMoney {
  let unpaidRentBalance = 0
  let unpaidRentBookings = 0
  let depositsHeld = 0
  let depositsHeldCount = 0

  for (const rental of rentals) {
    const due = openRentDue(rental)
    if (due > 0) {
      unpaidRentBookings += 1
      unpaidRentBalance = Math.round((unpaidRentBalance + due) * 100) / 100
    }

    const held = rentalFullyPaid(rental) ? rentalDepositHeld(rental) : 0
    if (held > 0) {
      depositsHeldCount += 1
      depositsHeld = Math.round((depositsHeld + held) * 100) / 100
    }
  }

  return {
    unpaidRentBalance,
    unpaidRentBookings,
    depositsHeld,
    depositsHeldCount,
  }
}

function productCapacityUnits(product: AnalyticsProductRow): number {
  return Math.max(
    0,
    Number(product.quantity)
    - Number(product.damaged_quantity ?? 0)
    - Number(product.maintenance_quantity ?? 0)
    - Number(product.lost_quantity ?? 0),
  )
}

export interface AnalyticsAddonRow {
  uuid?: string
  name?: string
  quantity: number
}

export interface AnalyticsAddonItemRow {
  quantity: number
  rentalStatus: RentalStatus
  startsOn?: string
  endsOn?: string
  pickupAt?: string | null
  returnAt?: string | null
  addon?: {
    uuid: string
    name: string
  }
}

function utilizationFromCapacityAndOut(
  capacityUnits: number,
  unitsOut: number,
  top: UtilizationTopItem[] = [],
): DashboardUtilization {
  const safeCapacity = Math.max(0, capacityUnits)
  const safeOut = Math.max(0, unitsOut)
  const unitsAvailable = Math.max(0, safeCapacity - safeOut)
  const utilizationPercent = safeCapacity <= 0
    ? 0
    : Math.round((safeOut / safeCapacity) * 1000) / 10
  return {
    capacityUnits: safeCapacity,
    unitsOut: safeOut,
    unitsAvailable,
    utilizationPercent,
    top,
  }
}

function isCommittedUtilizationHold(
  item: {
    quantity: number
    rentalStatus: RentalStatus
    startsOn?: string
    endsOn?: string
    pickupAt?: string | null
    returnAt?: string | null
  },
  now: Date,
  today: string,
) {
  const group = adminRentalGroupOf({
    status: item.rentalStatus,
    starts_on: item.startsOn || today,
    ends_on: item.endsOn,
    pickup_at: item.pickupAt,
    return_at: item.returnAt,
  }, now, today)
  return group === 'active' || group === 'upcoming'
}

/** Units on open bookings that are out now or still upcoming (paid / approved / ready). */
function committedUnitsOut(
  items: Array<{
    quantity: number
    rentalStatus: RentalStatus
    startsOn?: string
    endsOn?: string
    pickupAt?: string | null
    returnAt?: string | null
  }>,
  now: Date,
  today: string,
): number {
  let unitsOut = 0
  for (const item of items) {
    if (isCommittedUtilizationHold(item, now, today)) {
      unitsOut += Math.max(0, Number(item.quantity) || 0)
    }
  }
  return unitsOut
}

function committedUnitsByKey(
  items: Array<{
    quantity: number
    rentalStatus: RentalStatus
    startsOn?: string
    endsOn?: string
    pickupAt?: string | null
    returnAt?: string | null
    key?: string | null
  }>,
  now: Date,
  today: string,
) {
  const totals = new Map<string, number>()
  for (const item of items) {
    if (!item.key || !isCommittedUtilizationHold(item, now, today)) {
      continue
    }
    totals.set(item.key, (totals.get(item.key) ?? 0) + Math.max(0, Number(item.quantity) || 0))
  }
  return totals
}

/** Most-booked add-ons by quantity (excludes draft / cancelled / rejected). */
export function topBookedAddons(
  items: AnalyticsAddonItemRow[],
  limit = 7,
  availableByUuid: Map<string, number> = new Map(),
): UtilizationTopItem[] {
  const totals = new Map<string, UtilizationTopItem>()

  for (const item of items) {
    if (['draft', 'cancelled', 'rejected'].includes(item.rentalStatus)) {
      continue
    }
    const addon = item.addon
    if (!addon?.uuid) {
      continue
    }
    const current = totals.get(addon.uuid) ?? {
      uuid: addon.uuid,
      name: addon.name,
      quantity: 0,
      availableQuantity: availableByUuid.get(addon.uuid) ?? 0,
    }
    current.quantity += Math.max(0, Number(item.quantity) || 0)
    totals.set(addon.uuid, current)
  }

  return [...totals.values()]
    .sort((left, right) => right.quantity - left.quantity || left.name.localeCompare(right.name))
    .slice(0, limit)
}

/** Live kit units booked or out versus sellable capacity (active + upcoming rentals). */
export function kitUtilizationSnapshot(
  products: AnalyticsProductRow[],
  items: AnalyticsRentalItemRow[],
  now: Date = new Date(),
  today: string = calendarDateInZone(now),
  topLimit = 7,
): DashboardUtilization {
  const capacityByUuid = new Map<string, number>()
  let capacityUnits = 0
  for (const product of products) {
    const capacity = productCapacityUnits(product)
    capacityUnits += capacity
    if (product.uuid) {
      capacityByUuid.set(product.uuid, capacity)
    }
  }

  const committedByUuid = committedUnitsByKey(
    items.map(item => ({ ...item, key: item.product.uuid })),
    now,
    today,
  )
  const availableByUuid = new Map<string, number>()
  for (const [uuid, capacity] of capacityByUuid) {
    availableByUuid.set(uuid, Math.max(0, capacity - (committedByUuid.get(uuid) ?? 0)))
  }
  const top = topRentedProducts(items, topLimit).map(product => ({
    uuid: product.uuid,
    name: product.name,
    quantity: product.quantity,
    availableQuantity: availableByUuid.get(product.uuid) ?? 0,
  }))
  return utilizationFromCapacityAndOut(capacityUnits, committedUnitsOut(items, now, today), top)
}

/** Live add-on units booked or out versus catalog stock (active + upcoming rentals). */
export function addonUtilizationSnapshot(
  addons: AnalyticsAddonRow[],
  items: AnalyticsAddonItemRow[],
  now: Date = new Date(),
  today: string = calendarDateInZone(now),
  topLimit = 7,
): DashboardUtilization {
  const capacityByUuid = new Map<string, number>()
  let capacityUnits = 0
  for (const addon of addons) {
    const capacity = Math.max(0, Number(addon.quantity) || 0)
    capacityUnits += capacity
    if (addon.uuid) {
      capacityByUuid.set(addon.uuid, capacity)
    }
  }

  const committedByUuid = committedUnitsByKey(
    items.map(item => ({ ...item, key: item.addon?.uuid })),
    now,
    today,
  )
  const availableByUuid = new Map<string, number>()
  for (const [uuid, capacity] of capacityByUuid) {
    availableByUuid.set(uuid, Math.max(0, capacity - (committedByUuid.get(uuid) ?? 0)))
  }

  return utilizationFromCapacityAndOut(
    capacityUnits,
    committedUnitsOut(items, now, today),
    topBookedAddons(items, topLimit, availableByUuid),
  )
}
