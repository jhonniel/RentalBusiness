import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import {
  applyCommissionerShopSales,
  commissionerShopSale,
  withoutCommissionerPriceCommissions,
  type CommissionerSaleBooking,
} from '../../utils/commissioner-sales'
import { listCommissionerSaleBookings } from '../repositories/analytics.repository'

type Client = SupabaseClient<Database>

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

function rowsOf<T>(value: T[] | T | null | undefined): T[] {
  if (!value) {
    return []
  }
  return Array.isArray(value) ? value : [value]
}

export interface CommissionerSaleContext {
  shopSaleById: Map<number, number>
  shopSaleByUuid: Map<string, number>
  rentalIds: Set<number>
}

export function commissionerSaleBookingFromRow(row: Record<string, unknown>): CommissionerSaleBooking {
  const items = rowsOf(row.rental_items as Array<Record<string, unknown>> | Record<string, unknown> | null)
  return {
    commissionerId: row.commissioner_id == null ? null : Number(row.commissioner_id),
    hostedListing: row.hosted_listing === true,
    hostedFloorDaily: row.hosted_floor_daily == null ? null : Number(row.hosted_floor_daily),
    billingUnit: typeof row.billing_unit === 'string' ? row.billing_unit : 'day',
    startsOn: String(row.starts_on ?? ''),
    endsOn: String(row.ends_on ?? ''),
    totalAmount: Number(row.total_amount ?? 0) || 0,
    discountAmount: Number(row.discount_amount ?? 0) || 0,
    walletAmount: Number(row.wallet_amount ?? 0) || 0,
    items: items.map((item) => {
      const product = first(item.products as { commissioner_daily_price?: number | null } | Array<{ commissioner_daily_price?: number | null }> | null)
      return {
        quantity: Number(item.quantity ?? 1) || 1,
        dailyPrice: Number(item.daily_price ?? 0) || 0,
        lineTotal: Number(item.line_total ?? 0) || 0,
        billingUnit: typeof item.billing_unit === 'string' ? item.billing_unit : 'day',
        commissionerDailyPrice: Number(product?.commissioner_daily_price ?? 0) || 0,
      }
    }),
    addonTotal: rowsOf(row.rental_addon_items as Array<{ line_total?: number | string | null }> | { line_total?: number | string | null } | null)
      .reduce((sum, addon) => sum + (Number(addon.line_total ?? 0) || 0), 0),
  }
}

export async function loadCommissionerSaleContext(client: Client): Promise<CommissionerSaleContext> {
  const rows = await listCommissionerSaleBookings(client).catch(() => [])
  const shopSaleById = new Map<number, number>()
  const shopSaleByUuid = new Map<string, number>()
  const rentalIds = new Set<number>()

  for (const row of rows) {
    const record = row as unknown as Record<string, unknown>
    const id = Number(record.id)
    const uuid = String(record.uuid ?? '')
    const shopSale = commissionerShopSale(commissionerSaleBookingFromRow(record))
    if (!Number.isFinite(id) || shopSale == null) {
      continue
    }
    shopSaleById.set(id, shopSale)
    rentalIds.add(id)
    if (uuid) {
      shopSaleByUuid.set(uuid, shopSale)
    }
  }

  return { shopSaleById, shopSaleByUuid, rentalIds }
}

export async function paymentsWithCommissionerSales<T extends {
  amount: number | string
  status: string
  metadata?: unknown
  paid_at?: string | null
  created_at?: string | null
  rental_id?: number | null
  shopSaleEffect?: number
}>(client: Client, payments: T[]) {
  const context = await loadCommissionerSaleContext(client)
  return {
    context,
    payments: applyCommissionerShopSales(payments, context.shopSaleById),
  }
}

export function expensesWithoutCommissionerPriceSales<T extends {
  category?: string | null
  rental_id?: number | null
}>(expenses: T[], context: CommissionerSaleContext) {
  return withoutCommissionerPriceCommissions(expenses, context.rentalIds)
}

function reportRentalUuid(payment: { rental_requests?: { uuid?: string } | Array<{ uuid?: string }> | null }) {
  const rental = Array.isArray(payment.rental_requests) ? payment.rental_requests[0] : payment.rental_requests
  return rental?.uuid ?? null
}

export async function reportPaymentsWithCommissionerSales<T extends {
  amount: number | string
  status: string
  metadata?: unknown
  paid_at?: string | null
  created_at?: string | null
  shopSaleEffect?: number
  rental_requests?: { uuid?: string } | Array<{ uuid?: string }> | null
}>(client: Client, payments: T[]) {
  const context = await loadCommissionerSaleContext(client)
  return {
    context,
    payments: applyCommissionerShopSales(payments, context.shopSaleByUuid, reportRentalUuid),
  }
}

export async function shopSaleForRentalUuid(client: Client, uuid: string) {
  const context = await loadCommissionerSaleContext(client)
  return context.shopSaleByUuid.get(uuid) ?? null
}

export async function attachShopCommissionerPrices(client: Client, rental: {
  uuid: string
  items: Array<{ product: { commissionerDailyPrice?: number | null } }>
}) {
  const rows = await listCommissionerSaleBookings(client).catch(() => [])
  const row = rows.find(item => String(item.uuid ?? '') === rental.uuid)
  if (!row) {
    return rental
  }
  const booking = commissionerSaleBookingFromRow(row)
  rental.items.forEach((item, index) => {
    const price = booking.hostedFloorDaily && booking.hostedFloorDaily > 0
      ? booking.hostedFloorDaily
      : booking.items[index]?.commissionerDailyPrice ?? 0
    item.product.commissionerDailyPrice = price > 0 ? price : null
  })
  return rental
}
