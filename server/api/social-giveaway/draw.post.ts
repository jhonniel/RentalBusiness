import { socialGiveawayDrawSchema } from '../../../utils/social-giveaway'
import { parseWithSchema } from '../../../utils/validation'
import { drawSocialGiveaway } from '../../services/social-giveaway.service'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { getSupabaseAdminClient, isSupabaseConfigured } from '../../utils/supabase'
import { getCurrentProfile, requireUser } from '../../utils/auth'
import { AppError, ERROR_CODES } from '../../utils/errors'

export default defineApiHandler(async (event) => {
  if (!isSupabaseConfigured()) {
    throw new AppError('The application is not ready.', 503, ERROR_CODES.INTERNAL_ERROR)
  }
  // Warm admin client availability
  getSupabaseAdminClient()

  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`social-giveaway-draw:${ip}`, 20, 60_000)

  const input = parseWithSchema(socialGiveawayDrawSchema, await readBody(event))
  let userId: string | null = null
  try {
    const user = await requireUser(event)
    await getCurrentProfile(event)
    userId = user.sub
  }
  catch {
    userId = null
  }

  return drawSocialGiveaway(event, input, ip, userId)
})
