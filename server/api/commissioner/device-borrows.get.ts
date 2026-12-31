import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { listOwnDeviceBorrows } from '../../services/commissioner-borrow.service'

export default defineApiHandler(async (event) => {
  const { profileId } = await requireCommissionerClient(event)
  return listOwnDeviceBorrows(profileId)
})
