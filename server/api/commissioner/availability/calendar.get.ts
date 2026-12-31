import { z } from 'zod'
import { availabilityCalendarQuerySchema } from '../../../../utils/product-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { getProductAvailabilityCalendar } from '../../../services/availability.service'
import { requireCommissionerClient } from '../../../utils/commissioner'
import { assertCommissionerVisibleProduct, assertOwnCommissionerRental } from '../../../services/commissioner.service'
import { findProductBySlug } from '../../../repositories/product.repository'
import { AppError, ERROR_CODES } from '../../../utils/errors'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-calendar:${profile.uuid}`, 80, 60_000)
  const raw = getQuery(event)
  const exceptRaw = raw.exceptRentalUuid
  const { exceptRentalUuid: _exceptRentalUuid, ...calendarQuery } = raw
  const query = parseWithSchema(availabilityCalendarQuerySchema, calendarQuery)
  const exceptRentalUuid = typeof exceptRaw === 'string' && exceptRaw
    ? parseWithSchema(z.string().uuid(), exceptRaw)
    : undefined
  if (exceptRentalUuid) {
    await assertOwnCommissionerRental(client, profileId, exceptRentalUuid)
  }
  else {
    const productUuid = query.productUuid
      || (query.productSlug ? (await findProductBySlug(client, query.productSlug))?.uuid : undefined)
    if (!productUuid) {
      throw new AppError('Equipment not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    await assertCommissionerVisibleProduct(profileId, productUuid)
  }
  return getProductAvailabilityCalendar(client, {
    ...query,
    exceptRentalUuid,
    confirmedOnly: true,
    commissionerId: profileId,
  })
})
