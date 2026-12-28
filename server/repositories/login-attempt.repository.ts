import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { LoginAttemptState } from '../../utils/login-attempts'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

const memory = new Map<string, LoginAttemptState>()
const MAX_MEMORY_ATTEMPTS = 10_000

function rememberAttempt(emailHash: string, state: LoginAttemptState) {
  if (memory.size >= MAX_MEMORY_ATTEMPTS && !memory.has(emailHash)) {
    const oldest = memory.keys().next().value
    if (oldest !== undefined) {
      memory.delete(oldest)
    }
  }
  memory.set(emailHash, state)
}

function attemptsTable(client: Client) {
  return (client as unknown as SupabaseClient).from('login_attempts')
}

function isMissingLoginAttempts(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /login_attempts/i.test(text)
    && (error.code === '42P01' || error.code === 'PGRST204' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

export async function findLoginAttempt(client: Client | null, emailHash: string): Promise<LoginAttemptState | null> {
  if (!client) {
    return memory.get(emailHash) ?? null
  }

  const { data, error } = await attemptsTable(client)
    .select('failed_count, locked_until')
    .eq('email_hash', emailHash)
    .maybeSingle()

  if (error) {
    if (isMissingLoginAttempts(error)) {
      return memory.get(emailHash) ?? null
    }
    throw new AppError('We could not check sign-in attempts.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  if (!data) {
    return null
  }

  const row = data as { failed_count: number, locked_until: string | null }
  return {
    failedCount: row.failed_count,
    lockedUntil: row.locked_until,
  }
}

export async function saveLoginAttempt(client: Client | null, emailHash: string, state: LoginAttemptState) {
  if (!client) {
    rememberAttempt(emailHash, state)
    return
  }

  const { error } = await attemptsTable(client)
    .upsert({
      email_hash: emailHash,
      failed_count: state.failedCount,
      locked_until: state.lockedUntil,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'email_hash' })

  if (error) {
    if (isMissingLoginAttempts(error)) {
      rememberAttempt(emailHash, state)
      return
    }
    throw new AppError('We could not save that sign-in attempt.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
}

export async function clearLoginAttempt(client: Client | null, emailHash: string) {
  if (!client) {
    memory.delete(emailHash)
    return
  }

  const { error } = await attemptsTable(client)
    .delete()
    .eq('email_hash', emailHash)

  if (error) {
    if (isMissingLoginAttempts(error)) {
      memory.delete(emailHash)
      return
    }
    throw new AppError('We could not clear sign-in attempts.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  memory.delete(emailHash)
}
