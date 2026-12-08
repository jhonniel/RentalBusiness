import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { calendarDateInZone } from '../../utils/datetime'
import { buildPromoQrStats, normalizePromoQrCode, type PromoQrStats } from '../../utils/promo-qr'
import { AppError, ERROR_CODES } from '../utils/errors'
import { promoQrVisitorKey } from '../utils/promo-qr-visitor'
import { getSupabaseAdminClient } from '../utils/supabase'
import {
  findPromoQrVisitTarget,
  insertPromoQrVisit,
  loadPromoQrDrawStats,
  loadPromoQrVisitStats,
} from '../repositories/promo-qr-stats.repository'

type Client = SupabaseClient<Database>

/**
 * Counts one visit to a promotion page. A visitor counts once per promotion per day (Asia/Manila).
 * A disabled promotion is not counted. The answer never says whether the visit was new.
 */
export async function recordPromoQrVisit(code: string, visitorId: string) {
  const admin = getSupabaseAdminClient()
  const promo = await findPromoQrVisitTarget(admin, normalizePromoQrCode(code))
  if (!promo) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (promo.is_active) {
    await insertPromoQrVisit(admin, {
      promoQrId: promo.id,
      visitorKey: promoQrVisitorKey(promo.uuid, visitorId),
      visitDate: calendarDateInZone(),
    })
  }
  return { ok: true }
}

/** Visits and vouchers given for every promotion, in two database calls. Null until the tracking SQL is applied. */
export async function loadPromoQrStats(client: Client): Promise<Map<string, PromoQrStats> | null> {
  const [visits, draws] = await Promise.all([
    loadPromoQrVisitStats(client),
    loadPromoQrDrawStats(client),
  ])
  return visits && draws ? buildPromoQrStats(visits, draws) : null
}
