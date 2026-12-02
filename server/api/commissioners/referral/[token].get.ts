import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { getSupabaseAdminClient } from '../../../utils/supabase'
import { resolveCommissionerReferralToken } from '../../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-commissioner-referral:${ip}`, 60, 60_000)
  const token = getRouterParam(event, 'token') || ''
  const client = getSupabaseAdminClient()
  return resolveCommissionerReferralToken(client, token)
})
