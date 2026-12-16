/** Strip IPv6-mapped IPv4 (`::ffff:1.2.3.4`) and surrounding brackets. */
export function normalizeIpAddress(value: string | null | undefined): string | null {
  const raw = String(value || '').trim().replace(/^\[|\]$/g, '')
  if (!raw) {
    return null
  }
  const mapped = raw.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i)
  return mapped?.[1] ?? raw
}

function ipv4Octets(ip: string): number[] | null {
  const parts = ip.split('.')
  if (parts.length !== 4) {
    return null
  }
  const octets = parts.map(part => Number(part))
  if (octets.some(part => !Number.isInteger(part) || part < 0 || part > 255)) {
    return null
  }
  return octets
}

/** True for a routable public address. Loopback, LAN, and link-local are rejected. */
export function isPublicIpAddress(value: string | null | undefined): boolean {
  const ip = normalizeIpAddress(value)
  if (!ip) {
    return false
  }

  const v4 = ipv4Octets(ip)
  if (v4) {
    const [a, b] = v4
    if (a === 0 || a === 10 || a === 127) {
      return false
    }
    if (a === 169 && b === 254) {
      return false
    }
    if (a === 172 && b >= 16 && b <= 31) {
      return false
    }
    if (a === 192 && b === 168) {
      return false
    }
    if (a === 100 && b >= 64 && b <= 127) {
      return false
    }
    if (a >= 224) {
      return false
    }
    return true
  }

  if (!ip.includes(':') || !/^[0-9a-f:]+$/i.test(ip)) {
    return false
  }

  const lower = ip.toLowerCase()
  if (lower === '::1' || lower === '::') {
    return false
  }

  const firstHextet = lower.startsWith('::') ? 0 : Number.parseInt(lower.split(':')[0] || '0', 16)
  if (!Number.isFinite(firstHextet)) {
    return false
  }
  // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
  if ((firstHextet & 0xfe00) === 0xfc00) {
    return false
  }
  if ((firstHextet & 0xffc0) === 0xfe80) {
    return false
  }
  if ((firstHextet & 0xff00) === 0xff00) {
    return false
  }
  return true
}

export function publicIpAddress(value: string | null | undefined): string | null {
  const ip = normalizeIpAddress(value)
  return ip && isPublicIpAddress(ip) ? ip : null
}

/** Storefront path only. Admin and API paths are not logged. */
export function sanitizeVisitPath(value: unknown): string | null {
  const path = String(value || '').trim()
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 200) {
    return null
  }
  if (path.startsWith('/admin') || path.startsWith('/api')) {
    return null
  }
  return path.split('?')[0] || null
}
