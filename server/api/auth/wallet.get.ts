import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { requireUserClient } from '../../utils/user'
import { getOwnWallet } from '../../services/wallet.service'

export default defineApiHandler(async (event) => {
  const { profile, profileId } = await requireUserClient(event)
  assertRateLimit(`own-wallet:${profile.uuid}`, 60, 60_000)
  return getOwnWallet(profileId)
})
