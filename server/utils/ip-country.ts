import type { H3Event } from 'h3'
import { countryName, normalizeCountryCode } from '../../utils/ip-country'
import { publicIpAddress } from '../../utils/public-ip'

const lookupCache = new Map<string, { code: string | null, expiresAt: number }>()
const LOOKUP_TTL_MS = 24 * 60 * 60 * 1000

const MAX_LOOKUPS = 5_000

function headerCountry(event: H3Event): string | null {
  if (process.env.VERCEL) {
    return normalizeCountryCode(getHeader(event, 'x-vercel-ip-country'))
  }
  return normalizeCountryCode(
    getHeader(event, 'x-vercel-ip-country')
    || getHeader(event, 'cf-ipcountry')
    || getHeader(event, 'x-country-code'),
  )
}

async function lookupCountryCode(ipAddress: string): Promise<string | null> {
  const cached = lookupCache.get(ipAddress)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.code
  }

  let code: string | null = null
  try {
    const response = await fetch(`https://get.geojs.io/v1/ip/country/${encodeURIComponent(ipAddress)}.json`, {
      signal: AbortSignal.timeout(2500),
    })
    if (response.ok) {
      const payload = await response.json() as { country?: string }
      code = normalizeCountryCode(payload.country)
    }
  }
  catch {
    code = null
  }

  if (lookupCache.size >= MAX_LOOKUPS) {
    lookupCache.clear()
  }
  lookupCache.set(ipAddress, { code, expiresAt: Date.now() + LOOKUP_TTL_MS })
  return code
}

/** Country for a public visitor IP. Uses the edge header when present, otherwise a server lookup. */
export async function resolveIpCountry(event: H3Event | null, ipAddress: string | null | undefined) {
  const ip = publicIpAddress(ipAddress)
  if (!ip) {
    return { countryCode: null, country: null }
  }

  const countryCode = (event ? headerCountry(event) : null) || await lookupCountryCode(ip)
  return {
    countryCode,
    country: countryName(countryCode),
  }
}
