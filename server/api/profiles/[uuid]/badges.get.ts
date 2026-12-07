import { getCustomerBadgeStatus } from '../../../services/rental.service'
import { findProfileKeyByUuid } from '../../../repositories/profile.repository'
import { defineApiHandler } from '../../../utils/api'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { assertRateLimit } from '../../../utils/rate-limit'
import { getSupabaseAdminClient } from '../../../utils/supabase'
import { requireUserClient } from '../../../utils/user'
import { isUuid } from '../../../../utils/slug'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  const uuid = String(getRouterParam(event, 'uuid') || '')
  if (!isUuid(uuid)) {
    throw new AppError('Profile not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  assertRateLimit(`profile-badges:${profile.uuid}:${uuid}`, 60, 60_000)

  const isSelf = profile.uuid === uuid
  if (!isSelf && profile.role !== 'admin') {
    throw new AppError('You do not have access to that profile.', 403, ERROR_CODES.FORBIDDEN)
  }

  const target = isSelf
    ? { id: profileId, role: profile.role }
    : await findProfileKeyByUuid(getSupabaseAdminClient(), uuid)
  if (!target) {
    throw new AppError('Profile not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return {
    ...await getCustomerBadgeStatus(target.id),
    // Shown on the avatar in place of the Returning Client badge.
    commissioner: target.role === 'commissioner',
  }
})
