import { defineApiHandler } from '../../utils/api'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { assertRateLimit } from '../../utils/rate-limit'
import { lookupInviteCode } from '../../services/referral.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`referral-lookup:${ip}`, 30, 60_000)
  const code = getRouterParam(event, 'code') || ''
  return lookupInviteCode(getSupabaseAdminClient(), code)
})
