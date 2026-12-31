import { requireAdminClient } from '../../utils/admin'
import { defineApiHandler } from '../../utils/api'
import { listAdminHostedDevices } from '../../services/commissioner-hosting.service'

export default defineApiHandler(async (event) => {
  await requireAdminClient(event)
  const productUuid = typeof getQuery(event).productUuid === 'string' ? String(getQuery(event).productUuid) : undefined
  return listAdminHostedDevices(productUuid)
})
