import { receiptIdentifierSchema } from '../../../utils/receipt-validation'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { assertRateLimit } from '../../utils/rate-limit'
import { getOwnReceipt } from '../../services/receipt.service'
import { requireUserClient } from '../../utils/user'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireUserClient(event)
  assertRateLimit(`receipt-read:${profile.uuid}`, 120, 60_000)
  const identifier = parseWithSchema(receiptIdentifierSchema, getRouterParam(event, 'id') || '')
  return getOwnReceipt(client, identifier)
})
