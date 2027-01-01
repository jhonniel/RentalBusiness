import type {
  AdminReport,
  CommissionReportRow,
  ExpenseReportRow,
  FinanceSummary,
  InventoryReportRow,
  LateFeeReportRow,
  ProfitReportRow,
  RentalReportRow,
  ReportBreakdownPoint,
  ReportBucket,
  ReportCommissionerPoint,
  ReportMonthGroup,
  ReportTrendPoint,
  SalesReportRow,
  UtilizationReportRow,
} from '~/types/report'
import type { ExpenseStatus, PaymentStatus, RentalStatus } from './constants'
import { BUSINESS_CURRENCY, BUSINESS_TIMEZONE } from './constants'
import { calendarDateInZone, inclusiveDayCount, overlapDayCount } from './datetime'
import { addCalendarDays } from './expense'
import { rentableCapacity } from './availability'
import { rentalOccupiesInventory } from './rental-status'
import { rentalPeriodDays } from './rental-window'
import { rentalDepositHeld } from './analytics'
import { isRefundPayment, paymentKind } from './payment'
import { salesPaymentEffect } from './commissioner-sales'
import { allocateSaleAcrossDays, paymentSaleDays, saleAmountInRange } from './sale-dates'
import { paymentDepositHeld } from './rental'
import { buildLateFee, LATE_FEE_OUT_STATUSES, LATE_FEE_TYPE_LABELS, type LateFeeRecord, type LateFeeType } from './late-fee'
import { bookingFullyPaid, type BalancePaymentRow } from './rental-balance'
import { toCsv } from './csv'

export const REPORT_RANGE_MAX_DAYS = 366

export interface ReportPaymentRow {
  uuid: string
  amount: number
  currency: string
  status: PaymentStatus
  payment_method: string | null
  paid_at: string | null
  created_at?: string
  metadata?: unknown
  shopSaleEffect?: number
  rental_requests?: ReportPaymentRental | ReportPaymentRental[] | null
}

export interface ReportPaymentRental {
  uuid: string
  code: string
  status?: string
  starts_on?: string | null
  ends_on?: string | null
  total_amount?: number | string | null
  deposit_amount?: number | string | null
  archived_at?: string | null
  payment_transactions?: BalancePaymentRow[] | BalancePaymentRow | null
}

export interface ReportExpenseRow {
  uuid: string
  name: string
  category: ExpenseReportRow['category']
  vendor: string | null
  reference: string | null
  description?: string | null
  amount: number
  status: ExpenseStatus
  incurred_on: string
  rental_id?: number | null
}

export interface ReportRentalRow {
  uuid: string
  code: string
  status: RentalStatus
  starts_on: string
  ends_on: string
  total_amount: number
  profiles?: {
    first_name: string
    last_name: string
  } | {
    first_name: string
    last_name: string
  }[] | null
  payment_transactions?: Array<{
    amount: number
    status: string
    metadata?: unknown
  }> | {
    amount: number
    status: string
    metadata?: unknown
  } | null
  cancelledOn?: string | null
  cancelReason?: string | null
  retainedAmount?: number
}

export interface ReportLateFeeRow {
  uuid: string
  fee_type: LateFeeType
  custom_amount: number | null
  stopped_at: string | null
  paid_amount: number | null
  paid_at: string | null
  voided_at: string | null
  void_reason: string | null
  rental_requests?: ReportLateFeeRental | ReportLateFeeRental[] | null
}

export interface ReportLateFeeRental {
  uuid: string
  code: string
  status: RentalStatus
  return_at: string | null
  billing_unit?: string | null
  rental_items?: Array<{
    quantity: number
    daily_price: number
    billing_unit?: string | null
    products?: {
      late_fee?: number | null
      hourly_late_fee?: number | null
    } | Array<{
      late_fee?: number | null
      hourly_late_fee?: number | null
    }> | null
  }> | null
}

export interface ReportCancelRow {
  created_at: string
  note: string | null
  to_status: string
  rental_requests?: {
    uuid: string
    code: string
    status: RentalStatus
    starts_on: string
    ends_on: string
    total_amount: number
    payment_transactions?: Array<{
      amount: number
      status: string
      metadata?: unknown
    }> | {
      amount: number
      status: string
      metadata?: unknown
    } | null
    profiles?: ReportRentalRow['profiles']
  } | {
    uuid: string
    code: string
    status: RentalStatus
    starts_on: string
    ends_on: string
    total_amount: number
    payment_transactions?: Array<{
      amount: number
      status: string
      metadata?: unknown
    }> | {
      amount: number
      status: string
      metadata?: unknown
    } | null
    profiles?: ReportRentalRow['profiles']
  }[] | null
}

export interface ReportProductRow {
  uuid: string
  name: string
  sku: string
  status: string
  quantity: number
  damaged_quantity: number
  maintenance_quantity: number
  lost_quantity: number
  replacement_value: number | null
}

export interface ReportUtilizationItemRow {
  quantity: number
  rental_requests?: {
    status: RentalStatus
    starts_on: string
    ends_on: string
  } | {
    status: RentalStatus
    starts_on: string
    ends_on: string
  }[] | null
  products?: ReportProductRow | ReportProductRow[] | null
}

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

export function calendarRange(startsOn: string, endsOn: string): string[] {
  const days = inclusiveDayCount(startsOn, endsOn)
  return Array.from({ length: days }, (_, index) => addCalendarDays(startsOn, index))
}

export function inCalendarRange(value: string, startsOn: string, endsOn: string): boolean {
  return value >= startsOn && value <= endsOn
}

