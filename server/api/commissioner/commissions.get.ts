import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { listOwnCommissionerCommissions } from '../../services/commission.service'

export default defineApiHandler(async (event) => {
  const { client, profileId } = await requireCommissionerClient(event)
  return listOwnCommissionerCommissions(client, profileId)
})
