import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminReport, ReportType } from '../../types/report'
import type { ReportQuery } from '../../utils/report-validation'
import { calendarDateInZone } from '../../utils/datetime'
import { monthStart, saleReportExpenses, salesDelta } from '../../utils/analytics'
import {
  bookingCountTrend,
  bookingStats,
  cancelReportStats,
  commissionsByCommissioner,
  expensesByCategory,
  expensesByVendor,
  commissionStatusTotals,
  expenseStatusTotals,
  financeSummary,
  lateFeeReportSummary,
  previousReportRange,
  rentalReportSummary,
  reportBucketFor,
  reportFilename,
  reportMeta,
  salesAdjustmentTotals,
  salesByMethod,
  overviewCommissionRows,
  toCommissionRows,
  toExpenseRows,
  toInventoryRows,
  toActualMonths,
  toActualTrend,
  toLateFeeRows,
  toMonthGroups,
  toProfitRows,
  toRentalRows,
  toReportCsv,
  toDailySalesRows,
  toSalesRows,
  toTrendPoints,
  toUtilizationRows,
  unclaimedCommissionTrend,
  unsavedLateFeeRows,
  withRentalCancels,
} from '../../utils/report'
import type { ReportCancelRow, ReportLateFeeRental, ReportLateFeeRow, ReportRentalRow } from '../../utils/report'
import { recordAudit } from '../utils/audit'
import {
  listReportBookings,
  listReportCancelHistory,
  listReportExpenses,
  listReportLateFees,
  listReportLateRentals,
  listReportPayments,
  listReportSaleExpenses,
  listReportProducts,
  listReportRentals,
  listReportUtilizationItems,
} from '../repositories/report.repository'
import { attachCommissionSaleContext } from './commission-sale.service'

type Client = SupabaseClient<Database>

async function allSaleExpenses(client: Client) {
  return attachCommissionSaleContext(client, await listReportSaleExpenses(client))
}

async function salePayments(client: Client) {
  return listReportPayments(client)
}

async function saleExpenses(client: Client, startsOn: string, endsOn: string) {
  return saleReportExpenses(await allSaleExpenses(client), startsOn, endsOn)
}

function lateFeeRowsFor(lateFees: unknown[], lateRentals: unknown[], startsOn: string, endsOn: string) {
  const stored = lateFees as ReportLateFeeRow[]
  const storedUuids = new Set(stored.flatMap((row) => {
    const rental = Array.isArray(row.rental_requests) ? row.rental_requests[0] : row.rental_requests
    return rental?.uuid ? [rental.uuid] : []
  }))
  return toLateFeeRows([
    ...stored,
    ...unsavedLateFeeRows(lateRentals as ReportLateFeeRental[], storedUuids),
  ], startsOn, endsOn)
}

function range(query: ReportQuery) {
  const today = calendarDateInZone()
  return {
    startsOn: query.startsOn || monthStart(today),
    endsOn: query.endsOn || today,
  }
}

