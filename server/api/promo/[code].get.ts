import { isPromoQrCode, normalizePromoQrCode } from '../../../utils/promo-qr'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../utils/errors'
import { getPublicPromoQr } from '../../services/promo-qr.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-promo-qr:${ip}`, 60, 60_000)
  const code = normalizePromoQrCode(getRouterParam(event, 'code') || '')
  if (!isPromoQrCode(code)) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return getPublicPromoQr(code)
})
