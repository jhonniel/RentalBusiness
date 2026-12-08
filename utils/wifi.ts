export type WifiSecurity = 'wpa' | 'wep' | 'open'

/** A Wi-Fi network a visitor can join. `password` is null for an open network. */
export interface WifiNetwork {
  ssid: string
  password: string | null
  security: WifiSecurity
}

export const WIFI_SECURITIES: Array<{ key: WifiSecurity, label: string }> = [
  { key: 'wpa', label: 'With a password (most Wi-Fi)' },
  { key: 'wep', label: 'With a password, old WEP router' },
  { key: 'open', label: 'No password' },
]

/** A network name can be up to 32 bytes; letters with accents and emoji take more than one. */
export const WIFI_SSID_MAX_BYTES = 32
export const WIFI_PASSWORD_MIN_LENGTH = 8
export const WIFI_PASSWORD_MAX_LENGTH = 63
/** WEP keys are 5 or 13 characters, or 10 or 26 hex digits. */
export const WIFI_WEP_PASSWORD_MIN_LENGTH = 5
export const WIFI_WEP_PASSWORD_MAX_LENGTH = 26

const SECURITY_KEYS = new Set<string>(WIFI_SECURITIES.map(item => item.key))

export function normalizeWifiSecurity(value: unknown): WifiSecurity {
  return typeof value === 'string' && SECURITY_KEYS.has(value) ? value as WifiSecurity : 'wpa'
}

export function wifiSsidByteLength(ssid: string) {
  return new TextEncoder().encode(ssid).length
}

/** Why a password does not fit the kind of network, or null when it does. */
export function wifiPasswordProblem(security: WifiSecurity, password: string | null | undefined) {
  if (security === 'open') {
    return null
  }
  const length = (password ?? '').length
  if (!length) {
    return 'Add the Wi-Fi password, or choose "No password".'
  }
  if (security === 'wep') {
    return length < WIFI_WEP_PASSWORD_MIN_LENGTH || length > WIFI_WEP_PASSWORD_MAX_LENGTH
      ? `A WEP password has ${WIFI_WEP_PASSWORD_MIN_LENGTH} to ${WIFI_WEP_PASSWORD_MAX_LENGTH} characters.`
      : null
  }
  return length < WIFI_PASSWORD_MIN_LENGTH || length > WIFI_PASSWORD_MAX_LENGTH
    ? `A Wi-Fi password has ${WIFI_PASSWORD_MIN_LENGTH} to ${WIFI_PASSWORD_MAX_LENGTH} characters.`
    : null
}

/**
 * Reads a stored network. Null when there is no name, or when a password is needed but missing,
 * so a half-filled network never reaches a visitor.
 */
export function readWifiNetwork(value: {
  ssid?: string | null
  password?: string | null
  security?: string | null
}): WifiNetwork | null {
  const ssid = typeof value.ssid === 'string' ? value.ssid.trim() : ''
  if (!ssid) {
    return null
  }
  const security = normalizeWifiSecurity(value.security)
  if (security === 'open') {
    return { ssid, password: null, security }
  }
  const password = typeof value.password === 'string' ? value.password : ''
  return password ? { ssid, password, security } : null
}

/** Characters with a meaning inside a Wi-Fi QR code are written with a backslash in front. */
function escapeWifiQrText(text: string) {
  return text.replace(/[\\;,:"]/g, char => `\\${char}`)
}

/**
 * The text a phone camera understands as "join this Wi-Fi", for a QR code.
 * Example: WIFI:S:JRY Guest;T:WPA;P:surfsup2026;;
 */
export function wifiQrPayload(network: WifiNetwork) {
  const parts = [`S:${escapeWifiQrText(network.ssid)}`]
  if (network.security === 'open' || !network.password) {
    parts.push('T:nopass')
  }
  else {
    parts.push(`T:${network.security === 'wep' ? 'WEP' : 'WPA'}`, `P:${escapeWifiQrText(network.password)}`)
  }
  return `WIFI:${parts.join(';')};;`
}
