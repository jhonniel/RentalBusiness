import { z } from 'zod'
import { emailSchema } from '../../../utils/auth-validation'
import { parseWithSchema } from '../../../utils/validation'
import { loginLockStatus } from '../../services/login.service'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'

const loginLockSchema = z.object({
  email: emailSchema,
}).strict()

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`auth-login-lock:${ip}`, 60, 15 * 60_000)

  const input = parseWithSchema(loginLockSchema, await readBody(event))
  return loginLockStatus(input.email)
})
