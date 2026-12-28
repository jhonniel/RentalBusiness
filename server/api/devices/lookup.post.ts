import { unlockDeviceSchema } from '../../../utils/registered-device-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { assertSharedRateLimit } from '../../services/rate-limit.service'
import { lookupDevicesByBookingCode } from '../../services/registered-device.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`public-devices-lookup:${ip}`, 10, 60_000)
  await assertSharedRateLimit(`public-devices-lookup:${ip}`, 10, 60_000)
  assertRateLimit(`public-devices-hourly:${ip}`, 60, 60 * 60_000)
  await assertSharedRateLimit(`public-devices-hourly:${ip}`, 60, 60 * 60_000)
  const input = parseWithSchema(unlockDeviceSchema, await readBody(event))
  return lookupDevicesByBookingCode({
    rentalCode: input.rentalCode.trim().toUpperCase(),
  })
})
