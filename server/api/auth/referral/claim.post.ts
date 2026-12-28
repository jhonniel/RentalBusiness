import { referralClaimSchema } from '../../../../utils/referral'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { requireUserClient } from '../../../utils/user'
import { getSupabaseAdminClient } from '../../../utils/supabase'
import { assertRateLimit } from '../../../utils/rate-limit'
import { assertSharedRateLimit } from '../../../services/rate-limit.service'
import { claimReferral } from '../../../services/referral.service'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  assertRateLimit(`auth-referral-claim:${profile.uuid}`, 8, 60_000)
  await assertSharedRateLimit(`auth-referral-claim:${profile.uuid}`, 8, 60_000)
  const input = parseWithSchema(referralClaimSchema, await readBody(event))
  return claimReferral(event, getSupabaseAdminClient(), {
    profileId,
    role: profile.role,
    code: input.code,
  })
})
