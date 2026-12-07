import { listOwnVouchers } from '../../services/voucher.service'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { requireUserClient } from '../../utils/user'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  assertRateLimit(`own-vouchers:${profile.uuid}`, 60, 60_000)
  return listOwnVouchers(profileId)
})
