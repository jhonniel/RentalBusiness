import { z } from 'zod'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { assertRateLimit } from '../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../utils/commissioner'
import { updateOwnHostedPrice } from '../../../services/commissioner-hosting.service'
import { isUuid } from '../../../../utils/slug'

const schema = z.object({
  listedDailyPrice: z.coerce.number().min(0),
}).strict()

export default defineApiHandler(async (event) => {
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-hosted-price:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(schema, await readBody(event))
  return updateOwnHostedPrice(profileId, uuid, input.listedDailyPrice)
})
