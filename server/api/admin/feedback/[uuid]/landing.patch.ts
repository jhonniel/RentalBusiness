import { adminFeedbackLandingVisibilitySchema } from '../../../../../utils/feedback-validation'
import { isUuid } from '../../../../../utils/slug'
import { parseWithSchema } from '../../../../../utils/validation'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { defineApiHandler } from '../../../../utils/api'
import { requireAdminClient } from '../../../../utils/admin'
import { setFeedbackLandingVisibility } from '../../../../services/feedback.service'

export default defineApiHandler(async (event) => {
  const { client } = await requireAdminClient(event)
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('That feedback was not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const input = parseWithSchema(adminFeedbackLandingVisibilitySchema, await readBody(event))
  return setFeedbackLandingVisibility(client, uuid, input.hideFromLanding)
})
