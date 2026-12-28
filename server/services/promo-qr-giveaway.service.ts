import { randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PromoQrGiveawayResult } from '../../types/promo-qr'
import type { PromoQrGiveawayDrawInput } from '../../utils/promo-qr-validation'
import { calendarDateInZone } from '../../utils/datetime'
import {
  PROMO_QR_ENDED_MESSAGE,
  PROMO_QR_GIVEAWAY_EMPTY_MESSAGE,
  PROMO_QR_GIVEAWAY_ENDED_MESSAGE,
  isPromoQrVoucherAvailable,
  normalizePromoQrCode,
  pickPromoQrGiveawayEntry,
  promoQrRequiredLinksOpened,
  readPromoQrGiveawayPool,
  readPromoQrRequiredLinkUuids,
} from '../../utils/promo-qr'
import { toPublicSocialAdVoucher } from '../../utils/social-link'
import { AppError, ERROR_CODES } from '../utils/errors'
import { promoQrVisitorKey as visitorKey } from '../utils/promo-qr-visitor'
import { getSupabaseAdminClient } from '../utils/supabase'
import { assertSharedRateLimit } from './rate-limit.service'
import { listSocialLinks } from '../repositories/social-link.repository'
import { findPromoQrGiveawayVouchers, type PromoQrGiveawayVoucherRow } from '../repositories/promo-qr.repository'
import {
  findPromoQrDrawVoucher,
  findPromoQrGiveawayByCode,
  insertPromoQrDraw,
  type PromoQrGiveawayRow,
} from '../repositories/promo-qr-draw.repository'

type Client = SupabaseClient<Database>

const ROLL_STEPS = 1_000_000

async function requireGiveaway(client: Client, code: string) {
  const promo = await findPromoQrGiveawayByCode(client, normalizePromoQrCode(code))
  if (!promo) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!promo.is_active) {
    throw new AppError(PROMO_QR_ENDED_MESSAGE, 410, ERROR_CODES.NOT_FOUND)
  }
  const pool = readPromoQrGiveawayPool(promo.giveaway_pool)
  if (!pool.length) {
    throw new AppError('This promotion has no voucher giveaway.', 404, ERROR_CODES.NOT_FOUND)
  }
  return { promo, pool }
}

/** The voucher a visitor already holds. It stops showing once the admin disables it. */
function drawn(voucher: PromoQrGiveawayVoucherRow): PromoQrGiveawayResult {
  if (voucher.status !== 'active') {
    return { status: 'unavailable', voucher: null, message: PROMO_QR_GIVEAWAY_ENDED_MESSAGE }
  }
  return { status: 'drawn', voucher: toPublicSocialAdVoucher(voucher) }
}

/** Only buttons that are still shown on Social Media can be required. */
async function requiredLinkUuids(client: Client, promo: PromoQrGiveawayRow) {
  const required = readPromoQrRequiredLinkUuids(promo.giveaway_required_link_uuids)
  if (!required.length) {
    return []
  }
  const links = await listSocialLinks(client, true)
  const active = new Set((links ?? []).map(link => String(link.uuid).toLowerCase()))
  return required.filter(uuid => active.has(uuid))
}

/** Does this visitor already have a voucher from this promotion? Never draws one. */
export async function getPromoQrGiveawayState(code: string, visitorId: string): Promise<PromoQrGiveawayResult> {
  const admin = getSupabaseAdminClient()
  const { promo } = await requireGiveaway(admin, code)
  const existing = await findPromoQrDrawVoucher(admin, promo.id, visitorKey(promo.uuid, visitorId))
  return existing ? drawn(existing) : { status: 'none', voucher: null }
}

/**
 * Gives the visitor one voucher from the giveaway, picked at random by the admin's chances.
 * A visitor who already has one gets the same voucher back. The voucher code is only sent
 * from here, after the "follow us" buttons were opened.
 */
export async function drawPromoQrGiveaway(code: string, input: PromoQrGiveawayDrawInput, ip?: string): Promise<PromoQrGiveawayResult> {
  const admin = getSupabaseAdminClient()
  const { promo, pool } = await requireGiveaway(admin, code)
  const key = visitorKey(promo.uuid, input.visitorId)

  const existing = await findPromoQrDrawVoucher(admin, promo.id, key)
  if (existing) {
    return drawn(existing)
  }

  const required = await requiredLinkUuids(admin, promo)
  if (!promoQrRequiredLinksOpened(required, input.openedLinkUuids)) {
    throw new AppError('Open each of our social pages first, then come back for your voucher.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const today = calendarDateInZone()
  const vouchers = await findPromoQrGiveawayVouchers(admin, pool.map(entry => entry.voucherUuid))
  const available = new Map(
    vouchers
      .filter(voucher => isPromoQrVoucherAvailable(voucher, today))
      .map(voucher => [voucher.uuid.toLowerCase(), voucher]),
  )
  const picked = pickPromoQrGiveawayEntry(
    pool.filter(entry => available.has(entry.voucherUuid)),
    randomInt(0, ROLL_STEPS) / ROLL_STEPS,
  )
  const voucher = picked ? available.get(picked.voucherUuid) : null
  if (!voucher) {
    return { status: 'unavailable', voucher: null, message: PROMO_QR_GIVEAWAY_EMPTY_MESSAGE }
  }

  // The visitor id comes from the browser, so the network address bounds repeat draws.
  if (ip) {
    await assertSharedRateLimit(`promo-giveaway-daily:${promo.uuid}:${ip}`, 30, 24 * 60 * 60_000)
  }

  const saved = await insertPromoQrDraw(admin, { promoQrId: promo.id, voucherId: voucher.id, visitorKey: key })
  if (!saved) {
    // Two requests from the same visitor at once: the first one decides.
    const first = await findPromoQrDrawVoucher(admin, promo.id, key)
    if (first) {
      return drawn(first)
    }
    throw new AppError('We could not save your voucher. Please try again.', 409, ERROR_CODES.CONFLICT)
  }
  return { status: 'drawn', voucher: toPublicSocialAdVoucher(voucher) }
}
