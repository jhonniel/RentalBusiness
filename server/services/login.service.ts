import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { mapAuthError } from '../../utils/auth'
import {
  LOGIN_INVALID_MESSAGE,
  LOGIN_LOCK_MESSAGE,
  isInvalidLoginMessage,
  loginAttemptState,
  nextLoginFailure,
  normalizeLoginEmail,
} from '../../utils/login-attempts'
import { hasUsableSupabaseConfig } from '../../utils/supabase-config'
import { clearLoginAttempt, findLoginAttempt, saveLoginAttempt } from '../repositories/login-attempt.repository'
import { AppError, ERROR_CODES } from '../utils/errors'
import { getSupabaseAdminClient } from '../utils/supabase'

function hashLoginEmail(email: string) {
  return createHash('sha256').update(normalizeLoginEmail(email)).digest('hex')
}

function loginAttemptAdmin() {
  try {
    return getSupabaseAdminClient()
  }
  catch {
    return null
  }
}

function createPasswordSignInClient() {
  const config = useRuntimeConfig()
  const url = String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '')
  const anonKey = String(
    config.public.supabaseAnonKey
    || process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.NUXT_PUBLIC_SUPABASE_KEY
    || '',
  )

  if (!hasUsableSupabaseConfig(url, anonKey)) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
}

export async function loginLockStatus(emailInput: string) {
  const email = normalizeLoginEmail(emailInput)
  const state = loginAttemptState(
    await findLoginAttempt(loginAttemptAdmin(), hashLoginEmail(email)),
    new Date(),
  )

  return {
    locked: state.locked,
    lockedUntil: state.locked ? state.lockedUntil : null,
  }
}

const signInsInFlight = new Map<string, Promise<unknown>>()

/** Runs sign-ins for one email one at a time so parallel guesses cannot skip the lock. */
export async function signInWithPasswordLock(input: { email: string, password: string }) {
  const key = hashLoginEmail(input.email)
  const previous = signInsInFlight.get(key) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(() => attemptSignIn(input))
  signInsInFlight.set(key, run)
  try {
    return await run
  }
  finally {
    if (signInsInFlight.get(key) === run) {
      signInsInFlight.delete(key)
    }
  }
}

async function attemptSignIn(input: { email: string, password: string }) {
  const email = normalizeLoginEmail(input.email)
  const emailHash = hashLoginEmail(email)
  const admin = loginAttemptAdmin()
  const now = new Date()
  const state = loginAttemptState(await findLoginAttempt(admin, emailHash), now)

  if (state.locked) {
    throw new AppError(LOGIN_LOCK_MESSAGE, 429, ERROR_CODES.VALIDATION_ERROR)
  }

  const auth = createPasswordSignInClient()
  const { data, error } = await auth.auth.signInWithPassword({
    email,
    password: input.password,
  })

  if (!error && data.session?.access_token && data.session.refresh_token) {
    await clearLoginAttempt(admin, emailHash)
    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
    }
  }

  const message = error?.message || LOGIN_INVALID_MESSAGE
  if (isInvalidLoginMessage(message) || !error) {
    const next = nextLoginFailure(state.failedCount, now)
    await saveLoginAttempt(admin, emailHash, next)
    if (next.lockedUntil) {
      throw new AppError(LOGIN_LOCK_MESSAGE, 429, ERROR_CODES.VALIDATION_ERROR)
    }
    throw new AppError(LOGIN_INVALID_MESSAGE, 401, ERROR_CODES.UNAUTHORIZED)
  }

  throw new AppError(mapAuthError(message), 401, ERROR_CODES.UNAUTHORIZED, { cause: error })
}
