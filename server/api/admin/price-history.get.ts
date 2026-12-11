import { adminPriceHistoryListQuerySchema } from '../../../utils/admin-validation'
import { parseWithSchema } from '../../../utils/validation'
import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { listAdminProductPriceHistory } from '../../services/product-price-history.service'

export default defineApiHandler(async (event) => {
  const { client } = await requireAdminClient(event)
  const query = parseWithSchema(adminPriceHistoryListQuerySchema, getQuery(event))
  return listAdminProductPriceHistory(client, query)
})
