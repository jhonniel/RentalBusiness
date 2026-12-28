import { safeRequestId } from '../../utils/request-security'

export default defineEventHandler((event) => {
  const requestId = safeRequestId(getHeader(event, 'x-request-id')) || crypto.randomUUID()
  event.context.requestId = requestId
  setHeader(event, 'x-request-id', requestId)
})
