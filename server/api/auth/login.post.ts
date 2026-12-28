import { loginSchema } from '../../../utils/auth-validation'
import { parseWithSchema } from '../../../utils/validation'
import { signInWithPasswordLock } from '../../services/login.service'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { assertSharedRateLimit } from '../../services/rate-limit.service'

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`auth-login:${ip}`, 30, 15 * 60_000)
  await assertSharedRateLimit(`auth-login:${ip}`, 30, 15 * 60_000)

  const input = parseWithSchema(loginSchema, await readBody(event))
  return signInWithPasswordLock(input)
})
