import { availabilityHoldsQuerySchema } from '../../../utils/product-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { getOwnAvailabilityHolds } from '../../services/availability.service'
import { expireUnconfirmedRentals } from '../../services/cron.service'
import { requireUserClient } from '../../utils/user'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireUserClient(event)
  assertRateLimit(`own-availability-holds:${profile.uuid}`, 40, 60_000)
  await expireUnconfirmedRentals(event).catch(() => undefined)
  const query = parseWithSchema(availabilityHoldsQuerySchema, getQuery(event))
  return getOwnAvailabilityHolds(client, profileId, query)
})
