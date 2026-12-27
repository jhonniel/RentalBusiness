import { defineApiHandler } from '../utils/api'
import { withPublicCache } from '../utils/public-cache'
import { assertRateLimit } from '../utils/rate-limit'
import { getPublicLandingAdvertise } from '../services/landing-advertise.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-landing-advertise:${ip}`, 60, 60_000)
  return withPublicCache('/api/advertise', undefined, () => getPublicLandingAdvertise())
})
