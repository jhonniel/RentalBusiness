import { defineApiHandler } from '../utils/api'
import { withPublicCache } from '../utils/public-cache'
import { assertRateLimit } from '../utils/rate-limit'
import { getAnonymousSupabaseClient } from '../utils/supabase'
import { getPublicFaqs } from '../services/faq.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-faqs:${ip}`, 60, 60_000)
  return withPublicCache('/api/faqs', undefined, async () => {
    const client = getAnonymousSupabaseClient()
    return getPublicFaqs(client)
  })
})
