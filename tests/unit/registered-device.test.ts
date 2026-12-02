import { describe, expect, it } from 'vitest'
import { qrSvg } from '../../utils/qr'
import {
  createDevicePublicCode,
  deviceCustomerGreeting,
  deviceCustomerGreetingParts,
  deviceLookupPageUrl,
  deviceLookupPath,
  devicePagePath,
  isDeviceAssignmentHolding,
  isDevicePublicCode,
  manilaDayPeriod,
  mergeBagContentsWithAddons,
  normalizeDevicePublicCode,
  parseBagContents,
  rankMostRentedDevices,
  rentalCodeMatchesAssignment,
  resolveBagContents,
  toPublicDeviceLockedPreview,
  toPublicDevicePage,
  toPublicRegisteredDevice,
  wifiJoinUri,
} from '../../utils/registered-device'
import { registeredDeviceInputSchema, unlockDeviceSchema } from '../../utils/registered-device-validation'

describe('registered devices', () => {
  it('builds a permanent public code and path', () => {
    const code = createDevicePublicCode()
    expect(isDevicePublicCode(code)).toBe(true)
    expect(normalizeDevicePublicCode(` ${code.toUpperCase()} `)).toBe(code)
    expect(devicePagePath(code)).toBe(`/devices/${code}`)
    const branded = qrSvg(`https://jryrentals.com${devicePagePath(code)}`, { withLogo: true })
    expect(branded).toContain('<svg')
    expect(branded).toContain('/logo.png')
    expect(branded).toContain('<image')
  })

  it('builds the shared Settings device lookup URL', () => {
    expect(deviceLookupPath()).toBe('/devices/lookup')
    expect(deviceLookupPageUrl('https://jryrentals.com/')).toBe('https://jryrentals.com/devices/lookup')
    const branded = qrSvg(deviceLookupPageUrl('https://jryrentals.com'), { withLogo: true })
    expect(branded).toContain('<svg')
    expect(branded).toContain('/logo.png')
  })

  it('rejects invalid device codes', () => {
    expect(isDevicePublicCode('jry-abc123')).toBe(false)
    expect(isDevicePublicCode('device-12345678')).toBe(false)
  })

  it('uses device bag contents over product accessories', () => {
    expect(resolveBagContents(['Router', 'Cable'], ['Kit item'])).toEqual(['Router', 'Cable'])
    expect(resolveBagContents([], ['Stand', 'Tripod'])).toEqual(['Stand', 'Tripod'])
    expect(parseBagContents(['  ', 'Lens', null])).toEqual(['Lens'])
  })

  it('merges rental add-ons into bag contents without duplicates', () => {
    expect(mergeBagContentsWithAddons(
      ['Dish', 'Router'],
      ['Tripod', 'router', 'Extra battery × 2'],
    )).toEqual(['Dish', 'Router', 'Tripod', 'Extra battery × 2'])
  })

  it('maps admin and public payloads without database ids', () => {
    const row = {
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      public_code: 'jry-dev-abcdefghij',
      label: 'Starlink Mini Bag A',
      asset_code: 'SL-001',
      serial_number: 'SN-9',
      condition: 'good',
      status: 'available' as const,
      bag_pin: '4321',
      wifi_name: 'JRY-Mini-A',
      wifi_password: 'secretwifi',
      bag_contents: ['Dish', 'Router'],
      notes: null,
      updated_at: null,
      products: {
        uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        name: 'Starlink Mini',
        sku: 'STAR-MINI',
        included_accessories: ['Default kit'],
      },
    }

    const admin = toPublicRegisteredDevice(row, {
      siteUrl: 'https://jryrentals.com',
      usageCount: 3,
      assignment: {
        uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        assigned_at: '2026-11-20T02:00:00.000Z',
        released_at: null,
        rental_requests: {
          uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          code: 'JRY-20261120-00001',
          starts_on: '2026-11-20',
          ends_on: '2026-11-22',
          status: 'active',
          profiles: { first_name: 'Ana', last_name: 'Cruz' },
        },
      },
    })

    expect(admin).toMatchObject({
      uuid: row.uuid,
      publicCode: 'jry-dev-abcdefghij',
      pageUrl: 'https://jryrentals.com/devices/jry-dev-abcdefghij',
      bagContents: ['Dish', 'Router'],
      usageCount: 3,
      assignment: {
        customerName: 'Ana Cruz',
        rentalCode: 'JRY-20261120-00001',
      },
    })
    expect(JSON.stringify(admin)).not.toMatch(/"id":/)

    const page = toPublicDevicePage(row, {
      uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      assigned_at: '2026-11-20T02:00:00.000Z',
      released_at: null,
      rental_requests: {
        uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        code: 'JRY-20261120-00001',
        starts_on: '2026-11-20',
        ends_on: '2026-11-22',
        return_at: '2026-11-22T05:00:00.000Z',
        status: 'active',
        profiles: { first_name: 'Ana', last_name: 'Cruz' },
      },
    })
    expect(page.booking?.customerName).toBe('Ana Cruz')
    expect(page.booking?.customerFirstName).toBe('Ana')
    expect(page.booking?.returnAt).toBe('2026-11-22T05:00:00.000Z')
    expect(page.bagPin).toBe('4321')
    expect(page.wifiPassword).toBe('secretwifi')
  })

  it('greets by Manila time of day and first name', () => {
    expect(manilaDayPeriod(new Date('2026-11-26T01:00:00.000Z'))).toBe('Morning') // 9:00 PH
    expect(manilaDayPeriod(new Date('2026-11-26T06:00:00.000Z'))).toBe('Afternoon') // 14:00 PH
    expect(manilaDayPeriod(new Date('2026-11-26T12:00:00.000Z'))).toBe('Evening') // 20:00 PH
    expect(deviceCustomerGreeting('Dale', new Date('2026-11-26T01:00:00.000Z'))).toBe('Good Morning, Dale')
    expect(deviceCustomerGreeting(null, new Date('2026-11-26T06:00:00.000Z'))).toBe('Good Afternoon')
    expect(deviceCustomerGreetingParts('Dale', new Date('2026-11-26T01:00:00.000Z'))).toEqual({
      period: 'Morning',
      salutation: 'Good Morning',
      firstName: 'Dale',
    })
  })

  it('builds a WIFI join URI for mobile connect', () => {
    expect(wifiJoinUri('JRY_RENTALS 3', 'JRYRENTAL2026!')).toBe(
      'WIFI:T:WPA;S:JRY_RENTALS 3;P:JRYRENTAL2026!;;',
    )
    expect(wifiJoinUri('Cafe;Guest', 'a:b')).toBe('WIFI:T:WPA;S:Cafe\\;Guest;P:a\\:b;;')
  })

  it('validates device create payloads', () => {
    expect(registeredDeviceInputSchema.parse({
      productUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      label: 'Bag A',
      assetCode: 'BAG-A',
      bagContents: ['Router'],
    }).assetCode).toBe('BAG-A')
  })

  it('frees devices after the rental window while still allowing past usage records', () => {
    const now = new Date('2026-11-25T12:00:00+08:00')
    expect(isDeviceAssignmentHolding({
      status: 'active',
      ends_on: '2026-11-26',
      return_at: '2026-11-26T05:00:00.000Z',
    }, now)).toBe(true)
    expect(isDeviceAssignmentHolding({
      status: 'completed',
      ends_on: '2026-11-20',
      return_at: '2026-11-20T05:00:00.000Z',
    }, now)).toBe(false)
    expect(isDeviceAssignmentHolding({
      status: 'active',
      ends_on: '2026-11-20',
      return_at: '2026-11-20T05:00:00.000Z',
    }, now)).toBe(false)
  })

  it('matches unlock booking codes to the assigned rental only', () => {
    expect(rentalCodeMatchesAssignment('jry-20261120-00001', 'JRY-20261120-00001')).toBe(true)
    expect(rentalCodeMatchesAssignment('LUM-20261120-00001', 'JRY-20261120-00001')).toBe(true)
    expect(rentalCodeMatchesAssignment('JRY-20261120-00099', 'JRY-20261120-00001')).toBe(false)
    expect(unlockDeviceSchema.parse({ rentalCode: ' jry-20261120-00001 ' }).rentalCode).toBe('JRY-20261120-00001')
    expect(() => unlockDeviceSchema.parse({ rentalCode: 'not-a-code' })).toThrow()
  })

  it('locks the public preview without bag or Wi‑Fi secrets', () => {
    const preview = toPublicDeviceLockedPreview({
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      public_code: 'jry-dev-abcdefghij',
      label: 'Starlink Mini Bag A',
      asset_code: 'SL-001',
      serial_number: 'SN-9',
      condition: 'good',
      status: 'available',
      bag_pin: '4321',
      wifi_name: 'JRY-Mini-A',
      wifi_password: 'secretwifi',
      bag_contents: ['Dish'],
      notes: null,
      updated_at: null,
      products: {
        uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        name: 'Starlink Mini',
        sku: 'STAR-MINI',
        included_accessories: [],
      },
    })
    expect(preview).toEqual({
      locked: true,
      label: 'Starlink Mini Bag A',
      productName: 'Starlink Mini',
    })
    expect(JSON.stringify(preview)).not.toMatch(/4321|secretwifi|Dish/)
  })

  it('ranks most rented devices by lifetime assignments', () => {
    const ranked = rankMostRentedDevices([
      { equipmentAssetId: 1, uuid: 'a', label: 'Bag A', assetCode: 'A-1', productName: 'Starlink Mini' },
      { equipmentAssetId: 1, uuid: 'a', label: 'Bag A', assetCode: 'A-1', productName: 'Starlink Mini' },
      { equipmentAssetId: 1, uuid: 'a', label: 'Bag A', assetCode: 'A-1', productName: 'Starlink Mini' },
      { equipmentAssetId: 2, uuid: 'b', label: 'Bag B', assetCode: 'B-1', productName: 'Starlink Mini' },
      { equipmentAssetId: 3, uuid: 'c', label: null, assetCode: 'C-1', productName: 'DJI Mini' },
    ], 2)
    expect(ranked).toHaveLength(2)
    expect(ranked[0]).toMatchObject({ uuid: 'a', label: 'Bag A', rentals: 3 })
    expect(ranked[1]).toMatchObject({ uuid: 'b', label: 'Bag B', rentals: 1 })
  })
})
