import { deviceUsageQuerySchema } from '../../../../../utils/registered-device-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { requireAdminClient } from '../../../../utils/admin'
import { defineApiHandler } from '../../../../utils/api'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { getDeviceUsageHistory } from '../../../../services/registered-device.service'

export default defineApiHandler(async (event) => {
  const { client } = await requireAdminClient(event)
  const uuid = getRouterParam(event, 'uuid')
  if (!uuid) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const query = parseWithSchema(deviceUsageQuerySchema, getQuery(event))
  return getDeviceUsageHistory(client, uuid, query)
})
