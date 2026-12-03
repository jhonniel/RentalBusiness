import { socialGiveawaySettingsSchema } from '../../../utils/social-giveaway'
import { parseWithSchema } from '../../../utils/validation'
import { saveAdminSocialGiveaway } from '../../services/social-giveaway.service'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-social-giveaway:${profile.uuid}`, 30, 60_000)
  const input = parseWithSchema(socialGiveawaySettingsSchema, await readBody(event))
  return saveAdminSocialGiveaway(event, client, input)
})
