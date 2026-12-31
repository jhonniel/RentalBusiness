import { z } from 'zod'
import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { parseWithSchema } from '../../../utils/validation'
import { listOwnCommissionerCustomers } from '../../services/commissioner.service'

const querySchema = z.object({
  search: z.string().trim().max(80).optional(),
}).strict()

export default defineApiHandler(async (event) => {
  const { client, profileId } = await requireCommissionerClient(event)
  const query = parseWithSchema(querySchema, getQuery(event))
  return listOwnCommissionerCustomers(client, profileId, query.search)
})
