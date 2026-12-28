import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'

/** Counts one hit. Returns null when the shared counter is unavailable. */
export async function consumeRateLimit(
  client: SupabaseClient<Database>,
  keyHash: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean | null> {
  const { data, error } = await (client as unknown as SupabaseClient).rpc('consume_rate_limit', {
    p_key_hash: keyHash,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  })
  return error || typeof data !== 'boolean' ? null : data
}
