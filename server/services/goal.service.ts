import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { AdminGoalResponse, GoalPipeline, GoalPushKit, GoalTip } from '../../types/goal'
import type { RentalStatus } from '../../utils/constants'
import { BUSINESS_TIMEZONE } from '../../utils/constants'
import { actualSalesOn, salesByDay, topRentedProducts } from '../../utils/analytics'
import { monthBounds, monthKey } from '../../utils/calendar'
import { calendarDateInZone } from '../../utils/datetime'
import { isUsableSecret } from '../../utils/env'
import { addCalendarDays } from '../../utils/expense'
import {
  buildCommissionerGoalContributions,
  buildDailyRunway,
  buildGoalProgress,
  buildGoalTrend,
  buildMonthTotals,
  buildMtdPaceChart,
  buildRuleBasedTips,
  listDatesInclusive,
  listRecentMonthKeys,
  monthLabel,
  nonCommissionExpensesOn,
  predictMonthExpenses,
  weekendDatesInRange,
} from '../../utils/goal-forecast'
import {
  GOAL_SETTING_KEY,
  readGoalSettings,
  type GoalSettingsInput,
} from '../../utils/goal-settings'
import { FREE_CHAT_AI } from '../../utils/maintenance-chat'
import { salesPaymentEffect } from '../../utils/commissioner-sales'
import { allocateSaleAcrossDays, paymentSaleDays } from '../../utils/sale-dates'
import { paymentKind } from '../../utils/payment'
import { rentalPaymentBalance } from '../../utils/rental-balance'
import {
  listAnalyticsExpenses,
  listAnalyticsPayments,
  listAnalyticsRecurringExpenses,
  listAnalyticsRentalItems,
  listGoalCommissionerRentals,
  listGoalPipelineRentals,
} from '../repositories/analytics.repository'
import { findSettingByKey, upsertSetting } from '../repositories/setting.repository'
import { recordAudit } from '../utils/audit'
import { getProductAvailabilityCalendar } from './availability.service'
import { attachCommissionSaleContext } from './commission-sale.service'

type Client = SupabaseClient<Database>

const tipCache = new Map<string, { expiresAt: number, tips: GoalTip[] }>()
const TIP_CACHE_MS = 6 * 60 * 60 * 1000

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

function groqConfig() {
  const config = useRuntimeConfig()
  return {
    apiKey: String(config.groqApiKey || process.env.GROQ_API_KEY || process.env.NUXT_GROQ_API_KEY || ''),
    baseUrl: String(config.groqBaseUrl || process.env.GROQ_BASE_URL || process.env.NUXT_GROQ_BASE_URL || FREE_CHAT_AI.baseUrl).replace(/\/$/, ''),
    model: String(config.groqModel || process.env.GROQ_MODEL || process.env.NUXT_GROQ_MODEL || FREE_CHAT_AI.model),
  }
}

function paymentRentalDays(payment: Awaited<ReturnType<typeof listAnalyticsPayments>>[number]) {
  return paymentSaleDays({
    startsOn: payment.rentalStartsOn,
    endsOn: payment.rentalEndsOn,
    status: payment.rentalStatus,
    kind: paymentKind(payment.metadata),
    paidAt: payment.paid_at,
  })
}

function bookingStatsByMonth(
  payments: Awaited<ReturnType<typeof listAnalyticsPayments>>,
  months: string[],
) {
  const bookingsByMonth = new Map<string, number>()
  const bookingRevenueByMonth = new Map<string, number>()
  for (const month of months) {
    bookingsByMonth.set(month, 0)
    bookingRevenueByMonth.set(month, 0)
  }

  const counted = new Set<string>()
  for (const payment of payments) {
    if (payment.rental_id == null || !payment.paid_at) {
      continue
    }
    const days = paymentRentalDays(payment)
    const effect = salesPaymentEffect(payment)
    for (const part of allocateSaleAcrossDays(effect, days)) {
      const month = monthKey(part.date)
      if (!bookingRevenueByMonth.has(month)) {
        continue
      }
      bookingRevenueByMonth.set(
        month,
        Math.round(((bookingRevenueByMonth.get(month) ?? 0) + part.amount) * 100) / 100,
      )
    }
    for (const day of days) {
      const month = monthKey(day)
      const key = `${payment.rental_id}:${month}`
      if (!bookingsByMonth.has(month) || counted.has(key)) {
        continue
      }
      counted.add(key)
      bookingsByMonth.set(month, (bookingsByMonth.get(month) ?? 0) + 1)
    }
  }

  return { bookingsByMonth, bookingRevenueByMonth }
}

