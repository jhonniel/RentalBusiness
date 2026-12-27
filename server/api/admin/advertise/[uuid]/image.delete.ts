import { isUuid } from '../../../../../utils/slug'
import { requireAdminClient } from '../../../../utils/admin'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { removeLandingAdvertiseImage } from '../../../../services/landing-advertise.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-landing-advertise:${profile.uuid}`, 40, 60_000)
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return removeLandingAdvertiseImage(event, client, uuid)
})
