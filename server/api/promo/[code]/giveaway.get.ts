import { isPromoQrCode, normalizePromoQrCode } from '../../../../utils/promo-qr'
import { promoQrGiveawayVisitorSchema } from '../../../../utils/promo-qr-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { getPromoQrGiveawayState } from '../../../services/promo-qr-giveaway.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-promo-giveaway:${ip}`, 60, 60_000)
  const code = normalizePromoQrCode(getRouterParam(event, 'code') || '')
  if (!isPromoQrCode(code)) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { visitorId } = parseWithSchema(promoQrGiveawayVisitorSchema, getQuery(event))
  return getPromoQrGiveawayState(code, visitorId)
})
