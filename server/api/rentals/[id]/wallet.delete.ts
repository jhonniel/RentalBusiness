import { rentalIdentifierSchema } from '../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { requireUserClient } from '../../../utils/user'
import { removeOwnRentalWallet } from '../../../services/wallet.service'

export default defineApiHandler(async (event) => {
  const { profile, profileId, client } = await requireUserClient(event)
  assertRateLimit(`rental-wallet:${profile.uuid}`, 20, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  return removeOwnRentalWallet(event, client, profileId, identifier)
})
