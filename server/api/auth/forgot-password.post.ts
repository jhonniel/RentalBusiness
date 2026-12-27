import { forgotPasswordSchema } from '../../../utils/auth-validation'
import { parseWithSchema } from '../../../utils/validation'
import { sendPasswordResetEmail } from '../../services/auth-email.service'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  const input = parseWithSchema(forgotPasswordSchema, await readBody(event))

  assertRateLimit(`auth-forgot:${ip}`, 8, 15 * 60_000)
  assertRateLimit(`auth-forgot-email:${input.email.trim().toLowerCase()}`, 5, 15 * 60_000)

  return sendPasswordResetEmail(input.email)
})
