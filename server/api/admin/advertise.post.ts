import { landingAdvertiseInputSchema } from '../../../utils/landing-advertise-validation'
import { parseWithSchema } from '../../../utils/validation'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { saveLandingAdvertise } from '../../services/landing-advertise.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-landing-advertise:${profile.uuid}`, 40, 60_000)
  const input = parseWithSchema(landingAdvertiseInputSchema, await readBody(event))
  return saveLandingAdvertise(event, client, input)
})
