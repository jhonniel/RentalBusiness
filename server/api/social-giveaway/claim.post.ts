import { socialGiveawayClaimSchema } from '../../../utils/social-giveaway'
import { parseWithSchema } from '../../../utils/validation'
import { claimSocialGiveaway } from '../../services/social-giveaway.service'
import { defineApiHandler } from '../../utils/api'
import { requireUser } from '../../utils/auth'
import { assertRateLimit } from '../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const user = await requireUser(event)
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  assertRateLimit(`social-giveaway-claim:${user.sub}:${ip}`, 20, 60_000)
  const input = parseWithSchema(socialGiveawayClaimSchema, await readBody(event))
  return claimSocialGiveaway(event, input.claimToken, user.sub)
})
