import { maintenanceChatInputSchema } from '../../../utils/maintenance-chat-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { assertSharedRateLimit } from '../../services/rate-limit.service'
import { answerMaintenanceChat } from '../../services/maintenance-chat.service'

/** Public chat. Optional signed-in session is read inside the service for draft booking handoff. */
export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`maintenance-chat:${ip}`, 20, 60_000)
  await assertSharedRateLimit(`maintenance-chat:${ip}`, 20, 60_000)
  await assertSharedRateLimit(`maintenance-chat-hourly:${ip}`, 150, 60 * 60_000)
  const input = parseWithSchema(maintenanceChatInputSchema, await readBody(event))
  return answerMaintenanceChat(event, input)
})
