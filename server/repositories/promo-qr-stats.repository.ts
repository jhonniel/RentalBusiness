import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PromoQrDrawStatRow, PromoQrVisitStatRow } from '../../utils/promo-qr'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

/** The part of a promotion a visit needs. `id` is internal and never leaves the server. */
export interface PromoQrVisitTarget {
  id: number
  uuid: string
  is_active: boolean
}

function isMissingTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

/** The tracking SQL (20261208120000_promo_qr_stats.sql) has not been pasted yet. */
function isMissingFunction(error: { code?: string, message?: string } | null) {
  return error?.code === 'PGRST202'
    || error?.code === '42883'
    || Boolean(error?.message?.includes('Could not find the function'))
}

function untyped(client: Client) {
  return client as unknown as SupabaseClient
}

/** Lookup by the code printed in the QR. Null when the code or the table does not exist. */
export async function findPromoQrVisitTarget(client: Client, code: string): Promise<PromoQrVisitTarget | null> {
  const { data, error } = await untyped(client)
    .from('promo_qr_codes')
    .select('id, uuid, is_active')
    .eq('code', code)
    .maybeSingle()
  if (isMissingTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load that promotion.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data as unknown as PromoQrVisitTarget | null) ?? null
}

/**
 * Records one visit. Returns false when this visitor was already counted today,
 * or when the tracking table has not been created yet.
 */
export async function insertPromoQrVisit(client: Client, values: {
  promoQrId: number
  visitorKey: string
  visitDate: string
}) {
  const { error } = await untyped(client).from('promo_qr_visits').insert({
    promo_qr_id: values.promoQrId,
    visitor_key: values.visitorKey,
    visit_date: values.visitDate,
  })
  if (error?.code === '23505' || isMissingTable(error)) {
    return false
  }
  if (error) {
    throw new AppError('We could not record that visit.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return true
}

/** Visits per promotion, counted by the database. Null until the tracking SQL is applied. */
export async function loadPromoQrVisitStats(client: Client): Promise<PromoQrVisitStatRow[] | null> {
  const { data, error } = await untyped(client).rpc('promo_qr_visit_stats')
  if (isMissingFunction(error) || isMissingTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load the promotion visits.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as PromoQrVisitStatRow[]
}

/** Vouchers handed out per promotion and voucher, counted by the database. Null until the tracking SQL is applied. */
export async function loadPromoQrDrawStats(client: Client): Promise<PromoQrDrawStatRow[] | null> {
  const { data, error } = await untyped(client).rpc('promo_qr_draw_stats')
  if (isMissingFunction(error) || isMissingTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load the vouchers given.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as PromoQrDrawStatRow[]
}
