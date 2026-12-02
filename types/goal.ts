export interface GoalMonthPoint {
  month: string
  label: string
  sales: number
  expenses: number
  profit: number
  bookings: number
}

export interface GoalProgress {
  month: string
  today: string
  daysInMonth: number
  dayOfMonth: number
  daysRemaining: number
  mtdSales: number
  mtdExpenses: number
  mtdProfit: number
  mtdBookings: number
  predictedExpenses: number
  breakEvenSales: number
  /** Auto forecast before any manual override. */
  autoSalesGoal: number
  salesGoal: number
  remainingToGoal: number
  averageBookingRevenue: number
  bookingsNeededForGoal: number
  bookingsNeededRemaining: number
  dailySalesPaceNeeded: number
  projectedMonthSales: number
  projectedMonthProfit: number
  onTrack: boolean
}

export interface GoalTip {
  title: string
  body: string
}

export interface GoalRunway {
  needToday: number
  needThisWeekend: number
  weekendDaysRemaining: number
  currentDailyPace: number
  requiredDailyPace: number
  paceGap: number
  onPace: boolean
  checklist: Array<{
    id: string
    label: string
    detail: string
    done: boolean
  }>
}

export interface GoalPipelineBucket {
  count: number
  amount: number
}

export interface GoalPipeline {
  pending: GoalPipelineBucket
  awaitingPayment: GoalPipelineBucket
  unpaidBalance: GoalPipelineBucket
  totalPotential: number
  coversRemainingPercent: number
  items: Array<{
    uuid: string
    code: string
    status: string
    amount: number
    kind: 'pending' | 'awaiting_payment' | 'unpaid_balance'
  }>
}

export interface GoalPushKit {
  uuid: string
  slug: string
  name: string
  sku: string
  recentUnits: number
  openDaysNext7: number
  capacity: number
}

export interface GoalPaceDay {
  date: string
  dailySales: number
  cumulativeSales: number
  requiredCumulative: number
}

export interface GoalPaceChart {
  month: string
  asOf: string
  salesGoal: number
  daysInMonth: number
  days: GoalPaceDay[]
}

export interface GoalCommissionerContribution {
  uuid: string
  firstName: string
  lastName: string
  mtdSales: number
  bookings: number
  shareOfGoalPercent: number
}

export interface GoalCommissionerSplit {
  contributions: GoalCommissionerContribution[]
  summary: {
    commissionerMtdSales: number
    percentOfGoalFromCommissioners: number
  }
}

export interface GoalSettingsView {
  bufferRate: number
  useManualGoal: boolean
  manualSalesGoal: number | null
}

export interface AdminGoalResponse {
  timezone: string
  asOf: string
  progress: GoalProgress
  history: GoalMonthPoint[]
  expenseBreakdown: {
    recurringPredicted: number
    variablePredicted: number
    predictedTotal: number
  }
  trend: {
    salesChangePercent: number | null
    expenseChangePercent: number | null
    bookingChangePercent: number | null
  }
  runway: GoalRunway
  pipeline: GoalPipeline
  pushKits: GoalPushKit[]
  paceChart: GoalPaceChart
  commissionerSplit: GoalCommissionerSplit
  settings: GoalSettingsView
  tips: GoalTip[]
  tipsSource: 'ai' | 'rules'
}
