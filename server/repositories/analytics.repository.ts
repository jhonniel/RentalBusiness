import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export async function listAnalyticsPayments(client: Client) {
  const { data, error } = await client
    .from('payment_transactions')
    .select('amount, status, paid_at, metadata, rental_id')
    .in('status', ['paid', 'refunded'])

  if (error) {
    throw new AppError('We could not load sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select('status, starts_on, ends_on, pickup_at, return_at')

  if (error) {
    throw new AppError('We could not load rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsExpenses(client: Client) {
  const { data, error } = await client
    .from('expenses')
    .select('uuid, name, category, amount, status, incurred_on, rental_id')
    .order('incurred_on', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) {
    throw new AppError('We could not load expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRecurringExpenses(client: Client) {
  const { data, error } = await client
    .from('recurring_expenses')
    .select('uuid, name, amount, status, next_occurrence_on')
    .eq('status', 'active')
    .order('next_occurrence_on', { ascending: true })

  if (error) {
    throw new AppError('We could not load recurring expenses.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsProducts(client: Client) {
  const { data, error } = await client
    .from('products')
    .select('quantity, replacement_value')
    .neq('status', 'archived')

  if (error) {
    throw new AppError('We could not load inventory value.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsRentalItems(client: Client) {
  const { data, error } = await client
    .from('rental_items')
    .select(`
      quantity,
      rental_requests ( status ),
      products ( uuid, slug, name, sku )
    `)

  if (error) {
    throw new AppError('We could not load product rentals.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Open bookings that can still convert into month sales. */
export async function listGoalPipelineRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      id,
      uuid,
      code,
      status,
      total_amount,
      deposit_amount,
      starts_on,
      payment_transactions ( amount, status, paid_at, created_at, metadata )
    `)
    .in('status', ['pending', 'awaiting_payment', 'paid'])
    .order('created_at', { ascending: false })
    .limit(80)

  if (error) {
    throw new AppError('We could not load the sales pipeline.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listAnalyticsCommissions(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      commission_amount,
      status,
      commissioner:profiles!rental_requests_commissioner_id_fkey ( uuid, first_name, last_name )
    `)
    .not('commissioner_id', 'is', null)
    .gt('commission_amount', 0)

  if (error) {
    throw new AppError('We could not load commissioner commissions.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

/** Rentals with a commissioner, for attributing MTD sales toward the goal. */
export async function listGoalCommissionerRentals(client: Client) {
  const { data, error } = await client
    .from('rental_requests')
    .select(`
      id,
      status,
      commissioner:profiles!rental_requests_commissioner_id_fkey ( uuid, first_name, last_name )
    `)
    .not('commissioner_id', 'is', null)

  if (error) {
    throw new AppError('We could not load commissioner bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function countCustomerProfiles(client: Client) {
  const { count, error } = await client
    .from('profiles')
    .select('uuid', { count: 'exact', head: true })
    .eq('role', 'customer')

  if (error) {
    throw new AppError('We could not count customers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}
