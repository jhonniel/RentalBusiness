import { createHash } from 'node:crypto'

/**
 * How one browser is told apart on one promotion, for its giveaway voucher and its visit count.
 * The key is a hash, so the visitor id itself is never stored, and it differs per promotion.
 */
export function promoQrVisitorKey(promoUuid: string, visitorId: string) {
  return createHash('sha256')
    .update(`${promoUuid.toLowerCase()}|${visitorId.trim().toLowerCase()}`)
    .digest('hex')
}
