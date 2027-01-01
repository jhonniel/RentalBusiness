import type { SalesDelta } from '~/types/analytics'
import type { ExpenseCategory, ExpenseStatus, RentalStatus } from '~/utils/constants'

export interface ReportComparison {
  startsOn: string
  endsOn: string
  label: string
  previous: number
  delta: SalesDelta
}

export const REPORT_TYPES = [
  'overview',
  'sales',
  'expenses',
  'commissions',
  'profit',
  'rentals',
  'late-fees',
  'inventory',
  'utilization',
] as const

export type ReportType = (typeof REPORT_TYPES)[number]

export const REPORT_TYPE_LABELS: Record<ReportType, string> = {
  'overview': 'Overview',
  'sales': 'Sales',
  'expenses': 'Expenses',
  'commissions': 'Commissions',
  'profit': 'Profit',
  'rentals': 'Rentals',
  'late-fees': 'Late fees',
  'inventory': 'Inventory',
  'utilization': 'Utilization',
}

export interface ReportMeta {
  type: ReportType
  startsOn: string
  endsOn: string
  timezone: string
  currency: string
}

export interface SalesReportRow {
  uuid: string
  paidOn: string
  amount: number
  paidAmount?: number
  depositHeld?: number
  /** True for money given back to the customer. Its amount is negative. */
  refund?: boolean
  currency: string
  method: string | null
  rentalUuid: string | null
  rentalCode: string | null
  kind: 'booking' | 'extension' | 'late_fee' | 'balance' | 'refund' | 'deposit'
}

export interface ExpenseReportRow {
  uuid: string
  incurredOn: string
  name: string
  category: ExpenseCategory
  vendor: string | null
  reference: string | null
  description?: string | null
  amount: number
  status: ExpenseStatus
}

export interface ProfitReportRow {
  date: string
  sales: number
  expenses: number
  profit: number
}

export interface RentalReportRow {
  uuid: string
  code: string
  status: RentalStatus
  startsOn: string
  endsOn: string
  totalAmount: number
  customerName: string | null
  cancelledOn: string | null
  cancelReason: string | null
  retainedAmount: number
}

export interface LateFeeReportRow {
  uuid: string
  rentalUuid: string | null
  rentalCode: string | null
  status: 'paid' | 'void' | 'due' | 'accruing'
  type: string
  amount: number
  recordedOn: string
  paidOn: string | null
  voidedOn: string | null
  voidReason: string | null
}

export interface InventoryReportRow {
  uuid: string
  name: string
  sku: string
  status: string
  quantity: number
  rentable: number
  replacementValue: number
  inventoryValue: number
}

export interface UtilizationReportRow {
  uuid: string
  name: string
  sku: string
  bookedUnitDays: number
  capacityUnitDays: number
  utilization: number
}

export type ReportBucket = 'day' | 'week' | 'month'

export interface ReportTrendPoint {
  label: string
  startsOn: string
  endsOn: string
  sales: number
  expenses: number
  commissions: number
  profit: number
}

export interface ReportMonthGroup {
  month: string
  label: string
  startsOn: string
  endsOn: string
  days: ReportTrendPoint[]
  totals: {
    sales: number
    expenses: number
    commissions: number
    profit: number
    margin: number
  }
}

export interface ReportBreakdownPoint {
  label: string
  value: number
  count: number
}

export interface ReportCommissionerPoint {
  name: string
  unclaimed: number
  collected: number
  count: number
}

export interface ReportBarItem {
  label: string
  hint?: string
  segments: Array<{ value: number, class: string }>
}

export interface ReportCharts {
  bucket: ReportBucket
  trend?: ReportTrendPoint[]
  expensesByCategory?: ReportBreakdownPoint[]
  expensesByVendor?: ReportBreakdownPoint[]
  salesByMethod?: ReportBreakdownPoint[]
  commissionsByCommissioner?: ReportCommissionerPoint[]
  topEquipment?: ReportBreakdownPoint[]
  rentalsByStatus?: ReportBreakdownPoint[]
  bookingsTrend?: number[]
  unclaimedTrend?: number[]
}

export interface FinanceSummary {
  sales: number
  actualSales: number
  otherExpenses: number
  commissions: number
  expenses: number
  profit: number
  margin: number
}

export interface CommissionReportRow {
  uuid: string
  incurredOn: string
  commissioner: string
  rentalCode: string | null
  description: string | null
  amount: number
  status: 'unclaimed' | 'collected'
}

export type AdminReport
  = | (ReportMeta & {
    type: 'overview'
    summary: FinanceSummary & {
      paidCount: number
      bookings: number
      bookingsComparison: ReportComparison
      bookedDays: number
      bookedDaysComparison: ReportComparison
      bookedValue: number
      bookedValueComparison: ReportComparison
      averageBooking: number
      averageBookingComparison: ReportComparison
      unclaimedCommissions: number
      collectedCommissions: number
      expensesComparison: ReportComparison
      commissionsComparison: ReportComparison
      canceledBookings: number
      canceledValue: number
      rejectedBookings: number
      refunds: number
      lateFeesPaid: number
      lateFeesVoided: number
      discounts: number
    }
    charts: ReportCharts
    months: ReportMonthGroup[]
    rows: ReportTrendPoint[]
  })
  | (ReportMeta & {
    type: 'sales'
    summary: { count: number, total: number, average: number, paid: number, depositsHeld: number, commissions: number, refunds: number, lateFees: number }
    charts: ReportCharts
    rows: SalesReportRow[]
  })
  | (ReportMeta & {
    type: 'expenses'
    summary: { count: number, total: number, commissions: number, commissionsUnclaimed: number, commissionsCollected: number, otherExpenses: number, paid: number, pending: number, voidCount: number }
    charts: ReportCharts
    rows: ExpenseReportRow[]
  })
  | (ReportMeta & {
    type: 'commissions'
    summary: { count: number, total: number, unclaimed: number, collected: number }
    charts: ReportCharts
    rows: CommissionReportRow[]
  })
  | (ReportMeta & {
    type: 'profit'
    summary: FinanceSummary
    charts: ReportCharts
    months: ReportMonthGroup[]
    rows: ProfitReportRow[]
  })
  | (ReportMeta & {
    type: 'rentals'
    summary: { count: number, totalAmount: number, canceledCount: number, canceledValue: number, rejectedCount: number }
    rows: RentalReportRow[]
  })
  | (ReportMeta & {
    type: 'late-fees'
    summary: { count: number, paid: number, voided: number, due: number, paidCount: number, voidedCount: number, dueCount: number }
    rows: LateFeeReportRow[]
  })
  | (ReportMeta & {
    type: 'inventory'
    summary: { count: number, inventoryValue: number, rentableUnits: number }
    rows: InventoryReportRow[]
  })
  | (ReportMeta & {
    type: 'utilization'
    summary: { bookedUnitDays: number, capacityUnitDays: number, utilization: number }
    rows: UtilizationReportRow[]
  })
