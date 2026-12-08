import { removeRentalDeviceSchema } from '../../../../../../utils/registered-device-validation'
import { parseWithSchema } from '../../../../../../utils/validation'
import { requireAdminClient } from '../../../../../utils/admin'
import { defineApiHandler } from '../../../../../utils/api'
import { assertRateLimit } from '../../../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../../../utils/errors'
import { removeRentalDeviceRecord } from '../../../../../services/registered-device.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-devices-release:${profile.uuid}`, 40, 60_000)
  const id = getRouterParam(event, 'id')
  if (!id) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { deviceUuid } = parseWithSchema(removeRentalDeviceSchema, await readBody(event))
  return removeRentalDeviceRecord(event, client, id, deviceUuid)
})