async function requestGoalTipsFromAi(prompt: string): Promise<GoalTip[] | null> {
  const { apiKey, baseUrl, model } = groqConfig()
  if (!isUsableSecret(apiKey)) {
    return null
  }

  const models = [...new Set([model, FREE_CHAT_AI.model, ...FREE_CHAT_AI.fallbackModels])]
  for (const candidate of models) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12_000)
    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: candidate,
          temperature: 0.2,
          max_tokens: 500,
          ...(candidate.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
          messages: [
            {
              role: 'system',
              content: 'You help a Philippines equipment rental shop set monthly sales goals. Reply with JSON only: {"tips":[{"title":"...","body":"..."}]} with 3 to 5 short practical tips. No customer names, emails, or secrets.',
            },
            { role: 'user', content: prompt },
          ],
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        if (response.status === 429 || response.status === 404) {
          continue
        }
        return null
      }

      const payload = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>
      }
      const content = payload.choices?.[0]?.message?.content?.trim() || ''
      const jsonText = content.replace(/^```json\s*/i, '').replace(/```$/i, '').trim()
      const parsed = JSON.parse(jsonText) as { tips?: GoalTip[] }
      const tips = (parsed.tips || [])
        .filter(tip => tip && typeof tip.title === 'string' && typeof tip.body === 'string')
        .map(tip => ({ title: tip.title.trim().slice(0, 80), body: tip.body.trim().slice(0, 320) }))
        .filter(tip => tip.title && tip.body)
        .slice(0, 5)
      if (tips.length) {
        return tips
      }
    }
    catch {
      // try next model
    }
    finally {
      clearTimeout(timer)
    }
  }
  return null
}

function emptyBucket() {
  return { count: 0, amount: 0 }
}

function buildPipeline(
  rows: Awaited<ReturnType<typeof listGoalPipelineRentals>>,
  remainingToGoal: number,
): GoalPipeline {
  const pending = emptyBucket()
  const awaitingPayment = emptyBucket()
  const unpaidBalance = emptyBucket()
  const items: GoalPipeline['items'] = []

  for (const row of rows) {
    const payments = Array.isArray(row.payment_transactions)
      ? row.payment_transactions
      : row.payment_transactions
        ? [row.payment_transactions]
        : []
    const totalAmount = Number(row.total_amount) || 0
    const depositAmount = Number(row.deposit_amount) || 0

    if (row.status === 'pending') {
      pending.count += 1
      pending.amount = Math.round((pending.amount + totalAmount) * 100) / 100
      items.push({
        uuid: row.uuid,
        code: row.code,
        status: row.status,
        amount: totalAmount,
        kind: 'pending',
      })
      continue
    }

    if (row.status === 'awaiting_payment') {
      awaitingPayment.count += 1
      awaitingPayment.amount = Math.round((awaitingPayment.amount + totalAmount) * 100) / 100
      items.push({
        uuid: row.uuid,
        code: row.code,
        status: row.status,
        amount: totalAmount,
        kind: 'awaiting_payment',
      })
      continue
    }

    if (row.status === 'paid') {
      const balance = rentalPaymentBalance({
        status: row.status,
        totalAmount,
        depositAmount,
        payments,
        extensions: [],
      })
      const due = balance?.balanceDue ?? 0
      if (due > 0) {
        unpaidBalance.count += 1
        unpaidBalance.amount = Math.round((unpaidBalance.amount + due) * 100) / 100
        items.push({
          uuid: row.uuid,
          code: row.code,
          status: row.status,
          amount: due,
          kind: 'unpaid_balance',
        })
      }
    }
  }

  const totalPotential = Math.round((pending.amount + awaitingPayment.amount + unpaidBalance.amount) * 100) / 100
  const coversRemainingPercent = remainingToGoal > 0
    ? Math.min(100, Math.round((totalPotential / remainingToGoal) * 1000) / 10)
    : 100

  return {
    pending,
    awaitingPayment,
    unpaidBalance,
    totalPotential,
    coversRemainingPercent,
    items: items.slice(0, 12),
  }
}

