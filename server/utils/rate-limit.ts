import { AppError, ERROR_CODES } from './errors'

interface Bucket {
  count: number
  resetAt: number
}

const MAX_BUCKETS = 20_000
const SWEEP_MS = 60_000

const buckets = new Map<string, Bucket>()
let lastSweepAt = 0

function sweep(now: number) {
  if (now - lastSweepAt < SWEEP_MS && buckets.size < MAX_BUCKETS) {
    return
  }
  lastSweepAt = now
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key)
    }
  }
  while (buckets.size >= MAX_BUCKETS) {
    const oldest = buckets.keys().next().value
    if (oldest === undefined) {
      break
    }
    buckets.delete(oldest)
  }
}

export function assertRateLimit(key: string, limit: number, windowMs: number) {
  const now = Date.now()
  sweep(now)
  const current = buckets.get(key)

  if (!current || current.resetAt <= now) {
    buckets.delete(key)
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return
  }

  if (current.count >= limit) {
    throw new AppError(
      'Too many attempts. Please wait and try again.',
      429,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }

  current.count += 1
}
