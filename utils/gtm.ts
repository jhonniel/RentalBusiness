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
 * Uses the official GTM bootstrap (`gtm.start` + `gtm.js`). A bare gtm.js tag
 * plus `gtag('js')` does not start the container.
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
  window.dataLayer.push({
    'gtm.start': Date.now(),
    event: 'gtm.js',
  })

  const script = document.createElement('script')
  script.async = true
  script.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(id)}`
  document.head.appendChild(script)
}