async function buildPushKits(
  client: Client,
  items: Awaited<ReturnType<typeof listAnalyticsRentalItems>>,
  today: string,
): Promise<GoalPushKit[]> {
  const ranked = topRentedProducts(items.flatMap((item) => {
    const product = first(item.products)
    const rental = first(item.rental_requests)
    if (!product || !rental) {
      return []
    }
    return [{
      quantity: item.quantity,
      rentalStatus: rental.status as RentalStatus,
      product: {
        uuid: product.uuid,
        name: product.name,
        sku: product.sku,
      },
    }]
  }), 5)

  const slugByUuid = new Map<string, string>()
  for (const item of items) {
    const product = first(item.products) as { uuid?: string, slug?: string } | null
    if (product?.uuid && product.slug) {
      slugByUuid.set(product.uuid, product.slug)
    }
  }

  const weekEnd = addCalendarDays(today, 6)
  const weekDates = listDatesInclusive(today, weekEnd)

  const kits = await Promise.all(ranked.map(async (product) => {
    const slug = slugByUuid.get(product.uuid) || ''
    try {
      const calendar = await getProductAvailabilityCalendar(client, {
        productUuid: product.uuid,
        quantity: 1,
        from: today,
        to: weekEnd,
        confirmedOnly: true,
      })
      const closed = new Set(calendar.unavailableDates)
      const openDaysNext7 = weekDates.filter(date => !closed.has(date)).length
      return {
        uuid: product.uuid,
        slug: slug || calendar.product.slug,
        name: product.name,
        sku: product.sku,
        recentUnits: product.quantity,
        openDaysNext7,
        capacity: calendar.capacity,
      } satisfies GoalPushKit
    }
    catch {
      return {
        uuid: product.uuid,
        slug,
        name: product.name,
        sku: product.sku,
        recentUnits: product.quantity,
        openDaysNext7: 0,
        capacity: 0,
      } satisfies GoalPushKit
    }
  }))

  return kits
}

async function loadGoalSettings(client: Client) {
  const row = await findSettingByKey(client, GOAL_SETTING_KEY)
  return readGoalSettings(row?.value)
}

function commissionerSalesForMonth(input: {
  rentals: Awaited<ReturnType<typeof listGoalCommissionerRentals>>
  payments: Awaited<ReturnType<typeof listAnalyticsPayments>>
  startsOn: string
  endsOn: string
}) {
  const byCommissioner = new Map<string, {
    uuid: string
    firstName: string
    lastName: string
    mtdSales: number
    bookings: number
  }>()

  const commissionerByRental = new Map<number, {
    uuid: string
    firstName: string
    lastName: string
  }>()
  const countedBookings = new Set<string>()

  for (const rental of input.rentals) {
    const commissioner = first(rental.commissioner)
    if (!commissioner) {
      continue
    }
    commissionerByRental.set(rental.id, {
      uuid: commissioner.uuid,
      firstName: commissioner.first_name,
      lastName: commissioner.last_name,
    })
  }

  for (const payment of input.payments) {
    if (payment.rental_id == null || !payment.paid_at) {
      continue
    }
    const commissioner = commissionerByRental.get(payment.rental_id)
    if (!commissioner) {
      continue
    }
    const days = paymentRentalDays(payment)
    const inRange = days.filter(day => day >= input.startsOn && day <= input.endsOn)
    if (!inRange.length) {
      continue
    }
    const effect = salesPaymentEffect(payment)
    const portion = allocateSaleAcrossDays(effect, days)
      .filter(part => part.date >= input.startsOn && part.date <= input.endsOn)
      .reduce((sum, part) => sum + part.amount, 0)
    const current = byCommissioner.get(commissioner.uuid) ?? {
      uuid: commissioner.uuid,
      firstName: commissioner.firstName,
      lastName: commissioner.lastName,
      mtdSales: 0,
      bookings: 0,
    }
    current.mtdSales = Math.round((current.mtdSales + portion) * 100) / 100
    const bookingKey = `${commissioner.uuid}:${payment.rental_id}`
    if (!countedBookings.has(bookingKey)) {
      countedBookings.add(bookingKey)
      current.bookings += 1
    }
    byCommissioner.set(commissioner.uuid, current)
  }

  return [...byCommissioner.values()]
}

