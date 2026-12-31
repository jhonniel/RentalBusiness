import { z } from 'zod'
import { rentalIdentifierSchema } from '../../../../../../../utils/rental-validation'
import { markAdminPaidSchema } from '../../../../../../../utils/payment-validation'
import { parseWithSchema } from '../../../../../../../utils/validation'
import { defineApiHandler } from '../../../../../../utils/api'
import { assertRateLimit } from '../../../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../../../utils/commissioner'
import { markOwnCommissionerRentalExtensionPaid } from '../../../../../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { client, profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-rental:${profile.uuid}`, 40, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const extensionUuid = parseWithSchema(z.string().uuid(), getRouterParam(event, 'uuid') || '')
  const input = parseWithSchema(markAdminPaidSchema, await readBody(event))
  return markOwnCommissionerRentalExtensionPaid(event, client, profileId, identifier, extensionUuid, input)
})
