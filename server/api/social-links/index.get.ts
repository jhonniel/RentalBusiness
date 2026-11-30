import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { getPublicSocialLinks } from '../../services/social-link.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-social-links-list:${ip}`, 60, 60_000)
  return { links: await getPublicSocialLinks() }
})
