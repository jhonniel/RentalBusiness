import { defineApiHandler } from '../../utils/api'
import { getCurrentProfile, requireUser } from '../../utils/auth'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { assertRateLimit } from '../../utils/rate-limit'
import { saveOwnAvatarChoice } from '../../services/avatar.service'

export default defineApiHandler(async (event) => {
  const user = await requireUser(event)
  await getCurrentProfile(event)
  assertRateLimit(`auth-avatar:${user.sub}`, 20, 60_000)
  return saveOwnAvatarChoice(getSupabaseAdminClient(), user.sub, null)
})
