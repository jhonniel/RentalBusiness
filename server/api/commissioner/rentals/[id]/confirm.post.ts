import { rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { confirmOwnCommissionerRental } from '../../../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { client, profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-rental:${profile.uuid}`, 40, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  return confirmOwnCommissionerRental(event, client, profileId, identifier)
})
