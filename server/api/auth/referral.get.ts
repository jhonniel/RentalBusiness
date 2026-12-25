import { defineApiHandler } from '../../utils/api'
import { requireUserClient } from '../../utils/user'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { assertRateLimit } from '../../utils/rate-limit'
import { getOwnReferral } from '../../services/referral.service'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  assertRateLimit(`auth-referral:${profile.uuid}`, 30, 60_000)
  return getOwnReferral(getSupabaseAdminClient(), profileId, profile.role)
})