function rentalPayments(rental: ReportPaymentRental | null, payment: ReportPaymentRow): BalancePaymentRow[] {
  const nested = rental?.payment_transactions
  if (Array.isArray(nested) && nested.length) {
    return nested
  }
  if (nested && !Array.isArray(nested)) {
    return [nested]
  }
  return [{
    amount: payment.amount,
    status: payment.status,
    paid_at: payment.paid_at,
    created_at: payment.created_at ?? payment.paid_at ?? '',
    metadata: payment.metadata,
  }]
}

function reportPaymentDays(payment: ReportPaymentRow, rental: ReportPaymentRental | null) {
  return paymentSaleDays({
    startsOn: rental?.starts_on,
    endsOn: rental?.ends_on,
    status: rental?.status,
    kind: isRefundPayment(payment) ? 'refund' : paymentKind(payment.metadata),
    paidAt: payment.paid_at,
  })
}

function salesRowFromPayment(
  payment: ReportPaymentRow,
  rental: ReportPaymentRental | null,
  paidOn: string,
  amount: number,
  paidAmount: number,
  depositHeld: number,
  refund: boolean,
): SalesReportRow {
  return {
    uuid: payment.uuid,
    paidOn,
    amount,
    paidAmount,
    depositHeld,
    ...(refund ? { refund: true } : {}),
    currency: payment.currency,
    method: payment.payment_method,
    rentalUuid: rental?.uuid ?? null,
    rentalCode: rental?.code ?? null,
    kind: refund ? 'refund' : paymentKind(payment.metadata),
  }
}

function bookingDepositHeld(
  payment: ReportPaymentRow,
  rental: ReportPaymentRental | null,
  refund: boolean,
  countedRentals: Set<string>,
) {
  let depositHeld = refund ? 0 : paymentDepositHeld(payment.metadata)
  if (
    !refund
    && rental?.uuid
    && rental.status
    && paymentKind(payment.metadata) === 'booking'
    && !countedRentals.has(rental.uuid)
  ) {
    const payments = rentalPayments(rental, payment)
    const depositAmount = Number(rental.deposit_amount ?? 0) || 0
    const fullyPaid = bookingFullyPaid({
      status: rental.status,
      totalAmount: Number(rental.total_amount ?? 0) || 0,
      depositAmount,
      payments,
    })
    depositHeld = fullyPaid
      ? rentalDepositHeld({
          status: rental.status,
          totalAmount: Number(rental.total_amount ?? 0) || 0,
          depositAmount,
          payments,
          archivedAt: rental.archived_at ?? null,
        })
      : 0
    countedRentals.add(rental.uuid)
  }
  return depositHeld
}

export function toSalesRows(payments: ReportPaymentRow[], startsOn: string, endsOn: string): SalesReportRow[] {
  const countedRentals = new Set<string>()
  return payments.flatMap((payment) => {
    const refund = isRefundPayment(payment)
    if ((payment.status !== 'paid' && !refund) || !payment.paid_at) {
      return []
    }

    const rental = first(payment.rental_requests)
    const days = reportPaymentDays(payment, rental)
    const daysInRange = days.filter(day => inCalendarRange(day, startsOn, endsOn))
    if (!daysInRange.length) {
      return []
    }

    const saleAmount = salesPaymentEffect(payment)
    const collected = refund ? -Number(payment.amount) : Number(payment.amount)
    return [salesRowFromPayment(
      payment,
      rental,
      daysInRange[0]!,
      saleAmountInRange(saleAmount, days, startsOn, endsOn),
      saleAmountInRange(collected, days, startsOn, endsOn),
      bookingDepositHeld(payment, rental, refund, countedRentals),
      refund,
    )]
  })
}

/** One sales amount per billed rental day, for charts and profit by day. */
export function toDailySalesRows(payments: ReportPaymentRow[], startsOn: string, endsOn: string): SalesReportRow[] {
  return payments.flatMap((payment) => {
    const refund = isRefundPayment(payment)
    if ((payment.status !== 'paid' && !refund) || !payment.paid_at) {
      return []
    }

    const rental = first(payment.rental_requests)
    const days = reportPaymentDays(payment, rental)
    const saleParts = allocateSaleAcrossDays(salesPaymentEffect(payment), days)
    const collected = refund ? -Number(payment.amount) : Number(payment.amount)
    const paidParts = new Map(allocateSaleAcrossDays(collected, days).map(part => [part.date, part.amount]))

    return saleParts
      .filter(part => inCalendarRange(part.date, startsOn, endsOn))
      .map(part => salesRowFromPayment(
        payment,
        rental,
        part.date,
        part.amount,
        paidParts.get(part.date) ?? 0,
        0,
        refund,
      ))
  })
}

export function toExpenseRows(expenses: ReportExpenseRow[], startsOn: string, endsOn: string): ExpenseReportRow[] {
  return expenses
    .filter(expense => inCalendarRange(expense.incurred_on, startsOn, endsOn))
    .map(expense => ({
      uuid: expense.uuid,
      incurredOn: expense.incurred_on,
      name: expense.name,
      category: expense.category,
      vendor: expense.vendor,
      reference: expense.reference,
      description: expense.description ?? null,
      amount: Number(expense.amount),
      status: expense.status,
    }))
}

export function expenseTotal(rows: ExpenseReportRow[]): number {
  return rows
    .filter(row => row.status !== 'void')
    .reduce((sum, row) => sum + row.amount, 0)
}

