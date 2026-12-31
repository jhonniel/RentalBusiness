import { normalizeCommissionerReferralCode } from './commissioner-referral'

export function commissionerStorefrontName(input: {
  firstName?: string | null
  lastName?: string | null
}) {
  const name = [input.firstName, input.lastName]
    .map(part => String(part || '').trim())
    .filter(Boolean)
    .join(' ')
  return name || 'Commissioner'
}

export function commissionerStorefrontPath(token: string) {
  return `/c/${token}`
}

export function commissionerStorefrontItemPath(token: string, slug: string) {
  return `/c/${token}/${slug}`
}

/** Keep sign-in and booking on the commissioner storefront that started the visit. */
export function commissionerStorefrontPathFromRedirect(redirect: unknown) {
  const raw = Array.isArray(redirect) ? redirect[0] : redirect
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) {
    return null
  }

  try {
    const url = new URL(raw, 'https://jry.invalid')
    if (url.origin !== 'https://jry.invalid') {
      return null
    }

    const storefront = url.pathname.match(/^\/c\/([^/]+)/)
    const pathToken = normalizeCommissionerReferralCode(storefront?.[1] || '')
    if (pathToken) {
      return commissionerStorefrontPath(pathToken)
    }

    const host = normalizeCommissionerReferralCode(url.searchParams.get('host') || '')
    return host ? commissionerStorefrontPath(host) : null
  }
  catch {
    return null
  }
}
