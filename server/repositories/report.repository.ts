import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export async function listReportPayments(client: Client) {
  const { data, error } = await client
    .from('payment_transactions')
    .select('uuid, amount, currency, status, payment_method, paid_at, created_at, metadata, rental_requests ( uuid, code, status, starts_on, ends_on, total_amount, deposit_amount, archived_at, payment_transactions ( amount, status, paid_at, created_at, metadata ) )')
    .in('status', ['paid', 'refunded'])
    .order('paid_at', { ascending: false })

  if (error) {
    throw new AppError('We could not load sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportExpenses(client: Client, startsOn: string, endsOn: string) {
  const { data, error } = await client
    .from('expenses')
    .select('uuid, name, category, vendor, reference, description, amount, status, incurred_on, rental_id')
    .gte('incurred_on', startsOn)
    .lte('incurred_on', endsOn)
    .order('incurred_on', { ascending: false })

  if (error) {
    throw new AppError('We could not load expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportSaleExpenses(client: Client) {
  const { data, error } = await client
    .from('expenses')
    .select('uuid, name, category, vendor, reference, description, amount, status, incurred_on, rental_id')
    .order('incurred_on', { ascending: false })

  if (error) {
    throw new AppError('We could not load expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportRentals(client: Client, startsOn: string, endsOn: string) {
  const { data, error } = await client
    .from('rental_requests')
    .select('uuid, code, status, starts_on, ends_on, total_amount, profiles!rental_requests_customer_id_fkey ( first_name, last_name ), payment_transactions ( amount, status, metadata )')
    .lte('starts_on', endsOn)
    .gte('ends_on', startsOn)
    .order('starts_on', { ascending: false })

  if (error) {
    throw new AppError('We could not load rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportBookings(client: Client, startsOn: string, endsOn: string) {
  const select = 'id, uuid, status, starts_on, ends_on, billing_unit, total_amount, discount_amount, wallet_amount, rental_items ( quantity, line_total, products ( name ) )'
  const { data, error } = await client
    .from('rental_requests')
    .select(select)
    .gte('starts_on', startsOn)
    .lte('starts_on', endsOn)
    .neq('status', 'draft')
    .limit(5000)

  if (error && (error.code === 'PGRST204' || error.message?.includes('wallet_amount'))) {
    const fallback = await client
      .from('rental_requests')
      .select('id, uuid, status, starts_on, ends_on, billing_unit, total_amount, discount_amount, rental_items ( quantity, line_total, products ( name ) )')
      .gte('starts_on', startsOn)
      .lte('starts_on', endsOn)
      .neq('status', 'draft')
      .limit(5000)
    if (fallback.error) {
      throw new AppError('We could not load bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: fallback.error })
    }
    return fallback.data ?? []
  }

  if (error) {
    throw new AppError('We could not load bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportCancelHistory(client: Client) {
  const { data, error } = await client
    .from('rental_status_history')
    .select('created_at, note, to_status, rental_requests ( uuid, code, status, starts_on, ends_on, total_amount, profiles!rental_requests_customer_id_fkey ( first_name, last_name ), payment_transactions ( amount, status, metadata ) )')
    .in('to_status', ['cancelled', 'rejected'])
    .order('created_at', { ascending: false })
    .limit(5000)

  if (error) {
    throw new AppError('We could not load cancelled bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

function isMissingTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

const LATE_FEE_RENTAL_SELECT = 'uuid, code, status, return_at, billing_unit, rental_items ( quantity, daily_price, billing_unit, products ( late_fee, hourly_late_fee ) )'

export async function listReportLateFees(client: Client) {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('rental_late_fees')
    .select(`uuid, fee_type, custom_amount, stopped_at, paid_amount, paid_at, voided_at, void_reason, rental_requests ( ${LATE_FEE_RENTAL_SELECT} )`)
    .order('voided_at', { ascending: false })
    .limit(5000)

  if (error) {
    if (isMissingTable(error)) {
      return []
    }
    throw new AppError('We could not load late fees.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportLateRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(LATE_FEE_RENTAL_SELECT)
    .in('status', ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue'])
    .lt('return_at', new Date().toISOString())
    .limit(5000)

  if (error) {
    throw new AppError('We could not load late rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportProducts(client: Client) {
  const { data, error } = await client
    .from('products')
    .select('uuid, name, sku, status, quantity, damaged_quantity, maintenance_quantity, lost_quantity, replacement_value')
    .neq('status', 'archived')
    .order('name')

  if (error) {
    throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listReportUtilizationItems(client: Client) {
  const { data, error } = await client
    .from('rental_items')
    .select(`
      quantity,
      rental_requests ( status, starts_on, ends_on ),
      products ( uuid, name, sku, status, quantity, damaged_quantity, maintenance_quantity, lost_quantity, replacement_value )
    `)

  if (error) {
    throw new AppError('We could not load utilization.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}
