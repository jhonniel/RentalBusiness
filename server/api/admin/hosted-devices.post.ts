import { z } from 'zod'
import { parseWithSchema } from '../../../utils/validation'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { assignHostedDevice } from '../../services/commissioner-hosting.service'

const schema = z.object({
  assetUuid: z.string().uuid(),
  commissionerUuid: z.string().uuid(),
}).strict()

export default defineApiHandler(async (event) => {
  const { profile } = await requireAdminClient(event)
  assertRateLimit(`admin-hosted-device:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(schema, await readBody(event))
  return assignHostedDevice(event, input)
})
