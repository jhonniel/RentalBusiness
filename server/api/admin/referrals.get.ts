import { defineApiHandler } from '../../utils/api'
import { requireAdminClient } from '../../utils/admin'
import { getAdminReferralSettings, listAdminReferralPage } from '../../services/referral.service'

export default defineApiHandler(async (event) => {
  const { client } = await requireAdminClient(event)
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 20))
  const inviterPage = Math.max(1, Number(query.inviterPage) || 1)
  const inviterPageSize = Math.min(50, Math.max(1, Number(query.inviterPageSize) || 20))
  const [settings, list] = await Promise.all([
    getAdminReferralSettings(client),
    listAdminReferralPage(client, page, pageSize, inviterPage, inviterPageSize),
  ])
  return { settings, list }
})