export function toProfitRows(sales: SalesReportRow[], expenses: ExpenseReportRow[], startsOn: string, endsOn: string): ProfitReportRow[] {
  return calendarRange(startsOn, endsOn).map((date) => {
    const daySales = sales.filter(row => row.paidOn === date).reduce((sum, row) => sum + row.amount, 0)
    const dayExpenses = expenseTotal(expenses.filter(row => row.incurredOn === date))
    return {
      date,
      sales: daySales,
      expenses: dayExpenses,
      profit: daySales - dayExpenses,
    }
  })
}

export function toRentalRows(rentals: ReportRentalRow[], startsOn: string, endsOn: string): RentalReportRow[] {
  return rentals
    .filter(rental => overlapDayCount(rental.starts_on, rental.ends_on, startsOn, endsOn) > 0
      || Boolean(rental.cancelledOn && inCalendarRange(rental.cancelledOn, startsOn, endsOn)))
    .map((rental) => {
      const customer = first(rental.profiles)
      return {
        uuid: rental.uuid,
        code: rental.code,
        status: rental.status,
        startsOn: rental.starts_on,
        endsOn: rental.ends_on,
        totalAmount: Number(rental.total_amount),
        customerName: customer ? `${customer.first_name} ${customer.last_name}`.trim() : null,
        cancelledOn: rental.cancelledOn ?? null,
        cancelReason: rental.cancelReason ?? null,
        retainedAmount: Math.max(0, Number(rental.retainedAmount ?? 0) || 0),
      }
    })
    .sort((left, right) => (right.cancelledOn || right.startsOn).localeCompare(left.cancelledOn || left.startsOn))
}

export function rentalReportSummary(rows: RentalReportRow[]) {
  const canceled = rows.filter(row => row.status === 'cancelled')
  return {
    count: rows.length,
    totalAmount: roundMoney(rows.reduce((sum, row) => sum + row.totalAmount, 0)),
    canceledCount: canceled.length,
    canceledValue: roundMoney(canceled.reduce((sum, row) => sum + row.totalAmount, 0)),
    rejectedCount: rows.filter(row => row.status === 'rejected').length,
  }
}

function cancelRental(row: ReportCancelRow) {
  return first(row.rental_requests)
}

function paymentsOf(rental: NonNullable<ReturnType<typeof cancelRental>>) {
  const payments = rental.payment_transactions
  if (!payments) {
    return []
  }
  return Array.isArray(payments) ? payments : [payments]
}

export function withRentalCancels(rentals: ReportRentalRow[], cancels: ReportCancelRow[], startsOn: string, endsOn: string): ReportRentalRow[] {
  const latest = new Map<string, ReportCancelRow>()
  for (const cancel of cancels) {
    const rental = cancelRental(cancel)
    if (!rental || (cancel.to_status !== 'cancelled' && cancel.to_status !== 'rejected')) {
      continue
    }
    const current = latest.get(rental.uuid)
    if (!current || cancel.created_at > current.created_at) {
      latest.set(rental.uuid, cancel)
    }
  }

  const byUuid = new Map(rentals.map(rental => [rental.uuid, { ...rental }]))
  for (const [uuid, cancel] of latest) {
    const cancelledOn = calendarDateInZone(cancel.created_at)
    const nested = cancelRental(cancel)
    if (!nested) {
      continue
    }
    const existing = byUuid.get(uuid)
    const rental = existing ?? {
      uuid: nested.uuid,
      code: nested.code,
      status: nested.status,
      starts_on: nested.starts_on,
      ends_on: nested.ends_on,
      total_amount: nested.total_amount,
      profiles: nested.profiles,
    }
    if (existing || inCalendarRange(cancelledOn, startsOn, endsOn) || overlapDayCount(rental.starts_on, rental.ends_on, startsOn, endsOn) > 0) {
      byUuid.set(uuid, {
        ...rental,
        cancelledOn,
        cancelReason: cancelReasonFromNote(cancel.note),
        retainedAmount: retainedAmountFromPayments(paymentsOf(nested)),
      })
    }
  }

  return [...byUuid.values()].map((rental) => {
    if (rental.status !== 'cancelled' && rental.status !== 'rejected') {
      return rental
    }
    const payments = Array.isArray(rental.payment_transactions)
      ? rental.payment_transactions
      : rental.payment_transactions
        ? [rental.payment_transactions]
        : []
    return {
      ...rental,
      cancelledOn: rental.cancelledOn ?? (inCalendarRange(rental.starts_on, startsOn, endsOn) ? rental.starts_on : null),
      retainedAmount: rental.retainedAmount ?? retainedAmountFromPayments(payments),
    }
  })
}

export function cancelReasonFromNote(note: string | null | undefined) {
  const match = String(note || '').match(/Reason:\s*(.+)$/i)
  return match?.[1]?.trim() || null
}

export function retainedAmountFromPayments(payments: Array<{ amount: number, status: string, metadata?: unknown }> | null | undefined) {
  const rows = payments ?? []
  return rows.reduce((sum, payment) => {
    if (payment.status !== 'paid' || !payment.metadata || typeof payment.metadata !== 'object' || Array.isArray(payment.metadata)) {
      return sum
    }
    const record = payment.metadata as { retainedAmount?: unknown, nonRefundable?: unknown }
    if (record.nonRefundable !== true) {
      return sum
    }
    return sum + Math.max(0, Number(record.retainedAmount ?? payment.amount) || 0)
  }, 0)
}