export async function getAdminGoal(client: Client): Promise<AdminGoalResponse> {
  const [paymentRows, expenseRows, recurring, items, pipelineRows, commissionerRentals, settings] = await Promise.all([
    listAnalyticsPayments(client),
    listAnalyticsExpenses(client),
    listAnalyticsRecurringExpenses(client),
    listAnalyticsRentalItems(client),
    listGoalPipelineRentals(client).catch(() => []),
    listGoalCommissionerRentals(client).catch(() => []),
    loadGoalSettings(client),
  ])
  const [payments, expenses] = await Promise.all([
    Promise.resolve(paymentRows),
    attachCommissionSaleContext(client, expenseRows),
  ])

  const today = calendarDateInZone()
  const currentMonth = monthKey(today)
  const priorKeys = listRecentMonthKeys(today, 6)
  const historyKeys = [...priorKeys, currentMonth]
  const { startsOn: monthStart, endsOn: monthEnd } = monthBounds(currentMonth)

  const salesByMonth = new Map<string, number>()
  const expensesByMonth = new Map<string, number>()
  for (const month of historyKeys) {
    const { startsOn, endsOn } = monthBounds(month)
    const end = month === currentMonth ? today : endsOn
    salesByMonth.set(month, actualSalesOn(payments, expenses, startsOn, end))
    expensesByMonth.set(month, nonCommissionExpensesOn(expenses, startsOn, end))
  }

  const { bookingsByMonth, bookingRevenueByMonth } = bookingStatsByMonth(payments, historyKeys)
  const historyTotals = buildMonthTotals({
    months: historyKeys,
    salesByMonth,
    expensesByMonth,
    bookingsByMonth,
    bookingRevenueByMonth,
  })
  const priorMonths = historyTotals.slice(0, -1)
  const currentTotals = historyTotals[historyTotals.length - 1]!

  const expenseBreakdown = predictMonthExpenses({
    month: currentMonth,
    priorMonths,
    recurring,
  })

  const progress = buildGoalProgress({
    today,
    mtdSales: currentTotals.sales,
    mtdExpenses: currentTotals.expenses,
    mtdBookings: currentTotals.bookings,
    predictedExpenses: expenseBreakdown.predictedTotal,
    priorMonths,
    bufferRate: settings.bufferRate,
    useManualGoal: settings.useManualGoal,
    manualSalesGoal: settings.manualSalesGoal,
  })

  const trend = buildGoalTrend(
    priorMonths.length >= 2
      ? priorMonths.slice(-2)
      : priorMonths.length === 1
        ? [...priorMonths, currentTotals]
        : [],
  )

  const weekendDaysRemaining = weekendDatesInRange(today, monthEnd).length
  const runway = buildDailyRunway({
    remainingToGoal: progress.remainingToGoal,
    daysRemaining: progress.daysRemaining,
    dayOfMonth: progress.dayOfMonth,
    mtdSales: progress.mtdSales,
    weekendDaysRemaining,
    onTrack: progress.onTrack,
  })

  const pipeline = buildPipeline(pipelineRows, progress.remainingToGoal)
  const pushKits = await buildPushKits(client, items, today)
  const topProductNames = pushKits.map(product => product.name)

  const mtdDays = listDatesInclusive(monthStart, today)
  const paceChart = buildMtdPaceChart({
    today,
    salesGoal: progress.salesGoal,
    dailySales: salesByDay(payments, mtdDays, expenses).map(point => ({
      date: point.label,
      value: point.value,
    })),
  })

  const commissionerSplit = buildCommissionerGoalContributions({
    salesGoal: progress.salesGoal,
    rows: commissionerSalesForMonth({
      rentals: commissionerRentals,
      payments,
      startsOn: monthStart,
      endsOn: today,
    }),
  })

  const ruleTips = buildRuleBasedTips({ progress, trend, topProductNames })
  const cacheKey = `${currentMonth}:${progress.salesGoal}:${progress.mtdSales}:${progress.predictedExpenses}:${pipeline.totalPotential}:${settings.bufferRate}:${settings.useManualGoal}:${settings.manualSalesGoal}`
  const cached = tipCache.get(cacheKey)
  let tips = ruleTips
  let tipsSource: AdminGoalResponse['tipsSource'] = 'rules'

  if (cached && cached.expiresAt > Date.now()) {
    tips = cached.tips
    tipsSource = 'ai'
  }
  else {
    const prompt = [
      `Month ${currentMonth} (Asia/Manila).`,
      `MTD sales ₱${progress.mtdSales}, predicted expenses ₱${progress.predictedExpenses}, sales goal ₱${progress.salesGoal}.`,
      `Remaining to goal ₱${progress.remainingToGoal}, bookings so far ${progress.mtdBookings}, bookings still needed ${progress.bookingsNeededRemaining}.`,
      `Need about ₱${runway.needToday}/day and ₱${runway.needThisWeekend} across remaining weekend days.`,
      `Pipeline still open: pending ₱${pipeline.pending.amount}, awaiting payment ₱${pipeline.awaitingPayment.amount}, unpaid balances ₱${pipeline.unpaidBalance.amount}.`,
      `Avg booking revenue ₱${progress.averageBookingRevenue}.`,
      `Sales trend vs prior month: ${trend.salesChangePercent ?? 'n/a'}%.`,
      `Top kits: ${topProductNames.slice(0, 5).join(', ') || 'none yet'}.`,
      'Give practical tips to hit the sales goal this month for a camera/drone/Starlink rental shop in the Philippines.',
    ].join(' ')

    const aiTips = await requestGoalTipsFromAi(prompt)
    if (aiTips?.length) {
      tips = aiTips
      tipsSource = 'ai'
      tipCache.set(cacheKey, { tips: aiTips, expiresAt: Date.now() + TIP_CACHE_MS })
    }
  }

  return {
    timezone: BUSINESS_TIMEZONE,
    asOf: today,
    progress,
    history: historyTotals.map(row => ({
      month: row.month,
      label: monthLabel(row.month),
      sales: row.sales,
      expenses: row.expenses,
      profit: row.profit,
      bookings: row.bookings,
    })),
    expenseBreakdown: {
      recurringPredicted: expenseBreakdown.recurringPredicted,
      variablePredicted: expenseBreakdown.variablePredicted,
      predictedTotal: expenseBreakdown.predictedTotal,
    },
    trend,
    runway,
    pipeline,
    pushKits,
    paceChart,
    commissionerSplit,
    settings: {
      bufferRate: settings.bufferRate,
      useManualGoal: settings.useManualGoal,
      manualSalesGoal: settings.manualSalesGoal,
    },
    tips,
    tipsSource,
  }
}

export async function saveGoalSettings(event: H3Event, client: Client, input: GoalSettingsInput) {
  const previous = await loadGoalSettings(client)
  await upsertSetting(client, GOAL_SETTING_KEY, input as unknown as Json)
  await recordAudit(event, client, {
    action: 'goal.settings.update',
    entity: 'settings',
    entityId: GOAL_SETTING_KEY,
    previous: previous as unknown as Json,
    next: input as unknown as Json,
  })
  return getAdminGoal(client)
}
