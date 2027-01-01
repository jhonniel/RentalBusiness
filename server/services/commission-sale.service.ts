import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { calendarDateInZone } from '../../utils/datetime'
import { bookingFullyPaid, bookingFullyPaidOn, type BalancePaymentRow } from '../../utils/rental-balance'
import { listAnalyticsRentalStatuses, listApprovedRentalDates, listCompletedRentalDates } from '../repositories/analytics.repository'
import { listExtensionAmountsByRentalIds } from '../repositories/rental-extension.repository'

type Client = SupabaseClient<Database>

export interface CommissionSaleExpense {
  category?: string | null
  rental_id?: number | null
}

function paymentRows(value: unknown): BalancePaymentRow[] {
  const rows = Array.isArray(value) ? value : value ? [value] : []
  return rows.flatMap((row) => {
    if (!row || typeof row !== 'object') {
      return []
    }
    const payment = row as { amount?: number | string, status?: string, paid_at?: string | null, created_at?: string, metadata?: unknown }
    return [{
      amount: payment.amount ?? 0,
      status: payment.status ?? '',
      paid_at: payment.paid_at ?? null,
      created_at: payment.created_at ?? payment.paid_at ?? '',
      metadata: payment.metadata,
    }]
  })
}

/** Attach booking status, full-payment state, and the Manila completion date. Internal rental ids stay on the server. */
export async function attachCommissionSaleContext<T extends CommissionSaleExpense>(
  client: Client,
  expenses: T[],
): Promise<Array<T & { rentalStatus: string | null, completedOn: string | null, confirmedOn: string | null, fullyPaid: boolean, fullyPaidOn: string | null, rentalStartsOn: string | null, rentalEndsOn: string | null }>> {
  const rentalIds = [...new Set(expenses.flatMap(expense => (
    expense.category === 'commission' && expense.rental_id != null ? [expense.rental_id] : []
  )))]

  if (!rentalIds.length) {
    return expenses.map(expense => ({ ...expense, rentalStatus: null, completedOn: null, confirmedOn: null, fullyPaid: false, fullyPaidOn: null, rentalStartsOn: null, rentalEndsOn: null }))
  }

  const [rentals, history, approvals, extensions] = await Promise.all([
    listAnalyticsRentalStatuses(client, rentalIds),
    listCompletedRentalDates(client, rentalIds).catch(() => []),
    listApprovedRentalDates(client, rentalIds).catch(() => []),
    listExtensionAmountsByRentalIds(client, rentalIds).catch(() => []),
  ])
  const rentalById = new Map(rentals.map(row => [row.id, row]))
  const completedOn = new Map<number, string>()
  for (const row of history) {
    if (row.rental_id == null || !row.created_at || completedOn.has(row.rental_id)) {
      continue
    }
    completedOn.set(row.rental_id, calendarDateInZone(row.created_at))
  }
  const confirmedOn = new Map<number, string>()
  for (const row of approvals) {
    if (row.rental_id == null || !row.created_at || confirmedOn.has(row.rental_id)) {
      continue
    }
    confirmedOn.set(row.rental_id, calendarDateInZone(row.created_at))
  }

  return expenses.map((expense) => {
    const rental = expense.rental_id == null ? null : rentalById.get(expense.rental_id) ?? null
    const payments = paymentRows(rental && 'payment_transactions' in rental ? rental.payment_transactions : null)
    const rentalExtensions = extensions
      .filter(extension => extension.rental_id === expense.rental_id)
      .map(extension => ({
        uuid: extension.uuid,
        added_amount: extension.added_amount,
        created_at: extension.created_at,
        cancelled_at: extension.cancelled_at ?? null,
      }))
    const fullyPaid = rental
      ? bookingFullyPaid({
          status: rental.status,
          totalAmount: Number(rental.total_amount) || 0,
          depositAmount: Number(rental.deposit_amount) || 0,
          payments,
          extensions: rentalExtensions,
        })
      : false
    const paidAt = fullyPaid ? bookingFullyPaidOn(payments) : null

    return {
      ...expense,
      rentalStatus: rental?.status ?? null,
      completedOn: expense.rental_id == null ? null : completedOn.get(expense.rental_id) ?? null,
      confirmedOn: expense.rental_id == null ? null : confirmedOn.get(expense.rental_id) ?? null,
      fullyPaid,
      fullyPaidOn: paidAt ? calendarDateInZone(paidAt) : null,
      rentalStartsOn: rental && 'starts_on' in rental ? rental.starts_on : null,
      rentalEndsOn: rental && 'ends_on' in rental ? rental.ends_on : null,
    }
  })
}
