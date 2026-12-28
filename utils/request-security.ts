export const MAX_JSON_BODY_BYTES = 2 * 1024 * 1024
export const MAX_UPLOAD_BODY_BYTES = 40 * 1024 * 1024

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function isWriteMethod(method: string) {
  return WRITE_METHODS.has(method.toUpperCase())
}

export function safeRequestId(value: string | undefined | null) {
  return value && /^[\w.-]{1,64}$/.test(value) ? value : null
}

/** Drops the query string so tokens in links never reach the logs. */
export function loggablePath(path: string | undefined | null) {
  return (path || '').split('?')[0]?.slice(0, 300) || ''
}

function hostOf(value: string) {
  try {
    return new URL(value).host.toLowerCase()
  }
  catch {
    return null
  }
}

/**
 * True when a browser sent this request from another site.
 * Server-to-server callers send no Origin and are left to their own checks.
 */
export function isCrossSiteRequest(input: {
  origin?: string | null
  fetchSite?: string | null
  hosts: Array<string | null | undefined>
}) {
  if (input.origin) {
    const originHost = hostOf(input.origin)
    if (!originHost) {
      return true
    }
    return !input.hosts.some(host => host && host.toLowerCase() === originHost)
  }
  return input.fetchSite?.toLowerCase() === 'cross-site'
}

export function isBodyTooLarge(contentLength: string | undefined | null, contentType: string | undefined | null) {
  const length = Number(contentLength || 0)
  if (!Number.isFinite(length) || length <= 0) {
    return false
  }
  const limit = contentType?.toLowerCase().startsWith('multipart/form-data')
    ? MAX_UPLOAD_BODY_BYTES
    : MAX_JSON_BODY_BYTES
  return length > limit
}

export function isServerToServerApiPath(path: string) {
  const pathname = loggablePath(path)
  return pathname.startsWith('/api/cron/') || pathname === '/api/payments/webhook'
}

/** Removes characters that change the meaning of a database search filter. */
export function sanitizeSearchTerm(value?: string | null) {
  return value?.replace(/[%_,()*\\"]/g, '').trim() || undefined
}
