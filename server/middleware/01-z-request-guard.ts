import type { H3Event } from 'h3'
import { isBodyTooLarge, isCrossSiteRequest, isServerToServerApiPath, isWriteMethod, loggablePath } from '../../utils/request-security'
import { requireAdmin, requireCommissioner } from '../utils/auth'
import { AppError, ERROR_CODES, logAndToClientError } from '../utils/errors'
import { assertRateLimit } from '../utils/rate-limit'

function siteHost() {
  try {
    return new URL(String(useRuntimeConfig().public.siteUrl || '')).host
  }
  catch {
    return null
  }
}

/** Requests the server makes to itself while rendering a page. */
function isInternalRequest(event: H3Event) {
  return '__unenv__' in event.node.req
}

export default defineEventHandler(async (event) => {
  const path = loggablePath(event.path)
  if (!path.startsWith('/api/') || path.startsWith('/api/_')) {
    return
  }

  try {
    if (isWriteMethod(event.method)) {
      if (isBodyTooLarge(getHeader(event, 'content-length'), getHeader(event, 'content-type'))) {
        throw new AppError('That request is too large.', 413, ERROR_CODES.VALIDATION_ERROR)
      }

      // Server-rendered calls inherit the page visit's headers, which may come from another site.
      if (!isInternalRequest(event) && !isServerToServerApiPath(path) && isCrossSiteRequest({
        origin: getHeader(event, 'origin'),
        fetchSite: getHeader(event, 'sec-fetch-site'),
        hosts: [getRequestHost(event, { xForwardedHost: true }), getHeader(event, 'host'), siteHost()],
      })) {
        throw new AppError('This request is not allowed.', 403, ERROR_CODES.FORBIDDEN)
      }
    }

    if (!isInternalRequest(event) && !isServerToServerApiPath(path)) {
      const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
      assertRateLimit(`api:${ip}`, 600, 60_000)
    }

    if (path === '/api/admin' || path.startsWith('/api/admin/')) {
      const profile = await requireAdmin(event)
      assertRateLimit(`admin-api:${profile.uuid}`, 600, 60_000)
    }
    else if (path === '/api/commissioner' || path.startsWith('/api/commissioner/')) {
      const profile = await requireCommissioner(event)
      assertRateLimit(`commissioner-api:${profile.uuid}`, 240, 60_000)
    }
  }
  catch (error) {
    const payload = logAndToClientError(error, event.context.requestId)
    throw createError({
      statusCode: payload.statusCode,
      statusMessage: payload.message,
      data: {
        code: payload.code,
        message: payload.message,
      },
    })
  }
})