function lateFeeRental(row: ReportLateFeeRow) {
  const rental = first(row.rental_requests)
  if (!rental?.return_at) {
    return null
  }
  return {
    rental,
    fee: buildLateFee({
      status: rental.status,
      returnAt: rental.return_at,
      billingUnit: rental.billing_unit === 'hour' ? 'hour' : 'day',
      items: (rental.rental_items ?? []).map((item, index) => ({
        uuid: `item-${index}`,
        quantity: item.quantity,
        dailyPrice: Number(item.daily_price) || 0,
        lineTotal: 0,
        billingUnit: item.billing_unit === 'hour' ? 'hour' as const : 'day' as const,
        product: {
          uuid: `product-${index}`,
          slug: 'item',
          name: 'Equipment',
          sku: 'ITEM',
          depositAmount: 0,
          lateFee: Number(first(item.products)?.late_fee ?? 0) || 0,
          hourlyLateFee: Number(first(item.products)?.hourly_late_fee ?? 0) || 0,
          replacementValue: null,
        },
      })),
    }, {
      uuid: row.uuid,
      rental_id: 0,
      fee_type: row.fee_type,
      custom_amount: row.custom_amount,
      stopped_at: row.stopped_at ?? row.voided_at,
      paid_amount: row.paid_amount,
      paid_at: row.paid_at,
      voided_at: row.voided_at,
      void_reason: row.void_reason,
    } satisfies LateFeeRecord, true, row.voided_at ? new Date(row.voided_at) : new Date()),
  }
}

export function toLateFeeRows(rows: ReportLateFeeRow[], startsOn: string, endsOn: string): LateFeeReportRow[] {
  return rows.flatMap((row) => {
    const mapped = lateFeeRental(row)
    if (!mapped) {
      return []
    }
    const status = mapped.fee.status
    if (status !== 'paid' && status !== 'void' && status !== 'due' && status !== 'accruing') {
      return []
    }
    const today = calendarDateInZone()
    const recordedOn = calendarDateInZone(row.paid_at || row.voided_at || mapped.rental.return_at || '')
    const openInRange = (status === 'due' || status === 'accruing')
      && inCalendarRange(today, startsOn, endsOn)
      && Boolean(recordedOn && recordedOn <= today)
    if (!recordedOn || (!inCalendarRange(recordedOn, startsOn, endsOn) && !openInRange)) {
      return []
    }
    return [{
      uuid: row.uuid,
      rentalUuid: mapped.rental.uuid,
      rentalCode: mapped.rental.code,
      status,
      type: LATE_FEE_TYPE_LABELS[mapped.fee.type],
      amount: mapped.fee.amount,
      recordedOn,
      paidOn: row.paid_at ? calendarDateInZone(row.paid_at) : null,
      voidedOn: row.voided_at ? calendarDateInZone(row.voided_at) : null,
      voidReason: row.void_reason,
    }]
  }).sort((left, right) => right.recordedOn.localeCompare(left.recordedOn))
}

export function lateFeeReportSummary(rows: LateFeeReportRow[]) {
  const paid = rows.filter(row => row.status === 'paid')
  const voided = rows.filter(row => row.status === 'void')
  const due = rows.filter(row => row.status === 'due' || row.status === 'accruing')
  const sum = (list: LateFeeReportRow[]) => roundMoney(list.reduce((total, row) => total + row.amount, 0))
  return {
    count: rows.length,
    paid: sum(paid),
    voided: sum(voided),
    due: sum(due),
    paidCount: paid.length,
    voidedCount: voided.length,
    dueCount: due.length,
  }
}

export function salesAdjustmentTotals(rows: SalesReportRow[]) {
  return {
    refunds: roundMoney(rows.filter(row => row.refund).reduce((sum, row) => sum + Math.abs(row.amount), 0)),
    lateFees: roundMoney(rows.filter(row => row.kind === 'late_fee').reduce((sum, row) => sum + row.amount, 0)),
  }
}

const PAYMENT_KIND_LABELS: Record<SalesReportRow['kind'], string> = {
  booking: 'Booking',
  extension: 'Extension',
  late_fee: 'Late fee',
  balance: 'Balance',
  refund: 'Refund',
  deposit: 'Deposit',
}

export function paymentKindLabel(kind: SalesReportRow['kind']) {
  return PAYMENT_KIND_LABELS[kind]
}

export function unsavedLateFeeRows(rentals: ReportLateFeeRental[], storedRentalUuids: Set<string>): ReportLateFeeRow[] {
  return rentals.flatMap((rental) => {
    if (storedRentalUuids.has(rental.uuid) || !LATE_FEE_OUT_STATUSES.includes(rental.status) || !rental.return_at) {
      return []
    }
    return [{
      uuid: rental.uuid,
      fee_type: (rental.billing_unit === 'hour' ? 'hourly' : 'schedule') as LateFeeType,
      custom_amount: null,
      stopped_at: null,
      paid_amount: null,
      paid_at: null,
      voided_at: null,
      void_reason: null,
      rental_requests: rental,
    }]
  })
}

export function cancelReportStats(
  bookings: ReportBookingRow[],
  cancels: ReportCancelRow[],
  startsOn: string,
  endsOn: string,
) {
  const canceled = new Map<string, number>()
  const rejected = new Set<string>()
  for (const booking of bookings) {
    const key = booking.uuid || `${booking.starts_on}:${booking.ends_on}:${booking.total_amount}:${booking.status}`
    if (booking.status === 'cancelled' && inCalendarRange(booking.starts_on, startsOn, endsOn)) {
      canceled.set(key, Number(booking.total_amount) || 0)
    }
    if (booking.status === 'rejected' && inCalendarRange(booking.starts_on, startsOn, endsOn)) {
      rejected.add(key)
    }
  }
  for (const cancel of cancels) {
    const rental = cancelRental(cancel)
    const cancelledOn = calendarDateInZone(cancel.created_at)
    if (!rental || !inCalendarRange(cancelledOn, startsOn, endsOn)) {
      continue
    }
    if (cancel.to_status === 'cancelled') {
      canceled.set(rental.uuid, Number(rental.total_amount) || 0)
    }
    if (cancel.to_status === 'rejected') {
      rejected.add(rental.uuid)
    }
  }
  return {
    canceledBookings: canceled.size,
    canceledValue: roundMoney([...canceled.values()].reduce((sum, amount) => sum + amount, 0)),
    rejectedBookings: rejected.size,
  }
}

