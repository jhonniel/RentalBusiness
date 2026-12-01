import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { getPublicDeviceLookupAds } from '../../../services/device-lookup-ad.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-device-lookup-ads:${ip}`, 60, 60_000)
  return getPublicDeviceLookupAds()
})
