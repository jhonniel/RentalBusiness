import { monthBounds, monthKey, shiftMonth } from './calendar'
import { calendarDateInZone } from './datetime'
import { addCalendarDays } from './expense'
import { DEFAULT_GOAL_BUFFER_RATE } from './goal-settings'

export interface GoalPaymentRow {
  amount: number
  status: string
  paid_at: string | null
  metadata?: unknown
  rental_id?: number | null
}

export interface GoalExpenseRow {
  amount: number
  status: string
  category?: string | null
  incurred_on?: string | null
  rental_id?: number | null
}

export interface GoalRecurringRow {
  amount: number
  status: string
  next_occurrence_on: string
}

export interface GoalMonthTotals {
  month: string
  sales: number
  expenses: number
  profit: number
  bookings: number
  bookingRevenue: number
}

const HISTORY_MONTHS = 6

function roundMoney(value: number) {
  return Math.round(value * 100) / 100
}

function percentChange(previous: number, current: number) {
  if (previous === 0) {
    return current === 0 ? 0 : null
  }
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10
}

function average(values: number[]) {
  if (!values.length) {
    return 0
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function listRecentMonthKeys(today: string = calendarDateInZone(), count = HISTORY_MONTHS) {
  const current = monthKey(today)
  return Array.from({ length: count }, (_, index) => shiftMonth(current, -(count - index)))
}

export function monthLabel(month: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

export function daysInMonth(month: string) {
  return Number(monthBounds(month).endsOn.slice(8))
}

export function nonCommissionExpensesOn(expenses: GoalExpenseRow[], startsOn: string, endsOn: string) {
  return roundMoney(expenses.reduce((sum, expense) => {
    if (expense.status === 'void' || expense.category === 'commission' || !expense.incurred_on) {
      return sum
    }
    if (expense.incurred_on < startsOn || expense.incurred_on > endsOn) {
      return sum
    }
    return sum + Number(expense.amount)
  }, 0))
}

/**
 * Predicted month expenses = active recurring due this month (or all active if none dated in-month)
 * plus average variable (non-commission, non-recurring-looking) spend from prior full months.
 * Variable = historical non-commission expenses minus recurring amounts already counted in those months
 * approximated as: avg(non-commission expenses) from prior months − avg recurring posted baseline.
 */
export function predictMonthExpenses(input: {
  month: string
  priorMonths: GoalMonthTotals[]
  recurring: GoalRecurringRow[]
}) {
  const { startsOn, endsOn } = monthBounds(input.month)
  const active = input.recurring.filter(row => row.status === 'active')
  const dueThisMonth = active.filter(row => row.next_occurrence_on >= startsOn && row.next_occurrence_on <= endsOn)
  const recurringPredicted = roundMoney(
    (dueThisMonth.length ? dueThisMonth : active)
      .reduce((sum, row) => sum + Number(row.amount), 0),
  )

  const priorExpenses = input.priorMonths.map(row => row.expenses).filter(value => value > 0)
  const avgPriorExpenses = average(priorExpenses)
  const variablePredicted = roundMoney(Math.max(0, avgPriorExpenses - recurringPredicted))
  const predictedTotal = roundMoney(recurringPredicted + variablePredicted)

  return {
    recurringPredicted,
    variablePredicted,
    predictedTotal,
  }
}

export function buildMonthTotals(input: {
  months: string[]
  salesByMonth: Map<string, number>
  expensesByMonth: Map<string, number>
  bookingsByMonth: Map<string, number>
  bookingRevenueByMonth: Map<string, number>
}): GoalMonthTotals[] {
  return input.months.map((month) => {
    const sales = roundMoney(input.salesByMonth.get(month) ?? 0)
    const expenses = roundMoney(input.expensesByMonth.get(month) ?? 0)
    return {
      month,
      sales,
      expenses,
      profit: roundMoney(sales - expenses),
      bookings: input.bookingsByMonth.get(month) ?? 0,
      bookingRevenue: roundMoney(input.bookingRevenueByMonth.get(month) ?? 0),
    }
  })
}

export function averageBookingRevenue(months: GoalMonthTotals[]) {
  const booked = months.filter(row => row.bookings > 0)
  if (!booked.length) {
    return 0
  }
  const revenue = booked.reduce((sum, row) => sum + row.bookingRevenue, 0)
  const bookings = booked.reduce((sum, row) => sum + row.bookings, 0)
  return bookings > 0 ? roundMoney(revenue / bookings) : 0
}

export function forecastSalesGoal(input: {
  predictedExpenses: number
  priorMonths: GoalMonthTotals[]
  bufferRate?: number
}) {
  const bufferRate = input.bufferRate ?? DEFAULT_GOAL_BUFFER_RATE
  const breakEvenSales = roundMoney(Math.max(0, input.predictedExpenses))
  const priorSales = input.priorMonths.map(row => row.sales).filter(value => value > 0)
  const blendedSales = priorSales.length ? average(priorSales) : breakEvenSales
  const buffered = roundMoney(Math.max(breakEvenSales, blendedSales) * (1 + bufferRate))
  // Aim at least ₱1 above break-even when there are expenses, else a modest starter goal from history.
  const salesGoal = breakEvenSales > 0
    ? Math.max(buffered, roundMoney(breakEvenSales * (1 + bufferRate)))
    : roundMoney(Math.max(buffered, blendedSales))
  return {
    breakEvenSales,
    salesGoal: roundMoney(salesGoal),
  }
}

export function bookingsNeeded(remainingSales: number, averageRevenue: number) {
  if (remainingSales <= 0) {
    return 0
  }
  if (averageRevenue <= 0) {
    return 0
  }
  return Math.ceil(remainingSales / averageRevenue)
}

export function buildGoalProgress(input: {
  today: string
  mtdSales: number
  mtdExpenses: number
  mtdBookings: number
  predictedExpenses: number
  priorMonths: GoalMonthTotals[]
  bufferRate?: number
  useManualGoal?: boolean
  manualSalesGoal?: number | null
}) {
  const month = monthKey(input.today)
  const dayOfMonth = Number(input.today.slice(8))
  const days = daysInMonth(month)
  const daysRemaining = Math.max(0, days - dayOfMonth)
  const { breakEvenSales, salesGoal: autoSalesGoal } = forecastSalesGoal({
    predictedExpenses: input.predictedExpenses,
    priorMonths: input.priorMonths,
    bufferRate: input.bufferRate,
  })
  const salesGoal = input.useManualGoal && input.manualSalesGoal != null && input.manualSalesGoal > 0
    ? roundMoney(input.manualSalesGoal)
    : autoSalesGoal
  const remainingToGoal = roundMoney(Math.max(0, salesGoal - input.mtdSales))
  const avgBooking = averageBookingRevenue(input.priorMonths)
  const bookingsNeededForGoal = bookingsNeeded(salesGoal, avgBooking)
  const bookingsNeededRemaining = bookingsNeeded(remainingToGoal, avgBooking)
  const dailySalesPaceNeeded = daysRemaining > 0
    ? roundMoney(remainingToGoal / daysRemaining)
    : remainingToGoal
  const pace = dayOfMonth > 0 ? input.mtdSales / dayOfMonth : 0
  const projectedMonthSales = roundMoney(pace * days)
  const projectedMonthProfit = roundMoney(projectedMonthSales - input.predictedExpenses)
  const onTrack = projectedMonthSales >= salesGoal || remainingToGoal <= 0

  return {
    month,
    today: input.today,
    daysInMonth: days,
    dayOfMonth,
    daysRemaining,
    mtdSales: roundMoney(input.mtdSales),
    mtdExpenses: roundMoney(input.mtdExpenses),
    mtdProfit: roundMoney(input.mtdSales - input.mtdExpenses),
    mtdBookings: input.mtdBookings,
    predictedExpenses: roundMoney(input.predictedExpenses),
    breakEvenSales,
    autoSalesGoal,
    salesGoal,
    remainingToGoal,
    averageBookingRevenue: avgBooking,
    bookingsNeededForGoal,
    bookingsNeededRemaining,
    dailySalesPaceNeeded,
    projectedMonthSales,
    projectedMonthProfit,
    onTrack,
  }
}

/** Cumulative MTD sales vs the linear pace needed to hit the month sales goal. */
export function buildMtdPaceChart(input: {
  today: string
  salesGoal: number
  dailySales: Array<{ date: string, value: number }>
}) {
  const month = monthKey(input.today)
  const days = daysInMonth(month)
  let cumulative = 0
  return {
    month,
    asOf: input.today,
    salesGoal: roundMoney(input.salesGoal),
    daysInMonth: days,
    days: input.dailySales.map((row) => {
      cumulative = roundMoney(cumulative + Number(row.value || 0))
      const dayNumber = Number(row.date.slice(8))
      return {
        date: row.date,
        dailySales: roundMoney(Number(row.value || 0)),
        cumulativeSales: cumulative,
        requiredCumulative: roundMoney(input.salesGoal * (dayNumber / days)),
      }
    }),
  }
}

export function buildCommissionerGoalContributions(input: {
  salesGoal: number
  rows: Array<{
    uuid: string
    firstName: string
    lastName: string
    mtdSales: number
    bookings: number
  }>
}) {
  const contributions = input.rows
    .map(row => ({
      uuid: row.uuid,
      firstName: row.firstName,
      lastName: row.lastName,
      mtdSales: roundMoney(row.mtdSales),
      bookings: row.bookings,
      shareOfGoalPercent: input.salesGoal > 0
        ? Math.round((row.mtdSales / input.salesGoal) * 1000) / 10
        : 0,
    }))
    .filter(row => row.mtdSales > 0 || row.bookings > 0)
    .sort((left, right) => {
      const sales = right.mtdSales - left.mtdSales
      if (sales !== 0) {
        return sales
      }
      return `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`)
    })

  const commissionerMtdSales = roundMoney(contributions.reduce((sum, row) => sum + row.mtdSales, 0))

  return {
    contributions,
    summary: {
      commissionerMtdSales,
      percentOfGoalFromCommissioners: input.salesGoal > 0
        ? Math.round((commissionerMtdSales / input.salesGoal) * 1000) / 10
        : 0,
    },
  }
}

export function buildGoalTrend(history: GoalMonthTotals[]) {
  const previous = history[history.length - 2]
  const latest = history[history.length - 1]
  if (!previous || !latest) {
    return {
      salesChangePercent: null as number | null,
      expenseChangePercent: null as number | null,
      bookingChangePercent: null as number | null,
    }
  }
  return {
    salesChangePercent: percentChange(previous.sales, latest.sales),
    expenseChangePercent: percentChange(previous.expenses, latest.expenses),
    bookingChangePercent: percentChange(previous.bookings, latest.bookings),
  }
}

export function weekdayUtc(date: string) {
  const [year, month, day] = date.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

export function listDatesInclusive(from: string, to: string) {
  if (!from || !to || from > to) {
    return [] as string[]
  }
  const dates: string[] = []
  let cursor = from
  while (cursor <= to) {
    dates.push(cursor)
    cursor = addCalendarDays(cursor, 1)
  }
  return dates
}

export function weekendDatesInRange(from: string, to: string) {
  return listDatesInclusive(from, to).filter((date) => {
    const day = weekdayUtc(date)
    return day === 0 || day === 6
  })
}

export function buildDailyRunway(input: {
  remainingToGoal: number
  daysRemaining: number
  dayOfMonth: number
  mtdSales: number
  weekendDaysRemaining: number
  onTrack: boolean
}) {
  const remaining = roundMoney(Math.max(0, input.remainingToGoal))
  const requiredDailyPace = input.daysRemaining > 0
    ? roundMoney(remaining / input.daysRemaining)
    : remaining
  const currentDailyPace = input.dayOfMonth > 0
    ? roundMoney(input.mtdSales / input.dayOfMonth)
    : 0
  const paceGap = roundMoney(requiredDailyPace - currentDailyPace)
  const needToday = remaining > 0 ? requiredDailyPace : 0
  const needThisWeekend = remaining > 0 && input.weekendDaysRemaining > 0
    ? roundMoney(Math.min(remaining, requiredDailyPace * input.weekendDaysRemaining))
    : 0
  const onPace = remaining <= 0 || input.onTrack || paceGap <= 0

  const checklist = [
    {
      id: 'today',
      label: remaining > 0 ? `Book about ₱${needToday.toLocaleString('en-PH')} today` : 'Goal covered for today',
      detail: remaining > 0
        ? 'Required daily pace to finish the month on goal.'
        : 'Month goal is already met — keep filling open slots for extra profit.',
      done: remaining <= 0 || currentDailyPace >= requiredDailyPace,
    },
    {
      id: 'weekend',
      label: input.weekendDaysRemaining > 0
        ? `Aim ₱${needThisWeekend.toLocaleString('en-PH')} across the remaining weekend day${input.weekendDaysRemaining === 1 ? '' : 's'}`
        : 'No weekend days left this month',
      detail: input.weekendDaysRemaining > 0
        ? `${input.weekendDaysRemaining} Sat/Sun left in this month.`
        : 'Use weekday same-day and evening rentals instead.',
      done: remaining <= 0 || input.weekendDaysRemaining === 0,
    },
    {
      id: 'pace',
      label: onPace ? 'Pace is on track' : `Pace is behind by ₱${Math.abs(paceGap).toLocaleString('en-PH')} / day`,
      detail: `Current ₱${currentDailyPace.toLocaleString('en-PH')}/day vs required ₱${requiredDailyPace.toLocaleString('en-PH')}/day.`,
      done: onPace,
    },
  ]

  return {
    needToday,
    needThisWeekend,
    weekendDaysRemaining: input.weekendDaysRemaining,
    currentDailyPace,
    requiredDailyPace,
    paceGap,
    onPace,
    checklist,
  }
}

export function buildRuleBasedTips(input: {
  progress: ReturnType<typeof buildGoalProgress>
  trend: ReturnType<typeof buildGoalTrend>
  topProductNames?: string[]
}): Array<{ title: string, body: string }> {
  const tips: Array<{ title: string, body: string }> = []
  const { progress, trend } = input

  if (progress.remainingToGoal > 0) {
    tips.push({
      title: 'Close the gap this month',
      body: progress.bookingsNeededRemaining > 0 && progress.averageBookingRevenue > 0
        ? `You still need about ₱${progress.remainingToGoal.toLocaleString('en-PH')} in sales. At roughly ₱${progress.averageBookingRevenue.toLocaleString('en-PH')} per booking, that is about ${progress.bookingsNeededRemaining} more booking${progress.bookingsNeededRemaining === 1 ? '' : 's'}${progress.daysRemaining > 0 ? ` (~₱${progress.dailySalesPaceNeeded.toLocaleString('en-PH')} per remaining day)` : ''}.`
        : `Aim for ₱${progress.remainingToGoal.toLocaleString('en-PH')} more in paid rent this month to hit the sales goal.`,
    })
  }
  else {
    tips.push({
      title: 'Goal reached',
      body: 'Month-to-date sales already cover this month’s goal. Keep filling open calendar slots to grow profit above break-even.',
    })
  }

  if (!progress.onTrack && progress.daysRemaining > 0) {
    tips.push({
      title: 'Pace is behind',
      body: `At the current daily pace, projected sales are about ₱${progress.projectedMonthSales.toLocaleString('en-PH')}. Push weekend and same-day pickups to catch up before month end.`,
    })
  }

  if ((trend.salesChangePercent ?? 0) < 0) {
    tips.push({
      title: 'Sales softened last month',
      body: 'Sales dipped versus the prior month. Feature in-stock kits on social posts, remind linked commissioner customers, and offer short hourly rentals for evenings.',
    })
  }
  else if ((trend.salesChangePercent ?? 0) > 10) {
    tips.push({
      title: 'Momentum is up',
      body: 'Sales rose versus the prior month. Protect that gain by confirming pending bookings quickly and restocking the kits that moved most.',
    })
  }

  if (progress.predictedExpenses > 0 && progress.mtdSales < progress.breakEvenSales) {
    tips.push({
      title: 'Cover predicted expenses first',
      body: `Predicted costs this month are about ₱${progress.predictedExpenses.toLocaleString('en-PH')}. Treat that as break-even before counting profit.`,
    })
  }

  if (input.topProductNames?.length) {
    tips.push({
      title: 'Lean on proven kits',
      body: `Push availability for ${input.topProductNames.slice(0, 3).join(', ')} — these have been renting most. Keep blocked dates honest so customers can book with confidence.`,
    })
  }

  if (tips.length < 3) {
    tips.push({
      title: 'Fill the calendar',
      body: 'Share commissioner booking links, reply to inquiries the same day, and list clear pickup times so more shoppers convert into paid bookings.',
    })
  }

  return tips.slice(0, 5)
}
