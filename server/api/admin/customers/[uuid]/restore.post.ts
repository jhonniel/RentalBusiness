import { profileUuidSchema } from '../../../../../utils/admin-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireAdminClient } from '../../../../utils/admin'
import { restoreAdminProfile } from '../../../../services/customer.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-profile-restore:${profile.uuid}`, 20, 60_000)
  const uuid = parseWithSchema(profileUuidSchema, getRouterParam(event, 'uuid') || '')
  return restoreAdminProfile(event, client, uuid)
})
