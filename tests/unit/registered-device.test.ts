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
  registeredDeviceDisplayStatus,
  rentalCodeMatchesAssignment,
  resolveBagContents,
  toPublicDeviceLockedPreview,
  toDeviceUsage,
  toPublicDevicePage,
  toRentalDeviceRecords,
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
    expect(admin.hosted).toBeNull()
    expect(registeredDeviceDisplayStatus(admin)).toBe('rented')
    expect(registeredDeviceDisplayStatus({ status: 'reserved', assignment: null })).toBe('reserved')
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
    expect(isDeviceAssignmentHolding({
      status: 'pending',
      ends_on: '2026-11-26',
      return_at: '2026-11-26T05:00:00.000Z',
    }, now)).toBe(true)
  })

  it('keeps a hosted commissioner on the admin device and paints rented after assignment', () => {
    const hosted = toPublicRegisteredDevice({
      uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      public_code: 'jry-dev-abcdefghij',
      label: 'Starlink Mini Bag H',
      asset_code: 'SKL-0008',
      serial_number: null,
      condition: 'good',
      status: 'available',
      bag_pin: null,
      wifi_name: null,
      wifi_password: null,
      bag_contents: null,
      notes: null,
      updated_at: null,
      products: {
        uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        name: 'Starlink Mini',
        sku: 'STAR-MINI',
        included_accessories: [],
      },
    }, {
      siteUrl: 'https://jryrentals.com',
      hosted: {
        commissionerUuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        commissionerName: 'Host',
      },
      assignment: {
        uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        assigned_at: '2026-12-30T02:00:00.000Z',
        released_at: null,
        rental_requests: {
          uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          code: 'JRY-20261230-00001',
          starts_on: '2026-12-30',
          ends_on: '2026-12-31',
          status: 'pending',
          profiles: { first_name: 'Ana', last_name: 'Cruz' },
        },
      },
    })

    expect(hosted.hosted).toEqual({
      commissionerUuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      commissionerName: 'Host',
    })
    expect(registeredDeviceDisplayStatus(hosted)).toBe('rented')
    expect(hosted.assignment?.rentalCode).toBe('JRY-20261230-00001')
    expect(JSON.stringify(hosted)).not.toMatch(/"id":/)
  })

  it('keeps released devices on the booking as a record, newest first', () => {
    const device = (uuid: string, label: string | null, assetCode: string) => ({
      uuid,
      public_code: 'jry-dev-abcdefgh',
      label,
      asset_code: assetCode,
      serial_number: null,
      condition: 'good',
      status: 'available' as const,
      bag_pin: '1234',
      wifi_name: 'JRY',
      wifi_password: 'secret-wifi',
      bag_contents: null,
      notes: null,
      updated_at: null,
      products: { uuid: 'p1', name: 'Starlink Mini', sku: 'SL-MINI' },
    })
    const records = toRentalDeviceRecords([
      // Still held by the booking: not a record yet.
      { uuid: 'a-held', assigned_at: '2026-12-06T01:00:00+00:00', released_at: null, equipment_assets: device('d3', 'Unit 3', 'SL-003') },
      { uuid: 'a-old', assigned_at: '2026-12-04T08:34:00+00:00', released_at: '2026-12-05T11:41:00+00:00', equipment_assets: [device('d4', null, 'SL-004')] },
      { uuid: 'a-new', assigned_at: '2026-12-05T11:45:00+00:00', released_at: '2026-12-08T03:06:00+00:00', equipment_assets: device('d2', 'Unit 2', 'SL-002') },
      // The device row could not be read: skipped instead of breaking the page.
      { uuid: 'a-lost', assigned_at: '2026-12-01T00:00:00+00:00', released_at: '2026-12-02T00:00:00+00:00', equipment_assets: null },
    ])
    expect(records).toEqual([
      { uuid: 'a-new', deviceUuid: 'd2', label: 'Unit 2', assetCode: 'SL-002', productName: 'Starlink Mini', assignedAt: '2026-12-05T11:45:00+00:00', releasedAt: '2026-12-08T03:06:00+00:00' },
      { uuid: 'a-old', deviceUuid: 'd4', label: null, assetCode: 'SL-004', productName: 'Starlink Mini', assignedAt: '2026-12-04T08:34:00+00:00', releasedAt: '2026-12-05T11:41:00+00:00' },
    ])
    // A record never carries the bag pin, Wi-Fi details, or internal ids.
    expect(JSON.stringify(records)).not.toMatch(/1234|secret-wifi|jry-dev-|"id"/)
  })

  it('lists who used a device: customer, booking, and when', () => {
    const rental = (code: string, status: string, firstName: string | null, lastName: string | null) => ({
      uuid: `r-${code}`,
      code,
      starts_on: '2026-12-05',
      ends_on: '2026-12-08',
      return_at: '2026-12-08T01:00:00+00:00',
      status,
      profiles: { first_name: firstName, last_name: lastName },
    })
    const usage = toDeviceUsage([
      { uuid: 'a1', assigned_at: '2026-12-08T03:17:39+00:00', released_at: null, rental_requests: rental('JRY-20261208-11111', 'active', 'Ana', 'Cruz') },
      { uuid: 'a2', assigned_at: '2026-12-05T11:45:00+00:00', released_at: '2026-12-08T03:06:00+00:00', rental_requests: [rental('JRY-20261205-28031', 'completed', null, null)] },
      // The booking could not be read: skipped instead of breaking the list.
      { uuid: 'a3', assigned_at: '2026-12-01T00:00:00+00:00', released_at: '2026-12-02T00:00:00+00:00', rental_requests: null },
    ])
    expect(usage).toEqual([
      {
        uuid: 'a1',
        rentalUuid: 'r-JRY-20261208-11111',
        rentalCode: 'JRY-20261208-11111',
        rentalStatus: 'active',
        customerName: 'Ana Cruz',
        startsOn: '2026-12-05',
        endsOn: '2026-12-08',
        assignedAt: '2026-12-08T03:17:39+00:00',
        releasedAt: null,
      },
      {
        uuid: 'a2',
        rentalUuid: 'r-JRY-20261205-28031',
        rentalCode: 'JRY-20261205-28031',
        rentalStatus: 'completed',
        customerName: 'Customer',
        startsOn: '2026-12-05',
        endsOn: '2026-12-08',
        assignedAt: '2026-12-05T11:45:00+00:00',
        releasedAt: '2026-12-08T03:06:00+00:00',
      },
    ])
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