export function toInventoryRows(products: ReportProductRow[]): InventoryReportRow[] {
  return products
    .filter(product => product.status !== 'archived')
    .map((product) => {
      const rentable = rentableCapacity({
        quantity: product.quantity,
        damagedQuantity: product.damaged_quantity,
        maintenanceQuantity: product.maintenance_quantity,
        lostQuantity: product.lost_quantity,
      })
      const replacementValue = Number(product.replacement_value ?? 0)
      return {
        uuid: product.uuid,
        name: product.name,
        sku: product.sku,
        status: product.status,
        quantity: product.quantity,
        rentable,
        replacementValue,
        inventoryValue: product.quantity * replacementValue,
      }
    })
}

export function toUtilizationRows(
  products: ReportProductRow[],
  items: ReportUtilizationItemRow[],
  startsOn: string,
  endsOn: string,
): UtilizationReportRow[] {
  const rangeDays = inclusiveDayCount(startsOn, endsOn)
  const booked = new Map<string, number>()

  for (const item of items) {
    const product = first(item.products)
    const rental = first(item.rental_requests)
    if (!product || !rental || product.status === 'archived' || !rentalOccupiesInventory(rental.status)) {
      continue
    }

    const days = overlapDayCount(rental.starts_on, rental.ends_on, startsOn, endsOn)
    booked.set(product.uuid, (booked.get(product.uuid) ?? 0) + item.quantity * days)
  }

  return toInventoryRows(products).map((product) => {
    const bookedUnitDays = booked.get(product.uuid) ?? 0
    const capacityUnitDays = product.rentable * rangeDays
    return {
      uuid: product.uuid,
      name: product.name,
      sku: product.sku,
      bookedUnitDays,
      capacityUnitDays,
      utilization: capacityUnitDays === 0 ? 0 : Number((bookedUnitDays / capacityUnitDays).toFixed(4)),
    }
  })
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function shortDate(date: string) {
  return `${MONTH_NAMES[Number(date.slice(5, 7)) - 1]} ${Number(date.slice(8, 10))}`
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

export const REPORT_PERIODS = ['this_month', 'last_month', 'last_3_months', 'this_year'] as const
export type ReportPeriod = (typeof REPORT_PERIODS)[number]

export const REPORT_PERIOD_LABELS: Record<ReportPeriod, string> = {
  this_month: 'This month',
  last_month: 'Last month',
  last_3_months: 'Last 3 months',
  this_year: 'This year',
}

export function reportPeriodRange(period: ReportPeriod, today: string = calendarDateInZone()) {
  const [year, month] = today.split('-').map(Number) as [number, number]
  const monthStartOf = (y: number, m: number) => new Date(Date.UTC(y, m - 1, 1)).toISOString().slice(0, 10)
  const monthEndOf = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)

  if (period === 'last_month') {
    return { startsOn: monthStartOf(year, month - 1), endsOn: monthEndOf(year, month - 1) }
  }
  if (period === 'last_3_months') {
    return { startsOn: monthStartOf(year, month - 2), endsOn: monthEndOf(year, month) }
  }
  if (period === 'this_year') {
    return { startsOn: `${year}-01-01`, endsOn: `${year}-12-31` }
  }
  return { startsOn: monthStartOf(year, month), endsOn: monthEndOf(year, month) }
}

export function reportBucketFor(startsOn: string, endsOn: string): ReportBucket {
  const days = inclusiveDayCount(startsOn, endsOn)
  if (days <= 31) {
    return 'day'
  }
  return days <= 98 ? 'week' : 'month'
}

export function reportBuckets(startsOn: string, endsOn: string, bucket: ReportBucket = reportBucketFor(startsOn, endsOn)) {
  if (bucket === 'day') {
    return calendarRange(startsOn, endsOn).map(date => ({ label: shortDate(date), startsOn: date, endsOn: date }))
  }

  const buckets: Array<{ label: string, startsOn: string, endsOn: string }> = []
  let start = startsOn
  while (start && start <= endsOn) {
    let end: string
    let label: string
    if (bucket === 'week') {
      end = addCalendarDays(start, 6)
      end = end > endsOn ? endsOn : end
      label = start === end ? shortDate(start) : `${shortDate(start)}–${shortDate(end)}`
    }
    else {
      const [year, month] = start.split('-').map(Number)
      const monthEnd = new Date(Date.UTC(year!, month!, 0)).toISOString().slice(0, 10)
      end = monthEnd > endsOn ? endsOn : monthEnd
      label = `${MONTH_NAMES[month! - 1]} ${year}`
    }
    buckets.push({ label, startsOn: start, endsOn: end })
    start = addCalendarDays(end, 1)
  }
  return buckets
}

function activeExpenses(rows: ExpenseReportRow[]) {
  return rows.filter(row => row.status !== 'void')
}

export function financeSummary(sales: SalesReportRow[], expenses: ExpenseReportRow[]): FinanceSummary {
  const salesTotal = roundMoney(sales.reduce((sum, row) => sum + row.amount, 0))
  const active = activeExpenses(expenses)
  const commissions = roundMoney(active.filter(row => row.category === 'commission').reduce((sum, row) => sum + row.amount, 0))
  const otherExpenses = roundMoney(active.filter(row => row.category !== 'commission').reduce((sum, row) => sum + row.amount, 0))
  const total = roundMoney(commissions + otherExpenses)
  const profit = roundMoney(salesTotal - total)
  const actualSales = roundMoney(salesTotal - commissions)
  return {
    sales: salesTotal,
    actualSales,
    otherExpenses,
    commissions,
    expenses: total,
    profit,
    margin: actualSales > 0 ? Number((profit / actualSales).toFixed(4)) : 0,
  }
}

function monthEndOf(date: string) {
  const [year, month] = date.split('-').map(Number) as [number, number]
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10)
}

