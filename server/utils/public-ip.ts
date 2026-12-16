import type { H3Event } from 'h3'
import { publicIpAddress } from '../../utils/public-ip'

/** Public client IP from the request. Private and loopback addresses are dropped. */
export function requestPublicIp(event: H3Event): string | null {
  return publicIpAddress(getRequestIP(event, { xForwardedFor: true }))
}
