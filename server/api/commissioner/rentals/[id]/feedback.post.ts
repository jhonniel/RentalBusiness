import { sendFeedbackLinkSchema } from '../../../../../utils/feedback-validation'
import { rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { sendOwnCommissionerFeedbackLink } from '../../../../services/commissioner.service'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-feedback-link:${profile.uuid}`, 20, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const input = parseWithSchema(sendFeedbackLinkSchema, await readBody(event).catch(() => ({})))
  return sendOwnCommissionerFeedbackLink(event, client, profileId, identifier, input)
})
