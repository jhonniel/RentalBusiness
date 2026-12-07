import { promoQrStatusSchema } from '../../../../../utils/promo-qr-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { isUuid } from '../../../../../utils/slug'
import { requireAdminClient } from '../../../../utils/admin'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { setAdminPromoQrStatus } from '../../../../services/promo-qr.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-promo-qrs:${profile.uuid}`, 40, 60_000)
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const input = parseWithSchema(promoQrStatusSchema, await readBody(event))
  return setAdminPromoQrStatus(event, client, uuid, input.isActive)
})
