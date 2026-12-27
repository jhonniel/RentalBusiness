export const PUBLIC_CACHE_TTL_MS = 60_000
export const PUBLIC_CACHE_CONTROL = 'public, max-age=30, stale-while-revalidate=60'
export const PUBLIC_CACHE_STORAGE_PREFIX = 'jry-public-cache:'

const PUBLIC_CACHE_PATHS = [
  /^\/api\/products\/?$/,
  /^\/api\/products\/[^/]+\/?$/,
  /^\/api\/categories\/?$/,
  /^\/api\/advertise\/?$/,
  /^\/api\/faqs\/?$/,
  /^\/api\/feedback\/showcase\/?$/,
]

export function publicApiPathname(path: string) {
  const trimmed = path.trim()
  if (!trimmed) {
    return ''
  }
  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      return new URL(trimmed).pathname
    }
  }
  catch {
    return trimmed.split('?')[0] || ''
  }
  return trimmed.split('?')[0] || ''
}

export function isPublicCacheableApiPath(path: string) {
  const pathname = publicApiPathname(path)
  return PUBLIC_CACHE_PATHS.some(pattern => pattern.test(pathname))
}

export function publicCacheKey(path: string, query?: Record<string, unknown> | URLSearchParams | string) {
  const pathname = publicApiPathname(path)
  const params = new URLSearchParams()

  if (typeof query === 'string') {
    const raw = query.startsWith('?') ? query.slice(1) : query
    new URLSearchParams(raw).forEach((value, key) => {
      params.append(key, value)
    })
  }
  else if (query instanceof URLSearchParams) {
    query.forEach((value, key) => {
      params.append(key, value)
    })
  }
  else if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value == null || value === '') {
        continue
      }
      if (Array.isArray(value)) {
        for (const entry of value) {
          if (entry == null || entry === '') {
            continue
          }
          params.append(key, String(entry))
        }
        continue
      }
      params.set(key, String(value))
    }
  }
  else if (path.includes('?')) {
    new URLSearchParams(path.slice(path.indexOf('?') + 1)).forEach((value, key) => {
      params.append(key, value)
    })
  }

  const serialized = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join('&')

  return serialized ? `${pathname}?${serialized}` : pathname
}

type PublicCacheEntry<T> = {
  expiresAt: number
  value: T
}

export function readPublicBrowserCache<T>(key: string, now = Date.now()): T | null {
  if (!import.meta.client) {
    return null
  }
  try {
    const raw = sessionStorage.getItem(`${PUBLIC_CACHE_STORAGE_PREFIX}${key}`)
    if (!raw) {
      return null
    }
    const parsed = JSON.parse(raw) as PublicCacheEntry<T>
    if (!parsed || typeof parsed.expiresAt !== 'number' || parsed.expiresAt <= now) {
      sessionStorage.removeItem(`${PUBLIC_CACHE_STORAGE_PREFIX}${key}`)
      return null
    }
    return parsed.value
  }
  catch {
    return null
  }
}

export function writePublicBrowserCache(key: string, value: unknown, now = Date.now()) {
  if (!import.meta.client) {
    return
  }
  try {
    const entry: PublicCacheEntry<unknown> = {
      expiresAt: now + PUBLIC_CACHE_TTL_MS,
      value,
    }
    sessionStorage.setItem(`${PUBLIC_CACHE_STORAGE_PREFIX}${key}`, JSON.stringify(entry))
  }
  catch {
    // Storage can be full or blocked; the next load will request again.
  }
}

export function clearPublicBrowserCache() {
  if (!import.meta.client) {
    return
  }
  try {
    const keys: string[] = []
    for (let index = 0; index < sessionStorage.length; index += 1) {
      const key = sessionStorage.key(index)
      if (key?.startsWith(PUBLIC_CACHE_STORAGE_PREFIX)) {
        keys.push(key)
      }
    }
    for (const key of keys) {
      sessionStorage.removeItem(key)
    }
  }
  catch {
    // Ignore storage access errors.
  }
}
