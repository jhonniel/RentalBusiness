import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { assertRateLimit } from '../../../utils/rate-limit'
import { releaseHostedDevice } from '../../../services/commissioner-hosting.service'
import { isUuid } from '../../../../utils/slug'

export default defineApiHandler(async (event) => {
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { profile } = await requireAdminClient(event)
  assertRateLimit(`admin-hosted-device:${profile.uuid}`, 40, 60_000)
  return releaseHostedDevice(event, uuid)
})
