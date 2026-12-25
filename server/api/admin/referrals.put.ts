import { referralProgramSettingsSchema } from '../../../utils/referral'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { requireAdminClient } from '../../utils/admin'
import { assertRateLimit } from '../../utils/rate-limit'
import { saveAdminReferralSettings } from '../../services/referral.service'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-referrals:${profile.uuid}`, 20, 60_000)
  const input = parseWithSchema(referralProgramSettingsSchema, await readBody(event))
  return saveAdminReferralSettings(event, client, input)
})
