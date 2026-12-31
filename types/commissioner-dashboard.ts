export interface CommissionerDashboardRecentRental {
  uuid: string
  code: string
  status: string
  pickupAt: string
  returnAt: string
  productName: string
  customerName: string | null
  commissionAmount: number
}

export interface CommissionerDashboardChartPoint {
  label: string
  value: number
}

export interface CommissionerDashboardBarPoint {
  key: string
  label: string
  value: number
}

export interface CommissionerDashboardCharts {
  bookingsByDay: CommissionerDashboardChartPoint[]
  commissionByDay: CommissionerDashboardChartPoint[]
  bookingsByMonth: CommissionerDashboardChartPoint[]
  statusBars: CommissionerDashboardBarPoint[]
  equipmentBars: CommissionerDashboardBarPoint[]
  statusRing: CommissionerDashboardChartPoint[]
  commissionRing: CommissionerDashboardChartPoint[]
}

export interface CommissionerDashboard {
  timezone: string
  today: string
  pending: number
  upcoming: number
  active: number
  overdue: number
  done: number
  pickupsToday: number
  returnsToday: number
  awaitingPayment: number
  unclaimedAmount: number
  collectedAmount: number
  waitingAmount: number
  unclaimedCount: number
  collectedCount: number
  waitingCount: number
  assignedDevices: number
  recent: CommissionerDashboardRecentRental[]
  charts: CommissionerDashboardCharts
}
