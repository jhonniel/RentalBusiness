import { isUuid } from './slug'

export const COMMISSIONER_REFERRAL_STORAGE_KEY = 'jry-commissioner-referral'
export const COMMISSIONER_REFERRAL_QUERY = 'commissioner'

/** Alphabet matches generate_commissioner_referral_code() in Supabase. */
export const COMMISSIONER_REFERRAL_CODE_PATTERN = /^[abcdefghjkmnpqrstuvwxyz23456789]{6}$/i

/** Public share path: `/c/{referralCode}` (uuid still accepted for older links). */
export function commissionerBookingPath(referralToken: string) {
  return `/c/${referralToken}`
}

export function commissionerBookingUrl(siteOrigin: string, referralToken: string) {
  const origin = siteOrigin.replace(/\/$/, '') || 'http://localhost:3000'
  return `${origin}${commissionerBookingPath(referralToken)}`
}

/** Prefer short referral_code for share URLs; fall back to uuid if code is missing. */
export function commissionerShareToken(input: { referralCode?: string | null, uuid: string }) {
  const code = typeof input.referralCode === 'string' ? input.referralCode.trim().toLowerCase() : ''
  if (COMMISSIONER_REFERRAL_CODE_PATTERN.test(code)) {
    return code
  }
  return input.uuid
}

export function normalizeCommissionerReferralCode(value: unknown) {
  const next = typeof value === 'string' ? value.trim() : ''
  if (!next) {
    return null
  }
  if (isUuid(next)) {
    return next.toLowerCase()
  }
  const code = next.toLowerCase()
  return COMMISSIONER_REFERRAL_CODE_PATTERN.test(code) ? code : null
}

/** Session / booking payload keeps the commissioner uuid after /c/{token} resolves. */
export function normalizeCommissionerReferral(value: unknown) {
  const next = typeof value === 'string' ? value.trim() : ''
  return isUuid(next) ? next.toLowerCase() : null
}

export function rememberCommissionerReferral(commissionerUuid: string) {
  if (!import.meta.client) {
    return
  }
  const uuid = normalizeCommissionerReferral(commissionerUuid)
  if (!uuid) {
    return
  }
  try {
    sessionStorage.setItem(COMMISSIONER_REFERRAL_STORAGE_KEY, uuid)
  }
  catch {
    // Private browsing / blocked storage — query param on /rentals/new still works.
  }
}

export function readRememberedCommissionerReferral() {
  if (!import.meta.client) {
    return null
  }
  try {
    return normalizeCommissionerReferral(sessionStorage.getItem(COMMISSIONER_REFERRAL_STORAGE_KEY))
  }
  catch {
    return null
  }
}

export function clearRememberedCommissionerReferral() {
  if (!import.meta.client) {
    return
  }
  try {
    sessionStorage.removeItem(COMMISSIONER_REFERRAL_STORAGE_KEY)
  }
  catch {
    // ignore
  }
}

/** Prefer an explicit query/body uuid, else the remembered referral from a share link. */
export function resolveCommissionerReferral(explicit?: unknown) {
  return normalizeCommissionerReferral(explicit) || readRememberedCommissionerReferral()
}

export function withCommissionerReferralQuery(
  query: Record<string, string | number | undefined | null>,
  commissionerUuid?: string | null,
) {
  const uuid = normalizeCommissionerReferral(commissionerUuid) || readRememberedCommissionerReferral()
  if (!uuid) {
    return query
  }
  return {
    ...query,
    [COMMISSIONER_REFERRAL_QUERY]: uuid,
  }
}
