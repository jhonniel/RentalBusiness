import { COOKIE_CONSENT_STORAGE_KEY, CURRENT_COOKIE_POLICY_VERSION } from './constants'

declare global {
  interface Window {
    dataLayer?: unknown[]
    gtag?: (...args: unknown[]) => void
    __jryGtmLoaded?: boolean
  }
}

/** True when the visitor has accepted the current Cookie Policy version. */
export function hasCookieConsent(): boolean {
  if (!import.meta.client) {
    return false
  }
  try {
    const raw = window.localStorage.getItem(COOKIE_CONSENT_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) as { version?: string } : null
    return parsed?.version === CURRENT_COOKIE_POLICY_VERSION
  }
  catch {
    return false
  }
}

/**
 * Loads Google Tag Manager after cookie consent.
 * Matches the shop’s GTM snippet: async gtm.js + dataLayer / gtag bootstrap.
 */
export function loadGoogleTagManager(containerId: string) {
  if (!import.meta.client) {
    return
  }
  const id = String(containerId || '').trim()
  if (!id || window.__jryGtmLoaded) {
    return
  }
  window.__jryGtmLoaded = true
  window.dataLayer = window.dataLayer || []
  window.gtag = function gtag() {
    // Same bootstrap Google ships: push the Arguments object, not a plain array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer!.push(arguments)
  }
  window.gtag('js', new Date())

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`
  document.head.appendChild(script)
}
