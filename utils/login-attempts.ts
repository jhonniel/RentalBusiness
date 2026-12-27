export const LOGIN_ATTEMPT_LIMIT = 5
export const LOGIN_LOCK_MS = 5 * 60_000
export const LOGIN_LOCK_MESSAGE = 'Too many attempts. Please wait and try again.'
export const LOGIN_INVALID_MESSAGE = 'Email or password is incorrect.'

export interface LoginAttemptState {
  failedCount: number
  lockedUntil: string | null
}

export function normalizeLoginEmail(email: string) {
  return email.trim().toLowerCase()
}

export function loginAttemptState(
  row: LoginAttemptState | null,
  now: Date,
): LoginAttemptState & { locked: boolean } {
  if (row?.lockedUntil) {
    const lockedUntil = Date.parse(row.lockedUntil)
    if (Number.isFinite(lockedUntil) && lockedUntil > now.getTime()) {
      return {
        failedCount: row.failedCount,
        lockedUntil: row.lockedUntil,
        locked: true,
      }
    }

    return { failedCount: 0, lockedUntil: null, locked: false }
  }

  return {
    failedCount: row?.failedCount ?? 0,
    lockedUntil: null,
    locked: false,
  }
}

export function nextLoginFailure(failedCount: number, now: Date): LoginAttemptState {
  const nextCount = failedCount + 1
  if (nextCount >= LOGIN_ATTEMPT_LIMIT) {
    return {
      failedCount: nextCount,
      lockedUntil: new Date(now.getTime() + LOGIN_LOCK_MS).toISOString(),
    }
  }

  return {
    failedCount: nextCount,
    lockedUntil: null,
  }
}

export function isInvalidLoginMessage(message: string) {
  const normalized = message.toLowerCase()
  return normalized.includes('invalid login') || normalized.includes('invalid credentials')
}

export function isLoginLockMessage(message: string) {
  return message.trim() === LOGIN_LOCK_MESSAGE
}

export function loginLockUntilMs(lockedUntil: string | null | undefined) {
  if (!lockedUntil) {
    return 0
  }

  const value = Date.parse(lockedUntil)
  return Number.isFinite(value) ? value : 0
}
