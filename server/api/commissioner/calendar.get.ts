import { commissionerCalendarQuerySchema } from '../../../utils/admin-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { getOwnCommissionerCalendar } from '../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { client, profileId } = await requireCommissionerClient(event)
  const query = parseWithSchema(commissionerCalendarQuerySchema, getQuery(event))
  return getOwnCommissionerCalendar(client, profileId, query)
})
