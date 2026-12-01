import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { getAdminDeviceLookupAds } from '../../../services/device-lookup-ad.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-device-lookup-ads:${profile.uuid}`, 40, 60_000)
  return getAdminDeviceLookupAds(client)
})
