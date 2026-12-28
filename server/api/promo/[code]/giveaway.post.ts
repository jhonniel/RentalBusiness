import { isPromoQrCode, normalizePromoQrCode } from '../../../../utils/promo-qr'
import { promoQrGiveawayDrawSchema } from '../../../../utils/promo-qr-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { drawPromoQrGiveaway } from '../../../services/promo-qr-giveaway.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  // Tighter than the page itself: a new voucher is drawn here.
  assertRateLimit(`public-promo-giveaway-draw:${ip}`, 12, 60_000)
  const code = normalizePromoQrCode(getRouterParam(event, 'code') || '')
  if (!isPromoQrCode(code)) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const input = parseWithSchema(promoQrGiveawayDrawSchema, await readBody(event))
  return drawPromoQrGiveaway(code, input, ip)
})
