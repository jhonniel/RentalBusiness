import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { publicCommissionerStorefront } from '../../../services/commissioner-hosting.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-commissioner-storefront:${ip}`, 60, 60_000)
  const token = getRouterParam(event, 'token') || ''
  return publicCommissionerStorefront(token)
})
