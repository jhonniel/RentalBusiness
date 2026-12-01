import { deviceLookupAdInputSchema } from '../../../../utils/device-lookup-ad-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { isUuid } from '../../../../utils/slug'
import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { saveDeviceLookupAd } from '../../../services/device-lookup-ad.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-device-lookup-ads:${profile.uuid}`, 40, 60_000)
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const input = parseWithSchema(deviceLookupAdInputSchema, await readBody(event))
  return saveDeviceLookupAd(event, client, input, uuid)
})
