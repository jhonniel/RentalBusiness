import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { getOwnCommissionerDashboard } from '../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { client, profileId } = await requireCommissionerClient(event)
  return getOwnCommissionerDashboard(client, profileId)
})
