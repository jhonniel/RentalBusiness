import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

function untyped(client: Client) {
  return client as unknown as SupabaseClient
}

function isMissingTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function isMissingCountryColumn(error: { code?: string, message?: string } | null) {
  return error?.code === 'PGRST204' || Boolean(error?.message?.includes('country_code'))
}

export interface SiteVisitRow {
  uuid: string
  ip_address: string
  country_code?: string | null
  path: string
  created_at: string
  profiles: { uuid: string, first_name: string | null, last_name: string | null } | { uuid: string, first_name: string | null, last_name: string | null }[] | null
}

export async function findRecentSiteVisit(
  client: Client,
  input: { ipAddress: string, path: string, sinceIso: string },
) {
  const { data, error } = await untyped(client)
    .from('site_visits')
    .select('uuid')
    .eq('ip_address', input.ipAddress)
    .eq('path', input.path)
    .gte('created_at', input.sinceIso)
    .limit(1)
    .maybeSingle()

  if (isMissingTable(error)) {
    return { missing: true as const, row: null }
  }
  if (error) {
    throw new AppError('We could not save that visit.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return { missing: false as const, row: data }
}

export async function insertSiteVisit(
  client: Client,
  input: { ipAddress: string, path: string, profileId?: number | null, countryCode?: string | null },
) {
  const row = {
    ip_address: input.ipAddress,
    path: input.path,
    profile_id: input.profileId ?? null,
    country_code: input.countryCode ?? null,
  }

  const first = await untyped(client)
    .from('site_visits')
    .insert(row)

  if (isMissingTable(first.error)) {
    return false
  }
  if (first.error && isMissingCountryColumn(first.error)) {
    const retry = await untyped(client)
      .from('site_visits')
      .insert({
        ip_address: input.ipAddress,
        path: input.path,
        profile_id: input.profileId ?? null,
      })
    if (isMissingTable(retry.error)) {
      return false
    }
    if (retry.error) {
      throw new AppError('We could not save that visit.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: retry.error })
    }
    return true
  }
  if (first.error) {
    throw new AppError('We could not save that visit.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: first.error })
  }
  return true
}

export async function listSiteVisits(
  client: Client,
  input: { search?: string, from: number, to: number },
) {
  const search = input.search?.trim().replaceAll(/[%_,]/g, '')
  const withCountry = await runSiteVisitList(client, {
    search,
    from: input.from,
    to: input.to,
    includeCountry: true,
  })
  if (!withCountry.missingColumn) {
    return withCountry
  }
  return runSiteVisitList(client, {
    search,
    from: input.from,
    to: input.to,
    includeCountry: false,
  })
}

async function runSiteVisitList(
  client: Client,
  input: { search?: string, from: number, to: number, includeCountry: boolean },
) {
  let query = untyped(client)
    .from('site_visits')
    .select(
      input.includeCountry
        ? 'uuid, ip_address, country_code, path, created_at, profiles(uuid, first_name, last_name)'
        : 'uuid, ip_address, path, created_at, profiles(uuid, first_name, last_name)',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range(input.from, input.to)

  const search = input.search
  if (search) {
    const looksLikeIp = /^[0-9a-fA-F:.]+$/.test(search)
    const looksLikeCountry = /^[A-Za-z]{2}$/.test(search)
    if (looksLikeIp) {
      query = query.or(`ip_address.eq.${search},path.ilike.%${search}%`)
    }
    else if (looksLikeCountry && input.includeCountry) {
      query = query.or(`country_code.eq.${search.toUpperCase()},path.ilike.%${search}%`)
    }
    else {
      query = query.ilike('path', `%${search}%`)
    }
  }

  const { data, error, count } = await query
  if (isMissingTable(error)) {
    return { missing: true as const, missingColumn: false as const, countryReady: false, rows: [] as SiteVisitRow[], total: 0 }
  }
  if (error && input.includeCountry && isMissingCountryColumn(error)) {
    return { missing: false as const, missingColumn: true as const, countryReady: false, rows: [] as SiteVisitRow[], total: 0 }
  }
  if (error) {
    throw new AppError('We could not load visits.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return {
    missing: false as const,
    missingColumn: false as const,
    countryReady: input.includeCountry,
    rows: (data ?? []) as SiteVisitRow[],
    total: count ?? 0,
  }
}
