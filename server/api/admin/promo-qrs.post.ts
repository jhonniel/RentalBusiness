import { promoQrInputSchema } from '../../../utils/promo-qr-validation'
import { parseWithSchema } from '../../../utils/validation'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { createAdminPromoQr } from '../../services/promo-qr.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-promo-qrs:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(promoQrInputSchema, await readBody(event))
  return createAdminPromoQr(event, client, input)
})
