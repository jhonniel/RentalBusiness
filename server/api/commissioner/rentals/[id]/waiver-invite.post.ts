import { rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { sendWaiverInviteSchema } from '../../../../../utils/waiver-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { sendOwnCommissionerWaiverInvite } from '../../../../services/commissioner.service'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-waiver-invite:${profile.uuid}`, 20, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const input = parseWithSchema(sendWaiverInviteSchema, await readBody(event).catch(() => ({})))
  return sendOwnCommissionerWaiverInvite(event, client, profileId, identifier, input)
})
