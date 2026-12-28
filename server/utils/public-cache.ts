import { PUBLIC_CACHE_TTL_MS, publicCacheKey } from '../../utils/public-cache'

type MemoryEntry = {
  expiresAt: number
  value: unknown
}

const MAX_ENTRIES = 500

const memory = new Map<string, MemoryEntry>()
const pending = new Map<string, Promise<unknown>>()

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
  memory.delete(key)
  if (memory.size >= MAX_ENTRIES) {
    for (const [entryKey, entry] of memory) {
      if (entry.expiresAt <= now) {
        memory.delete(entryKey)
      }
    }
    while (memory.size >= MAX_ENTRIES) {
      const oldest = memory.keys().next().value
      if (oldest === undefined) {
        break
      }
      memory.delete(oldest)
    }
  }
  memory.set(key, {
    expiresAt: now + PUBLIC_CACHE_TTL_MS,
    value,
  })
}

export function clearPublicMemoryCache() {
  memory.clear()
  pending.clear()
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
  const inFlight = pending.get(key)
  if (inFlight) {
    return inFlight as Promise<T>
  }
  const load: Promise<T> = loader().then((value) => {
    if (pending.get(key) === load) {
      writePublicMemoryCache(key, value)
    }
    return value
  }).finally(() => {
    if (pending.get(key) === load) {
      pending.delete(key)
    }
  })
  pending.set(key, load)
  return load
}