/** The period just before a report range: whole months when the range is whole months, otherwise the same number of days. */
export function previousReportRange(startsOn: string, endsOn: string) {
  const previousEnd = addCalendarDays(startsOn, -1)
  if (startsOn.endsWith('-01') && endsOn === monthEndOf(endsOn)) {
    const [startYear, startMonth] = startsOn.split('-').map(Number) as [number, number]
    const [endYear, endMonth] = endsOn.split('-').map(Number) as [number, number]
    const months = (endYear - startYear) * 12 + (endMonth - startMonth) + 1
    const previousStart = new Date(Date.UTC(startYear, startMonth - 1 - months, 1)).toISOString().slice(0, 10)
    return {
      startsOn: previousStart,
      endsOn: previousEnd,
      label: months === 1 ? 'last month' : `previous ${months} months`,
    }
  }
  const days = inclusiveDayCount(startsOn, endsOn)
  return {
    startsOn: addCalendarDays(startsOn, -days),
    endsOn: previousEnd,
    label: days === 1 ? 'previous day' : `previous ${days} days`,
  }
}

export function toActualTrend(points: ReportTrendPoint[]): ReportTrendPoint[] {
  return points.map(point => ({ ...point, sales: roundMoney(point.sales - point.commissions), commissions: 0 }))
}

export function toActualMonths(groups: ReportMonthGroup[]): ReportMonthGroup[] {
  return groups.map(group => ({
    ...group,
    days: toActualTrend(group.days),
    totals: {
      ...group.totals,
      sales: roundMoney(group.totals.sales - group.totals.commissions),
      commissions: 0,
      margin: group.totals.sales - group.totals.commissions > 0
        ? Number((group.totals.profit / (group.totals.sales - group.totals.commissions)).toFixed(4))
        : 0,
    },
  }))
}

export function toTrendPoints(
  sales: SalesReportRow[],
  expenses: ExpenseReportRow[],
  startsOn: string,
  endsOn: string,
  bucket: ReportBucket = reportBucketFor(startsOn, endsOn),
): ReportTrendPoint[] {
  return reportBuckets(startsOn, endsOn, bucket).map((range) => {
    const totals = financeSummary(
      sales.filter(row => inCalendarRange(row.paidOn, range.startsOn, range.endsOn)),
      expenses.filter(row => inCalendarRange(row.incurredOn, range.startsOn, range.endsOn)),
    )
    return {
      ...range,
      sales: totals.sales,
      expenses: totals.otherExpenses,
      commissions: totals.commissions,
      profit: totals.profit,
    }
  })
}

const FULL_MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function toMonthGroups(
  sales: SalesReportRow[],
  expenses: ExpenseReportRow[],
  startsOn: string,
  endsOn: string,
): ReportMonthGroup[] {
  const groups: ReportMonthGroup[] = []
  for (const day of toTrendPoints(sales, expenses, startsOn, endsOn, 'day')) {
    const month = day.startsOn.slice(0, 7)
    let group = groups[groups.length - 1]
    if (!group || group.month !== month) {
      group = {
        month,
        label: `${FULL_MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`,
        startsOn: day.startsOn,
        endsOn: day.endsOn,
        days: [],
        totals: { sales: 0, expenses: 0, commissions: 0, profit: 0, margin: 0 },
      }
      groups.push(group)
    }
    group.days.push(day)
    group.endsOn = day.endsOn
    group.totals.sales = roundMoney(group.totals.sales + day.sales)
    group.totals.expenses = roundMoney(group.totals.expenses + day.expenses)
    group.totals.commissions = roundMoney(group.totals.commissions + day.commissions)
    group.totals.profit = roundMoney(group.totals.profit + day.profit)
  }

  for (const group of groups) {
    group.totals.margin = group.totals.sales > 0 ? Number((group.totals.profit / group.totals.sales).toFixed(4)) : 0
  }
  return groups
}

export function groupMonthsByYear(months: ReportMonthGroup[]) {
  const years: Array<{ year: string, months: ReportMonthGroup[], totals: ReportMonthGroup['totals'] }> = []
  for (const month of months) {
    const year = month.month.slice(0, 4)
    let group = years[years.length - 1]
    if (!group || group.year !== year) {
      group = { year, months: [], totals: { sales: 0, expenses: 0, commissions: 0, profit: 0, margin: 0 } }
      years.push(group)
    }
    group.months.push(month)
    group.totals.sales = roundMoney(group.totals.sales + month.totals.sales)
    group.totals.expenses = roundMoney(group.totals.expenses + month.totals.expenses)
    group.totals.commissions = roundMoney(group.totals.commissions + month.totals.commissions)
    group.totals.profit = roundMoney(group.totals.profit + month.totals.profit)
  }

  for (const group of years) {
    group.totals.margin = group.totals.sales > 0 ? Number((group.totals.profit / group.totals.sales).toFixed(4)) : 0
  }
  return years
}

