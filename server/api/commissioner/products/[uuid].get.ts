import { defineApiHandler } from '../../../utils/api'
import { requireCommissionerClient } from '../../../utils/commissioner'
import { getCommissionerEquipment } from '../../../services/commissioner.service'
import { AppError, ERROR_CODES } from '../../../utils/errors'
import { isUuid } from '../../../../utils/slug'

export default defineApiHandler(async (event) => {
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Equipment not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const { client, profileId } = await requireCommissionerClient(event)
  return getCommissionerEquipment(client, profileId, uuid)
})
