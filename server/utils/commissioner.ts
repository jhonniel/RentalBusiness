import type { H3Event } from 'h3'
import { requireCommissioner, requireProfileId } from './auth'
import { getSupabaseAdminClient } from './supabase'

export async function requireCommissionerClient(event: H3Event) {
  const profile = await requireCommissioner(event)
  const profileId = await requireProfileId(event)
  return { profile, client: getSupabaseAdminClient(), profileId }
}
