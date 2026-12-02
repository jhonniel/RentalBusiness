import { describe, expect, it } from 'vitest'
import {
  averageBookingRevenue,
  bookingsNeeded,
  buildCommissionerGoalContributions,
  buildDailyRunway,
  buildGoalProgress,
  buildGoalTrend,
  buildMonthTotals,
  buildMtdPaceChart,
  buildRuleBasedTips,
  forecastSalesGoal,
  listRecentMonthKeys,
  nonCommissionExpensesOn,
  predictMonthExpenses,
  weekendDatesInRange,
} from '../../utils/goal-forecast'

describe('goal forecast helpers', () => {
  it('lists recent month keys ending before the current month', () => {
    expect(listRecentMonthKeys('2026-12-15', 3)).toEqual(['2026-09', '2026-10', '2026-11'])
  })

  it('sums non-commission expenses inside a window', () => {
    const total = nonCommissionExpensesOn([
      { amount: 1000, status: 'paid', category: 'internet', incurred_on: '2026-11-05' },
      { amount: 500, status: 'pending', category: 'commission', incurred_on: '2026-11-05' },
      { amount: 200, status: 'void', category: 'office', incurred_on: '2026-11-05' },
      { amount: 300, status: 'paid', category: 'marketing', incurred_on: '2026-10-20' },
    ], '2026-11-01', '2026-11-30')
    expect(total).toBe(1000)
  })

  it('predicts expenses from recurring plus average variable history', () => {
    const predicted = predictMonthExpenses({
      month: '2026-12',
      priorMonths: [
        { month: '2026-10', sales: 20000, expenses: 8000, profit: 12000, bookings: 10, bookingRevenue: 20000 },
        { month: '2026-11', sales: 18000, expenses: 7000, profit: 11000, bookings: 9, bookingRevenue: 18000 },
      ],
      recurring: [
        { amount: 2500, status: 'active', next_occurrence_on: '2026-12-05' },
        { amount: 1500, status: 'active', next_occurrence_on: '2026-12-10' },
        { amount: 999, status: 'paused', next_occurrence_on: '2026-12-01' },
      ],
    })
    expect(predicted.recurringPredicted).toBe(4000)
    expect(predicted.variablePredicted).toBe(3500)
    expect(predicted.predictedTotal).toBe(7500)
  })

  it('sets a sales goal above break-even using history', () => {
    const prior = buildMonthTotals({
      months: ['2026-10', '2026-11'],
      salesByMonth: new Map([['2026-10', 20000], ['2026-11', 18000]]),
      expensesByMonth: new Map([['2026-10', 8000], ['2026-11', 7000]]),
      bookingsByMonth: new Map([['2026-10', 10], ['2026-11', 9]]),
      bookingRevenueByMonth: new Map([['2026-10', 20000], ['2026-11', 18000]]),
    })
    const goal = forecastSalesGoal({ predictedExpenses: 7500, priorMonths: prior })
    expect(goal.breakEvenSales).toBe(7500)
    expect(goal.salesGoal).toBeGreaterThan(goal.breakEvenSales)
  })

  it('computes bookings needed from average revenue', () => {
    expect(bookingsNeeded(5000, 2000)).toBe(3)
    expect(bookingsNeeded(0, 2000)).toBe(0)
    expect(bookingsNeeded(5000, 0)).toBe(0)
  })

  it('builds progress and rule tips for an empty shop history', () => {
    const predicted = predictMonthExpenses({
      month: '2026-12',
      priorMonths: [],
      recurring: [],
    })
    const progress = buildGoalProgress({
      today: '2026-12-10',
      mtdSales: 0,
      mtdExpenses: 0,
      mtdBookings: 0,
      predictedExpenses: predicted.predictedTotal,
      priorMonths: [],
    })
    expect(progress.salesGoal).toBe(0)
    expect(progress.bookingsNeededRemaining).toBe(0)
    expect(averageBookingRevenue([])).toBe(0)

    const tips = buildRuleBasedTips({
      progress,
      trend: buildGoalTrend([]),
    })
    expect(tips.length).toBeGreaterThan(0)
    expect(tips[0]?.title).toBeTruthy()
  })

  it('counts weekend days and builds a daily runway checklist', () => {
    expect(weekendDatesInRange('2026-12-01', '2026-12-07')).toEqual(['2026-12-05', '2026-12-06'])
    const runway = buildDailyRunway({
      remainingToGoal: 10000,
      daysRemaining: 10,
      dayOfMonth: 20,
      mtdSales: 10000,
      weekendDaysRemaining: 2,
      onTrack: false,
    })
    expect(runway.needToday).toBe(1000)
    expect(runway.needThisWeekend).toBe(2000)
    expect(runway.requiredDailyPace).toBe(1000)
    expect(runway.currentDailyPace).toBe(500)
    expect(runway.onPace).toBe(false)
    expect(runway.checklist).toHaveLength(3)
  })

  it('marks progress on track when MTD already meets the goal', () => {
    const prior = buildMonthTotals({
      months: ['2026-11'],
      salesByMonth: new Map([['2026-11', 10000]]),
      expensesByMonth: new Map([['2026-11', 4000]]),
      bookingsByMonth: new Map([['2026-11', 5]]),
      bookingRevenueByMonth: new Map([['2026-11', 10000]]),
    })
    const progress = buildGoalProgress({
      today: '2026-12-20',
      mtdSales: 50000,
      mtdExpenses: 3000,
      mtdBookings: 20,
      predictedExpenses: 4000,
      priorMonths: prior,
    })
    expect(progress.remainingToGoal).toBe(0)
    expect(progress.onTrack).toBe(true)
    expect(progress.autoSalesGoal).toBe(progress.salesGoal)
  })

  it('uses a manual sales goal when requested', () => {
    const progress = buildGoalProgress({
      today: '2026-12-10',
      mtdSales: 5000,
      mtdExpenses: 1000,
      mtdBookings: 2,
      predictedExpenses: 4000,
      priorMonths: [],
      useManualGoal: true,
      manualSalesGoal: 25000,
    })
    expect(progress.salesGoal).toBe(25000)
    expect(progress.autoSalesGoal).toBeGreaterThan(0)
    expect(progress.autoSalesGoal).toBeLessThan(progress.salesGoal)
    expect(progress.remainingToGoal).toBe(20000)
  })

  it('builds a cumulative pace chart vs required daily pace', () => {
    const chart = buildMtdPaceChart({
      today: '2026-12-03',
      salesGoal: 31000,
      dailySales: [
        { date: '2026-12-01', value: 1000 },
        { date: '2026-12-02', value: 2000 },
        { date: '2026-12-03', value: 500 },
      ],
    })
    expect(chart.days).toHaveLength(3)
    expect(chart.days[0]?.cumulativeSales).toBe(1000)
    expect(chart.days[2]?.cumulativeSales).toBe(3500)
    expect(chart.days[0]?.requiredCumulative).toBe(1000)
    expect(chart.days[2]?.requiredCumulative).toBe(3000)
  })

  it('ranks commissioner sales toward the goal', () => {
    const split = buildCommissionerGoalContributions({
      salesGoal: 10000,
      rows: [
        { uuid: 'a', firstName: 'Ana', lastName: 'Cruz', mtdSales: 4000, bookings: 2 },
        { uuid: 'b', firstName: 'Ben', lastName: 'Reyes', mtdSales: 1000, bookings: 1 },
        { uuid: 'c', firstName: 'Cara', lastName: 'Lim', mtdSales: 0, bookings: 0 },
      ],
    })
    expect(split.contributions).toHaveLength(2)
    expect(split.contributions[0]?.uuid).toBe('a')
    expect(split.contributions[0]?.shareOfGoalPercent).toBe(40)
    expect(split.summary.commissionerMtdSales).toBe(5000)
    expect(split.summary.percentOfGoalFromCommissioners).toBe(50)
  })
})
