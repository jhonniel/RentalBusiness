import { defineApiHandler } from '../../utils/api'
import { getCurrentProfile, requireUser } from '../../utils/auth'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { assertRateLimit } from '../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../utils/errors'
import { saveOwnAvatarChoice } from '../../services/avatar.service'

export default defineApiHandler(async (event) => {
  const user = await requireUser(event)
  await getCurrentProfile(event)
  assertRateLimit(`auth-avatar:${user.sub}`, 20, 60_000)

  const body = await readBody(event) as { choice?: unknown }
  if (body?.choice !== null && typeof body?.choice !== 'string') {
    throw new AppError('Choose one of the profile avatars.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  return saveOwnAvatarChoice(
    getSupabaseAdminClient(),
    user.sub,
    body.choice === null ? null : body.choice.trim() || null,
  )
})
