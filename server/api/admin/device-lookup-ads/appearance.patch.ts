import { deviceLookupPageAppearanceSchema } from '../../../../utils/device-lookup-page-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { saveDeviceLookupPageAppearance } from '../../../services/device-lookup-ad.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-device-lookup-ads:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(deviceLookupPageAppearanceSchema, await readBody(event))
  return saveDeviceLookupPageAppearance(event, client, input)
})
