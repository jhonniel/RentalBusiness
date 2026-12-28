import type { H3Event } from 'h3'
import { requireAdmin, requireProfileId } from './auth'
import { getSupabaseAdminClient } from './supabase'

export async function requireAdminClient(event: H3Event) {
  const profile = await requireAdmin(event)
  const profileId = await requireProfileId(event)
  return { profile, client: getSupabaseAdminClient(), profileId }
}
