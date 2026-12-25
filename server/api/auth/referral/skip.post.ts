import { defineApiHandler } from '../../../utils/api'
import { requireUserClient } from '../../../utils/user'
import { getSupabaseAdminClient } from '../../../utils/supabase'
import { assertRateLimit } from '../../../utils/rate-limit'
import { skipReferral } from '../../../services/referral.service'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  assertRateLimit(`auth-referral-skip:${profile.uuid}`, 8, 60_000)
  return skipReferral(getSupabaseAdminClient(), profileId, profile.role)
})
