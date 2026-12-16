import { describe, expect, it } from 'vitest'
import { countryName, normalizeCountryCode } from '../../utils/ip-country'
import { isPublicIpAddress, publicIpAddress } from '../../utils/public-ip'
import { sanitizeVisitPath } from '../../utils/public-ip'

describe('public IP filter', () => {
  it('keeps routable public addresses and drops private or local ones', () => {
    expect(publicIpAddress('203.0.113.10')).toBe('203.0.113.10')
    expect(publicIpAddress('::ffff:8.8.8.8')).toBe('8.8.8.8')
    expect(isPublicIpAddress('2001:4860:4860::8888')).toBe(true)

    expect(publicIpAddress('127.0.0.1')).toBeNull()
    expect(publicIpAddress('::1')).toBeNull()
    expect(publicIpAddress('192.168.1.20')).toBeNull()
    expect(publicIpAddress('10.0.0.8')).toBeNull()
    expect(publicIpAddress('172.16.4.1')).toBeNull()
    expect(publicIpAddress('169.254.1.1')).toBeNull()
    expect(publicIpAddress('100.64.0.1')).toBeNull()
    expect(publicIpAddress('fd12:3456:789a::1')).toBeNull()
    expect(publicIpAddress('fe80::1')).toBeNull()
    expect(publicIpAddress('not-an-ip')).toBeNull()
  })

  it('keeps storefront paths and drops admin or API paths', () => {
    expect(sanitizeVisitPath('/products/starlink-mini')).toBe('/products/starlink-mini')
    expect(sanitizeVisitPath('/admin/visits')).toBeNull()
    expect(sanitizeVisitPath('/api/visits')).toBeNull()
    expect(sanitizeVisitPath('https://evil.example')).toBeNull()
  })

  it('turns a country code into a country name', () => {
    expect(normalizeCountryCode('ph')).toBe('PH')
    expect(normalizeCountryCode('XX')).toBeNull()
    expect(countryName('PH')).toBe('Philippines')
    expect(countryName('US')).toBe('United States')
    expect(countryName('')).toBeNull()
  })
})
