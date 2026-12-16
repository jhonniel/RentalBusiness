const COUNTRY_CODE = /^[A-Z]{2}$/

/** ISO 3166-1 alpha-2, or null when the value is missing or not a country. */
export function normalizeCountryCode(value: string | null | undefined): string | null {
  const code = String(value || '').trim().toUpperCase()
  if (!COUNTRY_CODE.test(code) || code === 'XX' || code === 'T1') {
    return null
  }
  return code
}

export function countryName(code: string | null | undefined): string | null {
  const normalized = normalizeCountryCode(code)
  if (!normalized) {
    return null
  }
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(normalized) || normalized
  }
  catch {
    return normalized
  }
}
