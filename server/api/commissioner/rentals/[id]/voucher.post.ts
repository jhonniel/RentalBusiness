import { applyVoucherSchema } from '../../../../../utils/voucher-validation'
import { rentalIdentifierSchema } from '../../../../../utils/rental-validation'
import { parseWithSchema } from '../../../../../utils/validation'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { requireCommissionerClient } from '../../../../utils/commissioner'
import { applyCommissionerRentalVoucher } from '../../../../services/voucher.service'

export default defineApiHandler(async (event) => {
  const { profile, client, profileId } = await requireCommissionerClient(event)
  assertRateLimit(`commissioner-rental-voucher:${profile.uuid}`, 20, 60_000)
  const identifier = parseWithSchema(rentalIdentifierSchema, getRouterParam(event, 'id') || '')
  const input = parseWithSchema(applyVoucherSchema, await readBody(event))
  return applyCommissionerRentalVoucher(event, client, profileId, identifier, input.code)
})
