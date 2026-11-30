import { unlockDeviceSchema } from '../../../utils/registered-device-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { lookupDevicesByBookingCode } from '../../services/registered-device.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-devices-lookup:${ip}`, 10, 60_000)
  const input = parseWithSchema(unlockDeviceSchema, await readBody(event))
  return lookupDevicesByBookingCode({
    rentalCode: input.rentalCode.trim().toUpperCase(),
  })
})
