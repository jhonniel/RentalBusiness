import { continueCommissionerRentalSchema, rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { continueOwnCommissionerRental } from '../../../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-rental:${profile.uuid}`, 40, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const input = parseWithSchema(continueCommissionerRentalSchema, await readBody(event))
  return continueOwnCommissionerRental(event, client, profileId, profile.uuid, identifier, input)
})
