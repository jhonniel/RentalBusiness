import { isUsableSecret } from './env'

export const SUPABASE_MODULE_FALLBACK_URL = 'https://placeholder.supabase.co'
export const SUPABASE_MODULE_FALLBACK_KEY = 'sb_publishable_placeholder'

/** True for Supabase keys that bypass row-level security and must never reach the browser. */
export function isPrivilegedSupabaseKey(key?: string) {
  const value = String(key || '').trim()
  if (value.startsWith('sb_secret_')) {
    return true
  }
  const payload = value.split('.')[1]
  if (!payload) {
    return false
  }
  try {
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    return (JSON.parse(json) as { role?: unknown }).role === 'service_role'
  }
  catch {
    return false
  }
}

export function hasUsableSupabaseConfig(url?: string, anonKey?: string): boolean {
  return isUsableSecret(url) && isUsableSecret(anonKey) && !isPrivilegedSupabaseKey(anonKey)
}

export function supabaseModuleUrl(url?: string) {
  return isUsableSecret(url) ? url : SUPABASE_MODULE_FALLBACK_URL
}

export function supabaseModuleKey(key?: string) {
  return isUsableSecret(key) && !isPrivilegedSupabaseKey(key) ? key : SUPABASE_MODULE_FALLBACK_KEY
}
