import { createHash } from 'node:crypto'
import { consumeRateLimit } from '../repositories/rate-limit.repository'
import { AppError, ERROR_CODES } from '../utils/errors'
import { assertRateLimit } from '../utils/rate-limit'
import { getSupabaseAdminClient } from '../utils/supabase'

const RETRY_MS = 60_000
let unavailableUntil = 0

/** Counts one hit across every server instance. Falls back to this instance's memory. */
export async function takeSharedRateLimit(key: string, limit: number, windowMs: number): Promise<boolean> {
  if (Date.now() >= unavailableUntil) {
    let allowed: boolean | null
    try {
      const keyHash = createHash('sha256').update(key).digest('hex')
      allowed = await consumeRateLimit(getSupabaseAdminClient(), keyHash, limit, Math.max(1, Math.ceil(windowMs / 1000)))
    }
    catch {
      allowed = null
    }
    if (allowed !== null) {
      return allowed
    }
    unavailableUntil = Date.now() + RETRY_MS
  }

  try {
    assertRateLimit(`shared:${key}`, limit, windowMs)
    return true
  }
  catch {
    return false
  }
}

export async function assertSharedRateLimit(key: string, limit: number, windowMs: number) {
  if (!await takeSharedRateLimit(key, limit, windowMs)) {
    throw new AppError(
      'Too many attempts. Please wait and try again.',
      429,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }
}
