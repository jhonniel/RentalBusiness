import type { H3Event } from 'h3'
import { getCurrentProfile, requireProfileId, requireUser } from './auth'
import { getAuthenticatedSupabaseClient } from './supabase'

export async function requireUserClient(event: H3Event) {
  const user = await requireUser(event)
  const profile = await getCurrentProfile(event)
  const client = await getAuthenticatedSupabaseClient(event)
  const profileId = await requireProfileId(event)
  return { user, profile, client, profileId }
}
