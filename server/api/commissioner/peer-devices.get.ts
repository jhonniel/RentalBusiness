import { z } from 'zod'
import { parseWithSchema } from '../../../utils/validation'
import { defineApiHandler } from '../../utils/api'
import { requireCommissionerClient } from '../../utils/commissioner'
import { listPeerHostedDevices } from '../../services/commissioner-borrow.service'

const querySchema = z.object({
  rentalUuid: z.string().uuid().optional(),
}).strict()

export default defineApiHandler(async (event) => {
  const { profileId } = await requireCommissionerClient(event)
  const query = parseWithSchema(querySchema, {
    rentalUuid: getQuery(event).rentalUuid || undefined,
  })
  return listPeerHostedDevices(profileId, query.rentalUuid)
})
