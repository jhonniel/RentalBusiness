import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { listOwnCommissionerPromoQrs } from '../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { client, profile } = await requireCommissionerClient(event)
  return listOwnCommissionerPromoQrs(client, profile)
})
