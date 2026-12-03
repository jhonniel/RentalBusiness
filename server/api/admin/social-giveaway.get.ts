import { getAdminSocialGiveaway } from '../../services/social-giveaway.service'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'

export default defineApiHandler(async (event) => {
  const { client } = await requireAdminClient(event)
  return getAdminSocialGiveaway(client)
})
