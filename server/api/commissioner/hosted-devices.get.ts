import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { listOwnHostedDevices } from '../../services/commissioner-hosting.service'

export default defineApiHandler(async (event) => {
  const { profileId } = await requireCommissionerClient(event)
  return listOwnHostedDevices(profileId)
})