export async function getAdminReport(client: Client, type: ReportType, query: ReportQuery): Promise<AdminReport> {
  const { startsOn, endsOn } = range(query)
  const meta = reportMeta(type, startsOn, endsOn)
  const bucket = reportBucketFor(startsOn, endsOn)

  if (type === 'overview') {
    const previousRange = previousReportRange(startsOn, endsOn)
    const [payments, everyExpense, commissionExpenses, bookings, previousBookings, cancels, lateFees, lateRentals] = await Promise.all([
      salePayments(client),
      allSaleExpenses(client),
      listReportSaleExpenses(client),
      listReportBookings(client, startsOn, endsOn),
      listReportBookings(client, previousRange.startsOn, previousRange.endsOn),
      listReportCancelHistory(client),
      listReportLateFees(client),
      listReportLateRentals(client),
    ])
    const sales = toSalesRows(payments, startsOn, endsOn)
    const dailySales = toDailySalesRows(payments, startsOn, endsOn)
    const expenseRows = toExpenseRows(saleReportExpenses(everyExpense, startsOn, endsOn), startsOn, endsOn)
    const finance = financeSummary(dailySales, expenseRows)
    const previousFinance = financeSummary([], toExpenseRows(
      saleReportExpenses(everyExpense, previousRange.startsOn, previousRange.endsOn),
      previousRange.startsOn,
      previousRange.endsOn,
    ))
    const compare = (current: number, previous: number) => ({
      ...previousRange,
      previous,
      delta: salesDelta(current, previous),
    })
    const commissionRows = overviewCommissionRows(commissionExpenses, bookings, startsOn, endsOn)
    const stats = bookingStats(bookings, startsOn, endsOn)
    const previousStats = bookingStats(previousBookings, previousRange.startsOn, previousRange.endsOn)
    const cancelStats = cancelReportStats(bookings, cancels as unknown as ReportCancelRow[], startsOn, endsOn)
    const lateFeeRows = lateFeeRowsFor(lateFees, lateRentals, startsOn, endsOn)
    const lateFeeTotals = lateFeeReportSummary(lateFeeRows)
    const adjustments = salesAdjustmentTotals(sales)
    const trend = toActualTrend(toTrendPoints(dailySales, expenseRows, startsOn, endsOn, bucket))
    return {
      ...meta,
      type,
      summary: {
        ...finance,
        expensesComparison: compare(finance.otherExpenses, previousFinance.otherExpenses),
        commissionsComparison: compare(finance.commissions, previousFinance.commissions),
        paidCount: sales.length,
        bookings: stats.bookings,
        bookingsComparison: compare(stats.bookings, previousStats.bookings),
        bookedDays: stats.bookedDays,
        bookedDaysComparison: compare(stats.bookedDays, previousStats.bookedDays),
        bookedValue: stats.bookedValue,
        bookedValueComparison: compare(stats.bookedValue, previousStats.bookedValue),
        averageBooking: stats.averageBooking,
        averageBookingComparison: compare(stats.averageBooking, previousStats.averageBooking),
        unclaimedCommissions: commissionRows.filter(row => row.status === 'unclaimed').reduce((sum, row) => sum + row.amount, 0),
        collectedCommissions: commissionRows.filter(row => row.status === 'collected').reduce((sum, row) => sum + row.amount, 0),
        canceledBookings: cancelStats.canceledBookings,
        canceledValue: cancelStats.canceledValue,
        rejectedBookings: cancelStats.rejectedBookings,
        refunds: adjustments.refunds,
        lateFeesPaid: lateFeeTotals.paid,
        lateFeesVoided: lateFeeTotals.voided,
        discounts: stats.discounts,
      },
      charts: {
        bucket,
        trend,
        expensesByCategory: expensesByCategory(expenseRows),
        salesByMethod: salesByMethod(sales),
        commissionsByCommissioner: commissionsByCommissioner(commissionRows),
        topEquipment: stats.topEquipment,
        rentalsByStatus: stats.rentalsByStatus,
        bookingsTrend: bookingCountTrend(bookings, startsOn, endsOn, bucket),
        unclaimedTrend: unclaimedCommissionTrend(commissionRows, startsOn, endsOn, bucket),
      },
      months: toActualMonths(toMonthGroups(dailySales, expenseRows, startsOn, endsOn)),
      rows: trend,
    }
  }

  if (type === 'sales') {
    const [payments, expenses] = await Promise.all([
      salePayments(client),
      saleExpenses(client, startsOn, endsOn),
    ])
    const rows = toSalesRows(payments, startsOn, endsOn)
    const dailySales = toDailySalesRows(payments, startsOn, endsOn)
    const commissionRows = toExpenseRows(expenses, startsOn, endsOn).filter(row => row.category === 'commission')
    const totals = financeSummary(dailySales, commissionRows)
    const total = Math.round((totals.sales - totals.commissions) * 100) / 100
    return {
      ...meta,
      type,
      summary: {
        count: rows.length,
        total,
        average: rows.length ? Math.round((total / rows.length) * 100) / 100 : 0,
        paid: Math.round(rows.reduce((sum, row) => sum + (row.paidAmount ?? row.amount), 0) * 100) / 100,
        depositsHeld: Math.round(rows.reduce((sum, row) => sum + (row.depositHeld ?? 0), 0) * 100) / 100,
        commissions: totals.commissions,
        ...salesAdjustmentTotals(rows),
      },
      charts: {
        bucket,
        trend: toTrendPoints(dailySales, commissionRows, startsOn, endsOn, bucket).map(point => ({
          ...point,
          sales: Math.round((point.sales - point.commissions) * 100) / 100,
        })),
        salesByMethod: salesByMethod(rows),
      },
      rows,
    }
  }

  if (type === 'expenses') {
    const rows = toExpenseRows(await listReportExpenses(client, startsOn, endsOn), startsOn, endsOn)
    const totals = financeSummary([], rows)
    return {
      ...meta,
      type,
      summary: {
        count: rows.length,
        total: totals.expenses,
        commissions: totals.commissions,
        otherExpenses: totals.otherExpenses,
        ...commissionStatusTotals(rows),
        ...expenseStatusTotals(rows),
      },
      charts: {
        bucket,
        trend: toTrendPoints([], rows, startsOn, endsOn, bucket),
        expensesByCategory: expensesByCategory(rows),
        expensesByVendor: expensesByVendor(rows),
      },
      rows,
    }
  }

  if (type === 'commissions') {
    const rows = toCommissionRows(toExpenseRows(await listReportExpenses(client, startsOn, endsOn), startsOn, endsOn))
    const unclaimed = rows.filter(row => row.status === 'unclaimed').reduce((sum, row) => sum + row.amount, 0)
    const collected = rows.filter(row => row.status === 'collected').reduce((sum, row) => sum + row.amount, 0)
    return {
      ...meta,
      type,
      summary: { count: rows.length, total: unclaimed + collected, unclaimed, collected },
      charts: {
        bucket,
        commissionsByCommissioner: commissionsByCommissioner(rows),
      },
      rows,
    }
  }

  if (type === 'profit') {
    const [payments, expenses] = await Promise.all([
      salePayments(client),
      saleExpenses(client, startsOn, endsOn),
    ])
    const dailySales = toDailySalesRows(payments, startsOn, endsOn)
    const expenseRows = toExpenseRows(expenses, startsOn, endsOn)
    return {
      ...meta,
      type,
      summary: financeSummary(dailySales, expenseRows),
      charts: {
        bucket,
        trend: toActualTrend(toTrendPoints(dailySales, expenseRows, startsOn, endsOn, bucket)),
      },
      months: toActualMonths(toMonthGroups(dailySales, expenseRows, startsOn, endsOn)),
      rows: toProfitRows(dailySales, expenseRows, startsOn, endsOn),
    }
  }

  if (type === 'rentals') {
    const [rentals, cancels] = await Promise.all([
      listReportRentals(client, startsOn, endsOn),
      listReportCancelHistory(client),
    ])
    const rows = toRentalRows(
      withRentalCancels(rentals as unknown as ReportRentalRow[], cancels as unknown as ReportCancelRow[], startsOn, endsOn),
      startsOn,
      endsOn,
    )
    return {
      ...meta,
      type,
      summary: rentalReportSummary(rows),
      rows,
    }
  }

  if (type === 'late-fees') {
    const [lateFees, lateRentals] = await Promise.all([
      listReportLateFees(client),
      listReportLateRentals(client),
    ])
    const rows = lateFeeRowsFor(lateFees, lateRentals, startsOn, endsOn)
    return {
      ...meta,
      type,
      summary: lateFeeReportSummary(rows),
      rows,
    }
  }

  if (type === 'inventory') {
    const rows = toInventoryRows(await listReportProducts(client))
    return {
      ...meta,
      type,
      summary: {
        count: rows.length,
        inventoryValue: rows.reduce((sum, row) => sum + row.inventoryValue, 0),
        rentableUnits: rows.reduce((sum, row) => sum + row.rentable, 0),
      },
      rows,
    }
  }

  const [products, items] = await Promise.all([
    listReportProducts(client),
    listReportUtilizationItems(client),
  ])
  const rows = toUtilizationRows(products, items, startsOn, endsOn)
  const bookedUnitDays = rows.reduce((sum, row) => sum + row.bookedUnitDays, 0)
  const capacityUnitDays = rows.reduce((sum, row) => sum + row.capacityUnitDays, 0)
  return {
    ...meta,
    type: 'utilization',
    summary: {
      bookedUnitDays,
      capacityUnitDays,
      utilization: capacityUnitDays === 0 ? 0 : Number((bookedUnitDays / capacityUnitDays).toFixed(4)),
    },
    rows,
  }
}

export async function exportAdminReport(
  event: H3Event,
  client: Client,
  type: ReportType,
  query: ReportQuery,
) {
  const report = await getAdminReport(client, type, query)
  const filename = reportFilename(report.type, report.startsOn, report.endsOn)
  setHeader(event, 'content-type', 'text/csv; charset=utf-8')
  setHeader(event, 'content-disposition', `attachment; filename="${filename}"`)
  await recordAudit(event, client, {
    action: 'report.export',
    entity: 'reports',
    entityId: report.type,
    next: { startsOn: report.startsOn, endsOn: report.endsOn, format: 'csv' },
  })
  return toReportCsv(report)
}
