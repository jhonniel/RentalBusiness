export interface SalesDelta {
  direction: 'up' | 'down' | 'flat'
  /** Whole percent change. Null when there were no sales last month to compare with. */
  percent: number | null
}

export interface AnalyticsKpis {
  totalSales: number
  todaySales: number
  monthSales: number
  lastMonthSales: number
  monthSalesDelta: SalesDelta
  pendingRentals: number
  activeRentals: number
  upcomingRentals: number
  overdueRentals: number
  doneRentals: number
  cancelledRentals: number
  totalExpenses: number
  totalCommissions: number
  totalSpent: number
  netRevenue: number
  /** Net revenue as a share of total sales. Null when there are no sales. */
  netRevenueShare: SalesDelta | null
  totalCustomers: number
  inventoryValue: number
}

export interface AnalyticsPoint {
  label: string
  value: number
}

export interface TopProduct {
  uuid: string
  name: string
  sku: string
  quantity: number
}

export interface CommissionerRank {
  uuid: string
  firstName: string
  lastName: string
  commissionAmount: number
  bookings: number
}

export interface DashboardExpense {
  uuid: string
  name: string
  amount: number
  status: string
  incurredOn: string
}

export interface DashboardRecurringExpense {
  uuid: string
  name: string
  amount: number
  status: string
  nextOccurrenceOn: string
}

export interface PromoSaleComparison {
  /** Asia/Manila month start for this comparison. */
  startsOn: string
  endsOn: string
  saleBookings: number
  regularBookings: number
  /** Actual sales for sale-priced bookings (rent after discounts, minus commission and unpaid balance). */
  saleRentAmount: number
  /** Actual sales for regular-priced bookings (same rules). */
  regularRentAmount: number
  leader: 'sale' | 'regular' | 'tie' | 'none'
}

export interface DashboardTodayOps {
  pickupsToday: number
  returnsToday: number
  awaitingPayment: number
}

export interface DashboardOpenMoney {
  unpaidRentBalance: number
  unpaidRentBookings: number
  depositsHeld: number
  depositsHeldCount: number
}

export interface UtilizationTopItem {
  uuid: string
  name: string
  /** Units booked across counted rentals (ranking weight). */
  quantity: number
  /** Sellable units free now (capacity minus active + upcoming holds). */
  availableQuantity: number
}

export interface DashboardUtilization {
  capacityUnits: number
  unitsOut: number
  unitsAvailable: number
  utilizationPercent: number
  /** Most-booked items (top 7). */
  top: UtilizationTopItem[]
}

/** @deprecated Prefer DashboardUtilization */
export type DashboardKitUtilization = DashboardUtilization

export interface AdminSalesChart {
  points: AnalyticsPoint[]
  grain: 'day' | 'month'
  month: string | null
  year: string | null
  startsOn: string
  endsOn: string
  months: string[]
  years: string[]
}

export interface AdminAnalytics {
  kpis: AnalyticsKpis
  salesByDay: AnalyticsPoint[]
  rentalsByStatus: AnalyticsPoint[]
  topProducts: TopProduct[]
  commissionerRanks: CommissionerRank[]
  recentExpenses: DashboardExpense[]
  recurringExpenses: DashboardRecurringExpense[]
  promoSale: PromoSaleComparison
  todayOps: DashboardTodayOps
  openMoney: DashboardOpenMoney
  kitUtilization: DashboardUtilization
  addonUtilization: DashboardUtilization
  timezone: string
  asOf: string
}
