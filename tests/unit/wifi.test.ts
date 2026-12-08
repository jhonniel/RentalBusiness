import { describe, expect, it } from 'vitest'
import {
  normalizeWifiSecurity,
  readWifiNetwork,
  wifiPasswordProblem,
  wifiQrPayload,
  wifiSsidByteLength,
} from '../../utils/wifi'

describe('Wi-Fi network helpers', () => {
  it('builds the text a phone camera reads as "join this Wi-Fi"', () => {
    expect(wifiQrPayload({ ssid: 'JRY Guest', password: 'surfsup2026', security: 'wpa' }))
      .toBe('WIFI:S:JRY Guest;T:WPA;P:surfsup2026;;')
    expect(wifiQrPayload({ ssid: 'Old Router', password: 'abcde', security: 'wep' }))
      .toBe('WIFI:S:Old Router;T:WEP;P:abcde;;')
  })

  it('leaves the password out for an open network', () => {
    expect(wifiQrPayload({ ssid: 'Free Wi-Fi', password: null, security: 'open' })).toBe('WIFI:S:Free Wi-Fi;T:nopass;;')
    // A leftover password never ends up in the code of an open network.
    expect(wifiQrPayload({ ssid: 'Free Wi-Fi', password: 'leftover', security: 'open' })).toBe('WIFI:S:Free Wi-Fi;T:nopass;;')
  })

  it('escapes the characters that have a meaning inside the code', () => {
    expect(wifiQrPayload({ ssid: 'Shop; "Back" room', password: 'a:b,c\\d;e', security: 'wpa' }))
      .toBe('WIFI:S:Shop\\; \\"Back\\" room;T:WPA;P:a\\:b\\,c\\\\d\\;e;;')
  })

  it('reads a stored network and drops one that is not complete', () => {
    expect(readWifiNetwork({ ssid: ' JRY Guest ', password: 'surfsup2026', security: 'wpa' }))
      .toEqual({ ssid: 'JRY Guest', password: 'surfsup2026', security: 'wpa' })
    expect(readWifiNetwork({ ssid: 'Free Wi-Fi', password: 'ignored', security: 'open' }))
      .toEqual({ ssid: 'Free Wi-Fi', password: null, security: 'open' })
    expect(readWifiNetwork({ ssid: null, password: 'surfsup2026', security: 'wpa' })).toBeNull()
    expect(readWifiNetwork({ ssid: '   ', password: 'surfsup2026', security: 'wpa' })).toBeNull()
    expect(readWifiNetwork({ ssid: 'JRY Guest', password: null, security: 'wpa' })).toBeNull()
    // Columns that are not in the database yet.
    expect(readWifiNetwork({})).toBeNull()
  })

  it('falls back to a password network for an unknown kind', () => {
    expect(normalizeWifiSecurity('wep')).toBe('wep')
    expect(normalizeWifiSecurity('wpa9')).toBe('wpa')
    expect(normalizeWifiSecurity(null)).toBe('wpa')
    expect(readWifiNetwork({ ssid: 'JRY Guest', password: 'surfsup2026', security: 'nonsense' })?.security).toBe('wpa')
  })

  it('checks the password against the kind of network', () => {
    expect(wifiPasswordProblem('wpa', 'surfsup2026')).toBeNull()
    expect(wifiPasswordProblem('wpa', 'short')).toContain('8 to 63')
    expect(wifiPasswordProblem('wpa', 'x'.repeat(64))).toContain('8 to 63')
    expect(wifiPasswordProblem('wpa', '')).toContain('Add the Wi-Fi password')
    expect(wifiPasswordProblem('wpa', null)).toContain('Add the Wi-Fi password')
    expect(wifiPasswordProblem('wep', 'abcde')).toBeNull()
    expect(wifiPasswordProblem('wep', 'abcd')).toContain('5 to 26')
    expect(wifiPasswordProblem('open', null)).toBeNull()
    expect(wifiPasswordProblem('open', 'anything')).toBeNull()
  })

  it('counts a network name in bytes, as routers do', () => {
    expect(wifiSsidByteLength('JRY Guest')).toBe(9)
    expect(wifiSsidByteLength('Café')).toBe(5)
    expect(wifiSsidByteLength('🏄')).toBe(4)
  })
})
