import { defineApiHandler } from '../utils/api'
import { withPublicCache } from '../utils/public-cache'
import { assertRateLimit } from '../utils/rate-limit'
import { getAnonymousSupabaseClient } from '../utils/supabase'
import { getPublicCategories } from '../services/catalog.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-catalog:${ip}`, 80, 60_000)
  return withPublicCache('/api/categories', undefined, async () => {
    const client = getAnonymousSupabaseClient()
    return getPublicCategories(client)
  })
})
