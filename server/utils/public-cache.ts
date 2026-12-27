import { PUBLIC_CACHE_TTL_MS, publicCacheKey } from '../../utils/public-cache'

type MemoryEntry = {
  expiresAt: number
  value: unknown
}

const memory = new Map<string, MemoryEntry>()

export function readPublicMemoryCache<T>(key: string, now = Date.now()): T | null {
  const entry = memory.get(key)
  if (!entry) {
    return null
  }
  if (entry.expiresAt <= now) {
    memory.delete(key)
    return null
  }
  return entry.value as T
}

export function writePublicMemoryCache(key: string, value: unknown, now = Date.now()) {
  memory.set(key, {
    expiresAt: now + PUBLIC_CACHE_TTL_MS,
    value,
  })
}

export function clearPublicMemoryCache() {
  memory.clear()
}

export async function withPublicCache<T>(
  path: string,
  query: Record<string, unknown> | undefined,
  loader: () => Promise<T>,
): Promise<T> {
  const key = publicCacheKey(path, query)
  const cached = readPublicMemoryCache<T>(key)
  if (cached !== null) {
    return cached
  }
  const value = await loader()
  writePublicMemoryCache(key, value)
  return value
}
