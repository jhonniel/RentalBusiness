import { describe, expect, it } from 'vitest'
import {
  LOGIN_ATTEMPT_LIMIT,
  LOGIN_LOCK_MS,
  isInvalidLoginMessage,
  isLoginLockMessage,
  loginAttemptState,
  loginLockUntilMs,
  nextLoginFailure,
  normalizeLoginEmail,
} from '../../utils/login-attempts'

describe('login attempt lock', () => {
  const now = new Date('2026-12-27T06:00:00.000Z')

  it('normalizes the sign-in email', () => {
    expect(normalizeLoginEmail('  Ana@Example.com ')).toBe('ana@example.com')
  })

  it('locks the account on the fifth failed password', () => {
    let failedCount = 0
    for (let attempt = 1; attempt < LOGIN_ATTEMPT_LIMIT; attempt += 1) {
      const next = nextLoginFailure(failedCount, now)
      expect(next.lockedUntil).toBeNull()
      failedCount = next.failedCount
    }

    const locked = nextLoginFailure(failedCount, now)
    expect(locked.failedCount).toBe(5)
    expect(locked.lockedUntil).toBe(new Date(now.getTime() + LOGIN_LOCK_MS).toISOString())
    expect(loginAttemptState(locked, now).locked).toBe(true)
  })

  it('opens sign-in again after the five minute wait', () => {
    const locked = nextLoginFailure(4, now)
    const later = new Date(now.getTime() + LOGIN_LOCK_MS)
    expect(loginAttemptState(locked, later)).toEqual({
      failedCount: 0,
      lockedUntil: null,
      locked: false,
    })
  })

  it('counts only invalid password replies as a failed attempt', () => {
    expect(isInvalidLoginMessage('Invalid login credentials')).toBe(true)
    expect(isInvalidLoginMessage('Email not confirmed')).toBe(false)
  })

  it('reads the five minute lock so Sign in can stay disabled', () => {
    expect(isLoginLockMessage('Too many attempts. Please wait and try again.')).toBe(true)
    expect(isLoginLockMessage('Email or password is incorrect.')).toBe(false)
    expect(loginLockUntilMs('2026-12-27T06:05:00.000Z')).toBe(Date.parse('2026-12-27T06:05:00.000Z'))
    expect(loginLockUntilMs(null)).toBe(0)
  })
})
