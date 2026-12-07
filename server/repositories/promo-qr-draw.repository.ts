import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'
import { PROMO_QR_GIVEAWAY_SETUP_MESSAGE, type PromoQrGiveawayVoucherRow } from './promo-qr.repository'

type Client = SupabaseClient<Database>

/** The part of a promotion the giveaway needs. `id` is internal and never leaves the server. */
export interface PromoQrGiveawayRow {
  id: number
  uuid: string
  code: string
  is_active: boolean
  giveaway_pool: unknown
  giveaway_required_link_uuids: string[] | null
}

function isMissingTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function isMissingColumn(error: { code?: string } | null) {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

function draws(client: Client) {
  return (client as unknown as SupabaseClient).from('promo_qr_draws')
}

function failure(message: string, error: { code?: string } | null): never {
  if (isMissingTable(error) || isMissingColumn(error)) {
    throw new AppError(PROMO_QR_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

/** Lookup by the code printed in the QR. Null when the code, the table, or the giveaway columns do not exist. */
export async function findPromoQrGiveawayByCode(client: Client, code: string): Promise<PromoQrGiveawayRow | null> {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('promo_qr_codes')
    .select('id, uuid, code, is_active, giveaway_pool, giveaway_required_link_uuids')
    .eq('code', code)
    .maybeSingle()
  if (isMissingTable(error) || isMissingColumn(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load that promotion.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data as unknown as PromoQrGiveawayRow | null) ?? null
}

/** The voucher this visitor already got from this promotion, if any. */
export async function findPromoQrDrawVoucher(
  client: Client,
  promoQrId: number,
  visitorKey: string,
): Promise<PromoQrGiveawayVoucherRow | null> {
  const { data, error } = await draws(client)
    .select(`
      uuid,
      voucher:vouchers!promo_qr_draws_voucher_id_fkey (
        id, uuid, code, name, discount_type, discount_value, status, ends_on, max_redemptions, redeemed_count
      )
    `)
    .eq('promo_qr_id', promoQrId)
    .eq('visitor_key', visitorKey)
    .maybeSingle()
  if (error) {
    failure('We could not check your voucher.', error)
  }
  const voucher = (data as { voucher?: PromoQrGiveawayVoucherRow | PromoQrGiveawayVoucherRow[] | null } | null)?.voucher
  return (Array.isArray(voucher) ? voucher[0] : voucher) ?? null
}

/**
 * Records the voucher a visitor got. Returns false when this visitor already has one
 * (two requests at the same moment), so the caller can read the first one back.
 */
export async function insertPromoQrDraw(client: Client, values: {
  promoQrId: number
  voucherId: number
  visitorKey: string
}) {
  const { error } = await draws(client).insert({
    promo_qr_id: values.promoQrId,
    voucher_id: values.voucherId,
    visitor_key: values.visitorKey,
  })
  if (error?.code === '23505') {
    return false
  }
  if (error) {
    failure('We could not save your voucher.', error)
  }
  return true
}
