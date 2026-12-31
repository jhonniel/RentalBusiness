import { adminRentalQuoteSchema } from '../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../utils/validation'
import { defineApiHandler } from '../../../utils/api'
import { assertRateLimit } from '../../../utils/rate-limit'
import { quoteRental } from '../../../services/rental.service'
import { assignedCommission } from '../../../services/commissioner.service'
import { hostedCommissionForRental } from '../../../services/commissioner-hosting.service'
import { previewAdminRentalPaymentChange } from '../../../services/admin-rental.service'
import { expireUnconfirmedRentals } from '../../../services/cron.service'
import { requireAdminClient } from '../../../utils/admin'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-rental-quote:${profile.uuid}`, 40, 60_000)
  await expireUnconfirmedRentals(event).catch(() => undefined)
  const query = parseWithSchema(adminRentalQuoteSchema, await readBody(event))
  const quote = await quoteRental(client, query, { confirmedOnly: true, allowComplimentary: true })
  const hosted = query.exceptRentalUuid
    ? await hostedCommissionForRental(query.exceptRentalUuid, {
        productUuid: quote.product.uuid,
        quantity: quote.quantity,
        days: quote.days,
      })
    : null
  const [commission, paymentChange] = await Promise.all([
    hosted
      ? Promise.resolve({ commissionAmount: hosted.commissionAmount })
      : query.commissionerUuid
        ? assignedCommission(client, query.commissionerUuid, {
            productUuid: quote.product.uuid,
            startsOn: quote.startsOn,
            endsOn: quote.endsOn,
            quantity: quote.quantity,
          })
        : null,
    query.exceptRentalUuid
      ? previewAdminRentalPaymentChange(client, query.exceptRentalUuid, quote)
      : null,
  ])
  return {
    ...quote,
    ...(commission ? { commissionAmount: commission.commissionAmount } : {}),
    ...(paymentChange ? { paymentChange } : {}),
  }
})
