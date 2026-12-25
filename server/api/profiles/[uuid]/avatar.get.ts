import { defineApiHandler } from '../../../utils/api'
import { getSupabaseAdminClient } from '../../../utils/supabase'
import { assertRateLimit } from '../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { getPublicAvatar } from '../../../services/avatar.service'
import { isUuid } from '../../../../utils/slug'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  const uuid = String(getRouterParam(event, 'uuid') || '')
  if (!isUuid(uuid)) {
    throw new AppError('Profile not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  assertRateLimit(`profile-avatar:${ip}:${uuid}`, 60, 60_000)
  return getPublicAvatar(getSupabaseAdminClient(), uuid)
})
