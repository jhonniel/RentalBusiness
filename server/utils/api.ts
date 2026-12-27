import type { H3Event } from 'h3'
import { isPublicCacheableApiPath, PUBLIC_CACHE_CONTROL } from '../../utils/public-cache'
import { logAndToClientError } from './errors'
import { clearPublicMemoryCache } from './public-cache'

function applyApiCacheHeaders(event: H3Event) {
  const path = event.path || ''
  if (isPublicCacheableApiPath(path) && event.method === 'GET') {
    setHeader(event, 'cache-control', PUBLIC_CACHE_CONTROL)
    return
  }
  setHeader(event, 'cache-control', 'private, no-store')
}

export function defineApiHandler<T>(handler: (event: H3Event) => T | Promise<T>) {
  return defineEventHandler(async (event) => {
    applyApiCacheHeaders(event)
    try {
      const result = await handler(event)
      const path = event.path || ''
      if (event.method !== 'GET' && event.method !== 'HEAD' && path.startsWith('/api/admin/')) {
        clearPublicMemoryCache()
      }
      return result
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
}
