import { defineApiHandler } from '../../../../utils/api'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { approveDeviceBorrow } from '../../../../services/commissioner-borrow.service'
import { isUuid } from '../../../../../utils/slug'

export default defineApiHandler(async (event) => {
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-device-borrow:${profile.uuid}`, 40, 60_000)
  return approveDeviceBorrow(event, profileId, uuid)
})
