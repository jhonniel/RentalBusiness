import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminAnalytics } from '../../types/analytics'
import type { RentalStatus } from '../../utils/constants'
import { BUSINESS_TIMEZONE } from '../../utils/constants'
import {
  addonUtilizationSnapshot,
  buildKpis,
  commissionerRanks,
  dashboardOpenMoney,
  dashboardTodayOps,
  kitUtilizationSnapshot,
  lastCalendarDays,
  monthStart,
  promoSaleComparison,
  rentalsByStatus,
  salesByDay,
  topRentedProducts,
  type PromoSaleBookingRow,
} from '../../utils/analytics'
import { calendarDateInZone } from '../../utils/datetime'
import {
  countCustomerProfiles,
  listAnalyticsAddonItems,
  listAnalyticsAddons,
  listAnalyticsExpenses,
  listAnalyticsPayments,
  listAnalyticsRecurringExpenses,
  listAnalyticsProducts,
  listAnalyticsCommissions,
  listAnalyticsRentalItems,
  listAnalyticsRentals,
  listOpenMoneyRentals,
  listPromoSaleRentals,
} from '../repositories/analytics.repository'
import { listExtensionAmountsByRentalIds } from '../repositories/rental-extension.repository'

type Client = SupabaseClient<Database>

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

function paymentRows(value: unknown) {
  if (Array.isArray(value)) {
    return value
  }
  return value ? [value] : []
}

export async function getAdminAnalytics(client: Client): Promise<AdminAnalytics> {
  const today = calendarDateInZone()
  const monthStartsOn = monthStart(today)

  const [payments, rentals, expenses, recurringExpenses, products, items, commissions, customerCount, openMoneyRentals, promoRentals, addons, addonItems] = await Promise.all([
    listAnalyticsPayments(client),
    listAnalyticsRentals(client),
    listAnalyticsExpenses(client),
    listAnalyticsRecurringExpenses(client),
    listAnalyticsProducts(client),
    listAnalyticsRentalItems(client),
    listAnalyticsCommissions(client),
    countCustomerProfiles(client),
    listOpenMoneyRentals(client),
    listPromoSaleRentals(client, monthStartsOn, today).catch(() => []),
    listAnalyticsAddons(client).catch(() => []),
    listAnalyticsAddonItems(client).catch(() => []),
  ])

  const now = new Date()
  const days = lastCalendarDays(14, today)
  const itemRows = items.flatMap((item) => {
    const product = first(item.products)
    const rental = first(item.rental_requests)
    if (!product || !rental) {
      return []
    }

    return [{
      quantity: item.quantity,
      rentalStatus: rental.status as RentalStatus,
      product,
      rentalUuid: rental.uuid,
      bookedOnSale: (item as { booked_on_sale?: boolean | null }).booked_on_sale === true,
      lineTotal: Number((item as { line_total?: number | string | null }).line_total ?? 0),
      startsOn: rental.starts_on,
      endsOn: rental.ends_on,
      pickupAt: rental.pickup_at,
      returnAt: rental.return_at,
    }]
  })
  const topProducts = topRentedProducts(itemRows)

  const extensionIds = [...new Set([
    ...openMoneyRentals.map(row => row.id),
    ...promoRentals.map(row => row.id),
  ])]
  const extensions = await listExtensionAmountsByRentalIds(client, extensionIds).catch(() => [])
  const extensionsFor = (rentalId: number) => extensions
    .filter(extension => extension.rental_id === rentalId)
    .map(extension => ({
      uuid: extension.uuid,
      added_amount: extension.added_amount,
      created_at: extension.created_at,
      cancelled_at: extension.cancelled_at ?? null,
    }))

  const openMoney = dashboardOpenMoney(
    openMoneyRentals.map(row => ({
      status: row.status,
      totalAmount: Number(row.total_amount) || 0,
      depositAmount: Number(row.deposit_amount) || 0,
      payments: paymentRows(row.payment_transactions),
      extensions: extensionsFor(row.id),
      archivedAt: 'archived_at' in row ? (row.archived_at as string | null) : null,
    })),
  )

  const promoBookings: PromoSaleBookingRow[] = promoRentals.map((row) => {
    const lines = Array.isArray(row.rental_items)
      ? row.rental_items
      : row.rental_items
        ? [row.rental_items]
        : []
    const bookedOnSale = lines.some(line => (line as { booked_on_sale?: boolean | null }).booked_on_sale === true)
    return {
      uuid: row.uuid,
      status: row.status,
      startsOn: row.starts_on,
      bookedOnSale,
      totalAmount: Number(row.total_amount) || 0,
      depositAmount: Number(row.deposit_amount) || 0,
      commissionAmount: row.commissioner_id ? Number(row.commission_amount) || 0 : 0,
      payments: paymentRows(row.payment_transactions),
      extensions: extensionsFor(row.id),
    }
  })

  return {
    kpis: buildKpis({
      payments,
      rentals,
      expenses,
      products,
      customerCount,
      today,
      now,
    }),
    salesByDay: salesByDay(payments, days, expenses),
    rentalsByStatus: rentalsByStatus(rentals),
    topProducts,
    commissionerRanks: commissionerRanks(commissions.flatMap((row) => {
      const commissioner = first(row.commissioner)
      if (!commissioner) {
        return []
      }

      return [{
        commissionAmount: Number(row.commission_amount),
        status: row.status as RentalStatus,
        commissioner: {
          uuid: commissioner.uuid,
          firstName: commissioner.first_name,
          lastName: commissioner.last_name,
        },
      }]
    })),
    recentExpenses: expenses.slice(0, 8).map(expense => ({
      uuid: expense.uuid,
      name: expense.name,
      amount: Number(expense.amount),
      status: expense.status,
      incurredOn: expense.incurred_on,
    })),
    recurringExpenses: recurringExpenses.map(expense => ({
      uuid: expense.uuid,
      name: expense.name,
      amount: Number(expense.amount),
      status: expense.status,
      nextOccurrenceOn: expense.next_occurrence_on,
    })),
    promoSale: promoSaleComparison(promoBookings, monthStartsOn, today),
    todayOps: dashboardTodayOps(rentals, today),
    openMoney,
    kitUtilization: kitUtilizationSnapshot(products, itemRows, now, today, 7),
    addonUtilization: addonUtilizationSnapshot(
      addons,
      addonItems.flatMap((item) => {
        const rental = first(item.rental_requests)
        const addon = first((item as { addons?: { uuid: string, name: string } | { uuid: string, name: string }[] | null }).addons)
        if (!rental) {
          return []
        }
        return [{
          quantity: item.quantity,
          rentalStatus: rental.status as RentalStatus,
          startsOn: rental.starts_on,
          endsOn: rental.ends_on,
          pickupAt: rental.pickup_at,
          returnAt: rental.return_at,
          addon: addon ? { uuid: addon.uuid, name: addon.name } : undefined,
        }]
      }),
      now,
      today,
      7,
    ),
    timezone: BUSINESS_TIMEZONE,
    asOf: today,
  }
}
