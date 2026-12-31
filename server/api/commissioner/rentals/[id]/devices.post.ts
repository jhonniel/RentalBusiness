import { z } from 'zod'
import { rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { assignOwnCommissionerRentalDevice } from '../../../../services/commissioner.service'

const assignOwnDeviceSchema = z.object({
  deviceUuid: z.string().uuid('Choose a device.'),
}).strict()

export default defineApiHandler(async (event) => {
  const { client, profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-rental-device:${profile.uuid}`, 40, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const input = parseWithSchema(assignOwnDeviceSchema, await readBody(event))
  return assignOwnCommissionerRentalDevice(event, client, profileId, identifier, input.deviceUuid)
})
