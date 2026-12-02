import { goalSettingsSchema } from '../../../../utils/goal-settings'
import { parseWithSchema } from '../../../../utils/validation'
import { saveGoalSettings } from '../../../services/goal.service'
import { requireAdminClient } from '../../../utils/admin'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-goal-settings:${profile.uuid}`, 20, 60_000)
  const input = parseWithSchema(goalSettingsSchema, await readBody(event))
  return saveGoalSettings(event, client, input)
})