function breakdown(entries: Array<{ label: string, value: number }>): ReportBreakdownPoint[] {
  const groups = new Map<string, ReportBreakdownPoint>()
  for (const entry of entries) {
    const group = groups.get(entry.label) ?? { label: entry.label, value: 0, count: 0 }
    group.value = roundMoney(group.value + entry.value)
    group.count += 1
    groups.set(entry.label, group)
  }
  return [...groups.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
}

export function expensesByCategory(expenses: ExpenseReportRow[]) {
  return breakdown(activeExpenses(expenses).map(row => ({ label: row.category, value: row.amount })))
}

export function expensesByVendor(expenses: ExpenseReportRow[], limit = 6) {
  return breakdown(activeExpenses(expenses).map(row => ({ label: row.vendor?.trim() || 'No vendor', value: row.amount }))).slice(0, limit)
}

export function commissionStatusTotals(expenses: ExpenseReportRow[]) {
  const commissions = activeExpenses(expenses).filter(row => row.category === 'commission')
  return {
    commissionsUnclaimed: roundMoney(commissions.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.amount, 0)),
    commissionsCollected: roundMoney(commissions.filter(row => row.status === 'paid').reduce((sum, row) => sum + row.amount, 0)),
  }
}

export function expenseStatusTotals(expenses: ExpenseReportRow[]) {
  const active = activeExpenses(expenses)
  return {
    paid: roundMoney(active.filter(row => row.status === 'paid').reduce((sum, row) => sum + row.amount, 0)),
    pending: roundMoney(active.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.amount, 0)),
    voidCount: expenses.length - active.length,
  }
}

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  maya: 'Maya',
  bank: 'Bank transfer',
}

export function paymentMethodLabel(method: string | null) {
  if (!method) {
    return 'Not recorded'
  }
  return PAYMENT_METHOD_LABELS[method.toLowerCase()] ?? method.replaceAll('_', ' ')
}

export function salesByMethod(sales: SalesReportRow[]) {
  return breakdown(sales.map(row => ({ label: paymentMethodLabel(row.method), value: row.amount })))
}

export function toCommissionRows(expenses: ExpenseReportRow[]): CommissionReportRow[] {
  return activeExpenses(expenses)
    .filter(row => row.category === 'commission')
    .map(row => ({
      uuid: row.uuid,
      incurredOn: row.incurredOn,
      commissioner: row.vendor || 'Commissioner',
      rentalCode: row.reference,
      description: row.description ?? null,
      amount: row.amount,
      status: row.status === 'paid' ? 'collected' as const : 'unclaimed' as const,
    }))
}

export function overviewCommissionRows(
  expenses: ReportExpenseRow[],
  bookings: Array<Pick<ReportBookingRow, 'id' | 'starts_on'>>,
  startsOn: string,
  endsOn: string,
): CommissionReportRow[] {
  const startsById = new Map(
    bookings
      .filter(row => row.id != null && inCalendarRange(row.starts_on, startsOn, endsOn))
      .map(row => [row.id as number, row.starts_on]),
  )

  return toCommissionRows(expenses.flatMap((expense) => {
    if (expense.category !== 'commission' || expense.rental_id == null) {
      return []
    }
    const bookingStart = startsById.get(expense.rental_id)
    if (!bookingStart) {
      return []
    }
    return [{
      uuid: expense.uuid,
      incurredOn: bookingStart,
      name: expense.name,
      category: expense.category,
      vendor: expense.vendor,
      reference: expense.reference,
      description: expense.description ?? null,
      amount: Number(expense.amount),
      status: expense.status,
    }]
  }))
}

export function unclaimedCommissionTrend(rows: CommissionReportRow[], startsOn: string, endsOn: string, bucket: ReportBucket = reportBucketFor(startsOn, endsOn)) {
  return reportBuckets(startsOn, endsOn, bucket).map(range => roundMoney(
    rows
      .filter(row => row.status === 'unclaimed' && inCalendarRange(row.incurredOn, range.startsOn, range.endsOn))
      .reduce((sum, row) => sum + row.amount, 0),
  ))
}

export function bookingCountTrend(rows: ReportBookingRow[], startsOn: string, endsOn: string, bucket: ReportBucket = reportBucketFor(startsOn, endsOn)) {
  const booked = rows.filter(row => REPORT_BOOKED_STATUSES.includes(row.status) && inCalendarRange(row.starts_on, startsOn, endsOn))
  return reportBuckets(startsOn, endsOn, bucket).map(range => (
    booked.filter(row => inCalendarRange(row.starts_on, range.startsOn, range.endsOn)).length
  ))
}

export function commissionsByCommissioner(rows: CommissionReportRow[]): ReportCommissionerPoint[] {
  const groups = new Map<string, ReportCommissionerPoint>()
  for (const row of rows) {
    const group = groups.get(row.commissioner) ?? { name: row.commissioner, unclaimed: 0, collected: 0, count: 0 }
    group[row.status === 'collected' ? 'collected' : 'unclaimed'] = roundMoney(group[row.status === 'collected' ? 'collected' : 'unclaimed'] + row.amount)
    group.count += 1
    groups.set(row.commissioner, group)
  }
  return [...groups.values()].sort((a, b) => (b.unclaimed + b.collected) - (a.unclaimed + a.collected))
}

