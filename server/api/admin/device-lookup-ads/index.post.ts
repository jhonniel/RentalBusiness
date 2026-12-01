import { deviceLookupAdInputSchema } from '../../../../utils/device-lookup-ad-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { saveDeviceLookupAd } from '../../../services/device-lookup-ad.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-device-lookup-ads:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(deviceLookupAdInputSchema, await readBody(event))
  return saveDeviceLookupAd(event, client, input)
})
