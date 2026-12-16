import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { countryName } from '../../utils/ip-country'
import { sanitizeVisitPath } from '../../utils/public-ip'
import { requireUser } from '../utils/auth'
import { resolveIpCountry } from '../utils/ip-country'
import { requestPublicIp } from '../utils/public-ip'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findProfileIdentity } from '../repositories/profile.repository'
import {
  findRecentSiteVisit,
  insertSiteVisit,
  listSiteVisits,
} from '../repositories/site-visit.repository'

type Client = SupabaseClient<Database>

const DEDUPE_MS = 15 * 60 * 1000

async function optionalProfileId(event: H3Event, client: Client) {
  try {
    const user = await requireUser(event)
    const identity = await findProfileIdentity(client, user.sub)
    return identity?.id ?? null
  }
  catch {
    return null
  }
}

export async function recordSiteVisit(event: H3Event, pathInput: unknown) {
  const ipAddress = requestPublicIp(event)
  const path = sanitizeVisitPath(pathInput)
  if (!ipAddress || !path) {
    return { recorded: false }
  }

  const client = getSupabaseAdminClient()
  const recent = await findRecentSiteVisit(client, {
    ipAddress,
    path,
    sinceIso: new Date(Date.now() - DEDUPE_MS).toISOString(),
  })
  if (recent.missing || recent.row) {
    return { recorded: false }
  }

  const profileId = await optionalProfileId(event, client)
  const { countryCode } = await resolveIpCountry(event, ipAddress)
  const saved = await insertSiteVisit(client, { ipAddress, path, profileId, countryCode })
  return { recorded: saved }
}

export async function listAdminSiteVisits(
  client: Client,
  query: { search?: string, page: number, pageSize: number },
) {
  const from = (query.page - 1) * query.pageSize
  const result = await listSiteVisits(client, {
    search: query.search,
    from,
    to: from + query.pageSize - 1,
  })

  const items = await Promise.all(result.rows.map(async (row) => {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
    const name = profile
      ? `${profile.first_name || ''} ${profile.last_name || ''}`.trim()
      : ''
    const storedCode = row.country_code || null
    const resolved = storedCode
      ? { countryCode: storedCode, country: countryName(storedCode) }
      : await resolveIpCountry(null, String(row.ip_address))
    return {
      uuid: row.uuid,
      ipAddress: String(row.ip_address),
      countryCode: resolved.countryCode,
      country: resolved.country,
      path: row.path,
      createdAt: row.created_at,
      customer: profile
        ? { uuid: profile.uuid, name: name || 'Signed-in visitor' }
        : null,
    }
  }))

  return {
    ready: !result.missing,
    countryReady: result.countryReady,
    items,
    page: query.page,
    pageSize: query.pageSize,
    total: result.total,
  }
}