export interface ReportBookingRow {
  id?: number
  uuid?: string
  status: RentalStatus
  starts_on: string
  ends_on: string
  billing_unit?: string | null
  total_amount: number
  discount_amount?: number | null
  wallet_amount?: number | null
  rental_items?: Array<{
    quantity: number
    line_total: number
    products?: { name: string } | { name: string }[] | null
  }> | null
}

export const REPORT_BOOKED_STATUSES: readonly RentalStatus[] = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue', 'returned', 'completed']

export function bookingStats(rows: ReportBookingRow[], startsOn: string, endsOn: string) {
  const inRange = rows.filter(row => row.status !== 'draft' && inCalendarRange(row.starts_on, startsOn, endsOn))
  const booked = inRange.filter(row => REPORT_BOOKED_STATUSES.includes(row.status))
  const bookedValue = roundMoney(booked.reduce((sum, row) => sum + Number(row.total_amount), 0))
  // Same day count the booking was billed on. An hourly booking is rented within one day.
  const bookedDays = booked.reduce((sum, row) => sum + rentalPeriodDays(row.starts_on, row.billing_unit === 'hour' ? row.starts_on : row.ends_on), 0)

  return {
    bookings: booked.length,
    bookedDays,
    bookedValue,
    averageBooking: booked.length ? roundMoney(bookedValue / booked.length) : 0,
    topEquipment: breakdown(booked.flatMap(row => (row.rental_items ?? []).map(item => ({
      label: first(item.products)?.name || 'Equipment',
      value: Number(item.line_total),
    })))).slice(0, 8),
    rentalsByStatus: breakdown(inRange.map(row => ({ label: row.status, value: 1 }))),
    discounts: roundMoney(booked.reduce((sum, row) => sum + Math.max(0, Number(row.discount_amount ?? 0) || 0) + Math.max(0, Number(row.wallet_amount ?? 0) || 0), 0)),
    canceledBookings: inRange.filter(row => row.status === 'cancelled').length,
    canceledValue: roundMoney(inRange.filter(row => row.status === 'cancelled').reduce((sum, row) => sum + Number(row.total_amount), 0)),
    rejectedBookings: inRange.filter(row => row.status === 'rejected').length,
  }
}

export function reportFilename(type: AdminReport['type'], startsOn: string, endsOn: string): string {
  return `lumen-${type}-${startsOn}-${endsOn}.csv`
}

export function toReportCsv(report: AdminReport): string {
  switch (report.type) {
    case 'overview':
      return toCsv(
        ['period', 'startsOn', 'endsOn', 'actualSales', 'expenses', 'profit'],
        report.rows.map(row => [row.label, row.startsOn, row.endsOn, row.sales, row.expenses, row.profit]),
      )
    case 'commissions':
      return toCsv(
        ['incurredOn', 'commissioner', 'rentalCode', 'description', 'amount', 'status', 'uuid'],
        report.rows.map(row => [row.incurredOn, row.commissioner, row.rentalCode, row.description, row.amount, row.status, row.uuid]),
      )
    case 'sales':
      return toCsv(
        ['paidOn', 'kind', 'amount', 'currency', 'method', 'rentalCode', 'uuid'],
        report.rows.map(row => [row.paidOn, row.kind, row.amount, row.currency, row.method, row.rentalCode, row.uuid]),
      )
    case 'expenses':
      return toCsv(
        ['incurredOn', 'name', 'category', 'vendor', 'reference', 'amount', 'status', 'uuid'],
        report.rows.map(row => [row.incurredOn, row.name, row.category, row.vendor, row.reference, row.amount, row.status, row.uuid]),
      )
    case 'profit':
      return toCsv(
        ['date', 'sales', 'expenses', 'profit'],
        report.rows.map(row => [row.date, row.sales, row.expenses, row.profit]),
      )
    case 'rentals':
      return toCsv(
        ['code', 'status', 'startsOn', 'endsOn', 'cancelledOn', 'cancelReason', 'retainedAmount', 'totalAmount', 'customerName', 'uuid'],
        report.rows.map(row => [row.code, row.status, row.startsOn, row.endsOn, row.cancelledOn, row.cancelReason, row.retainedAmount, row.totalAmount, row.customerName, row.uuid]),
      )
    case 'late-fees':
      return toCsv(
        ['recordedOn', 'rentalCode', 'status', 'type', 'amount', 'paidOn', 'voidedOn', 'voidReason', 'uuid'],
        report.rows.map(row => [row.recordedOn, row.rentalCode, row.status, row.type, row.amount, row.paidOn, row.voidedOn, row.voidReason, row.uuid]),
      )
    case 'inventory':
      return toCsv(
        ['name', 'sku', 'status', 'quantity', 'rentable', 'replacementValue', 'inventoryValue', 'uuid'],
        report.rows.map(row => [row.name, row.sku, row.status, row.quantity, row.rentable, row.replacementValue, row.inventoryValue, row.uuid]),
      )
    case 'utilization':
      return toCsv(
        ['name', 'sku', 'bookedUnitDays', 'capacityUnitDays', 'utilization', 'uuid'],
        report.rows.map(row => [row.name, row.sku, row.bookedUnitDays, row.capacityUnitDays, row.utilization, row.uuid]),
      )
  }
}

export function reportMeta(type: AdminReport['type'], startsOn: string, endsOn: string) {
  return {
    type,
    startsOn,
    endsOn,
    timezone: BUSINESS_TIMEZONE,
    currency: BUSINESS_CURRENCY,
  }
}
