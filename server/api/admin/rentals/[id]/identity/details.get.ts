import { rentalIdentifierSchema } from '../../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../../utils/validation'
import { getAdminRentalIdentityDetails } from '../../../../../services/identity.service'
import { requireAdminClient } from '../../../../../utils/admin'
import { defineApiHandler } from '../../../../../utils/api'
import { assertRateLimit } from '../../../../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-rental-identity-details:${profile.uuid}`, 30, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  return getAdminRentalIdentityDetails(event, client, identifier)
})
