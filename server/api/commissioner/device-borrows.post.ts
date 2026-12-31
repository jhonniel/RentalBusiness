import { z } from 'zod'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { requireCommissionerClient } from '../../utils/commissioner'
import { requestDeviceBorrow } from '../../services/commissioner-borrow.service'

const schema = z.object({
  deviceUuid: z.string().uuid('Choose a device.'),
  rentalUuid: z.string().uuid('Choose a booking.'),
}).strict()

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-device-borrow:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(schema, await readBody(event))
  return requestDeviceBorrow(event, profileId, input)
})
