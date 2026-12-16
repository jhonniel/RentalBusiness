import { z } from 'zod'
import { parseWithSchema } from '../../utils/validation'
import { defineApiHandler } from '../utils/api'
import { assertRateLimit } from '../utils/rate-limit'
import { recordSiteVisit } from '../services/site-visit.service'

const visitSchema = z.object({
  path: z.string().trim().min(1).max(200),
}).strict()

export default defineApiHandler(async (event) => {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`site-visit:${ip}`, 40, 60_000)
  const body = parseWithSchema(visitSchema, await readBody(event).catch(() => ({})))
  return recordSiteVisit(event, body.path)
})
