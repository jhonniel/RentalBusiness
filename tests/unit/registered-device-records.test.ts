import { beforeEach, describe, expect, it, vi } from 'vitest'

// The database layer is replaced, so these tests cover the device record rules only.
const db = vi.hoisted(() => ({
  REGISTERED_DEVICE_SETUP_MESSAGE: 'setup',
  countAssignmentsByAssetIds: vi.fn(),
  findActiveAssignmentForAsset: vi.fn(),
  findRegisteredDeviceByPublicCode: vi.fn(),
  findRegisteredDeviceByUuid: vi.fn(),
  insertAssignment: vi.fn(),
  insertRegisteredDevice: vi.fn(),
  listActiveAssignmentsForAssets: vi.fn(),
  listActiveAssignmentsForRental: vi.fn(),
  listAssignmentDeviceRanks: vi.fn(),
  listAssignmentsForAsset: vi.fn(),
  listAssignmentsForRental: vi.fn(),
  listBlockingAssignmentsWithRentals: vi.fn(),
  listRegisteredDevices: vi.fn(),
  listRemovedAssignmentUuidsForRental: vi.fn(),
  markAssignmentRemoved: vi.fn(),
  markRentalDeviceRecordRemoved: vi.fn(),
  releaseAssignmentByUuid: vi.fn(),
  releaseAssignmentsForRental: vi.fn(),
  rentalHasProductLine: vi.fn(),
  restoreRemovedAssignment: vi.fn(),
  updateRegisteredDeviceByUuid: vi.fn(),
}))
const rentals = vi.hoisted(() => ({ findRentalByCode: vi.fn(), findRentalIdentity: vi.fn() }))
const audit = vi.hoisted(() => ({ recordAudit: vi.fn() }))

vi.mock('../../server/utils/supabase', () => ({ getSupabaseAdminClient: () => ({}) }))
vi.mock('../../server/utils/audit', () => audit)
vi.mock('../../server/repositories/registered-device.repository', () => db)
vi.mock('../../server/repositories/rental.repository', () => rentals)
vi.mock('../../server/repositories/product.repository', () => ({ findProductIdByUuid: vi.fn() }))
vi.mock('../../server/repositories/addon.repository', () => ({ listRentalAddonItems: vi.fn() }))
vi.mock('../../server/services/commissioner-hosting.service', () => ({
  assertDeviceMatchesRental: vi.fn(),
  hostedDevicesByAssetUuid: vi.fn(async () => new Map()),
}))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://jryrentals.online' } }))

const {
  assignRegisteredDevice,
  getRentalAssignedDevices,
  releaseRegisteredDevice,
  removeRentalDeviceRecord,
} = await import('../../server/services/registered-device.service')

type Client = Parameters<typeof getRentalAssignedDevices>[0]
type Event = Parameters<typeof releaseRegisteredDevice>[0]
const client = {} as Client
const event = {} as Event

const rentalCode = 'JRY-20261205-28031'
const rental = { id: 9, uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', code: rentalCode, status: 'completed', ends_on: '2026-12-08', return_at: '2026-12-08T01:00:00+00:00' }
const deviceUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function device(id: number, label: string, uuid = deviceUuid) {
  return {
    id,
    uuid,
    product_id: 3,
    public_code: `jry-dev-abcdefg${id}`,
    label,
    asset_code: `SLK-000${id}`,
    serial_number: null,
    condition: 'good',
    status: 'available',
    bag_pin: null,
    wifi_name: null,
    wifi_password: null,
    bag_contents: null,
    notes: null,
    updated_at: null,
    products: { uuid: 'p1', name: 'Starlink Mini', sku: 'SL-MINI' },
  }
}

function assignment(uuid: string, deviceId: number, label: string, releasedAt: string | null) {
  return {
    uuid,
    assigned_at: `2026-12-0${deviceId}T01:00:00+00:00`,
    released_at: releasedAt,
    equipment_asset_id: deviceId,
    rental_id: rental.id,
    equipment_assets: device(deviceId, label),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  rentals.findRentalByCode.mockResolvedValue(rental)
  rentals.findRentalIdentity.mockResolvedValue(rental)
  db.listBlockingAssignmentsWithRentals.mockResolvedValue([])
  db.countAssignmentsByAssetIds.mockResolvedValue(new Map())
  db.listActiveAssignmentsForAssets.mockResolvedValue([])
  db.findRegisteredDeviceByUuid.mockResolvedValue(device(2, 'Unit 2'))
  db.findActiveAssignmentForAsset.mockResolvedValue(null)
  db.rentalHasProductLine.mockResolvedValue(true)
  db.listAssignmentsForRental.mockResolvedValue({
    ready: true,
    rows: [
      assignment('a-held', 1, 'Unit 1', null),
      assignment('a-bound', 2, 'Unit 2', '2026-12-08T03:06:00+00:00'),
      assignment('a-swapped', 4, 'Unit 4', '2026-12-05T19:41:00+00:00'),
    ],
  })
  db.listRemovedAssignmentUuidsForRental.mockResolvedValue({ ready: true, uuids: new Set(['a-swapped']) })
})

describe('devices on a booking', () => {
  it('lists the devices that were bound to the booking, not ones an admin took off it', async () => {
    const result = await getRentalAssignedDevices(client, rentalCode)
    expect(result.ready).toBe(true)
    expect(result.removeReady).toBe(true)
    expect(result.items.map(item => item.label)).toEqual(['Unit 1'])
    expect(result.history.map(record => record.label)).toEqual(['Unit 2'])
    expect(db.listAssignmentsForRental).toHaveBeenCalledWith(client, rental.id)
    expect(db.listRemovedAssignmentUuidsForRental).toHaveBeenCalledWith(client, rental.id)
  })

  it('keeps showing every released device until the removed-mark SQL is applied', async () => {
    db.listRemovedAssignmentUuidsForRental.mockResolvedValue({ ready: false, uuids: new Set() })
    const result = await getRentalAssignedDevices(client, rentalCode)
    expect(result.removeReady).toBe(false)
    expect(result.history.map(record => record.label)).toEqual(['Unit 4', 'Unit 2'])
  })

  it('answers 404 for a booking that does not exist', async () => {
    rentals.findRentalByCode.mockResolvedValue(null)
    await expect(getRentalAssignedDevices(client, rentalCode)).rejects.toMatchObject({ statusCode: 404 })
    await expect(getRentalAssignedDevices(client, 'not a booking')).rejects.toMatchObject({ statusCode: 404 })
  })
})

describe('taking a device off a booking', () => {
  it('marks a held device as removed when an admin releases it', async () => {
    db.findActiveAssignmentForAsset.mockResolvedValue({ uuid: 'a-held', released_at: null })
    db.markAssignmentRemoved.mockResolvedValue(true)
    await releaseRegisteredDevice(event, client, deviceUuid)
    expect(db.releaseAssignmentByUuid).toHaveBeenCalledWith(client, 'a-held')
    expect(db.markAssignmentRemoved).toHaveBeenCalledWith(client, 'a-held')
    expect(audit.recordAudit).toHaveBeenCalledWith(event, client, expect.objectContaining({
      action: 'device.release',
      entityId: 'a-held',
      next: { removedFromBooking: true },
    }))
  })

  it('still releases the device before the removed-mark SQL is applied', async () => {
    db.findActiveAssignmentForAsset.mockResolvedValue({ uuid: 'a-held', released_at: null })
    db.markAssignmentRemoved.mockResolvedValue(false)
    await releaseRegisteredDevice(event, client, deviceUuid)
    expect(db.releaseAssignmentByUuid).toHaveBeenCalledWith(client, 'a-held')
    expect(audit.recordAudit).toHaveBeenCalledWith(event, client, expect.objectContaining({ next: { removedFromBooking: false } }))
  })

  it('removes a released device from the booking record and writes it to the audit log', async () => {
    db.markRentalDeviceRecordRemoved.mockResolvedValue(['a-bound'])
    await expect(removeRentalDeviceRecord(event, client, rentalCode, deviceUuid)).resolves.toEqual({ ok: true })
    expect(db.markRentalDeviceRecordRemoved).toHaveBeenCalledWith(client, rental.id, 2)
    expect(audit.recordAudit).toHaveBeenCalledWith(event, client, expect.objectContaining({
      action: 'device.record_remove',
      entityId: 'a-bound',
      previous: { deviceUuid, rentalCode, rentalUuid: rental.uuid },
    }))
  })

  it('refuses when the device is not on that record, or the device or booking is unknown', async () => {
    db.markRentalDeviceRecordRemoved.mockResolvedValue([])
    await expect(removeRentalDeviceRecord(event, client, rentalCode, deviceUuid)).rejects.toMatchObject({ statusCode: 404 })
    expect(audit.recordAudit).not.toHaveBeenCalled()

    db.findRegisteredDeviceByUuid.mockResolvedValue(null)
    await expect(removeRentalDeviceRecord(event, client, rentalCode, deviceUuid)).rejects.toMatchObject({ statusCode: 404 })

    rentals.findRentalByCode.mockResolvedValue(null)
    await expect(removeRentalDeviceRecord(event, client, rentalCode, deviceUuid)).rejects.toMatchObject({ statusCode: 404 })
    expect(db.markRentalDeviceRecordRemoved).toHaveBeenCalledTimes(1)
  })

  it('says to paste the SQL when the removed mark is not available yet', async () => {
    db.markRentalDeviceRecordRemoved.mockResolvedValue(null)
    await expect(removeRentalDeviceRecord(event, client, rentalCode, deviceUuid)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('20261208130000_device_assignment_removed.sql'),
    })
  })
})

describe('putting a removed device back on a booking', () => {
  it('reuses the removed row instead of adding a second one', async () => {
    db.restoreRemovedAssignment.mockResolvedValue({ uuid: 'a-swapped' })
    await assignRegisteredDevice(event, client, deviceUuid, { rentalCode })
    expect(db.restoreRemovedAssignment).toHaveBeenCalledWith(client, expect.objectContaining({
      rental_id: rental.id,
      equipment_asset_id: 2,
      // The booking is completed: the device is recorded and stays free.
      released_at: expect.any(String),
    }))
    expect(db.insertAssignment).not.toHaveBeenCalled()
    expect(audit.recordAudit).toHaveBeenCalledWith(event, client, expect.objectContaining({
      action: 'device.assign',
      next: expect.objectContaining({ restored: true, holding: false }),
    }))
  })

  it('adds a new row for a device that was never on the booking', async () => {
    db.restoreRemovedAssignment.mockResolvedValue(null)
    await assignRegisteredDevice(event, client, deviceUuid, { rentalCode })
    expect(db.insertAssignment).toHaveBeenCalledWith(client, expect.objectContaining({ rental_id: rental.id, equipment_asset_id: 2 }))
    expect(audit.recordAudit).toHaveBeenCalledWith(event, client, expect.objectContaining({
      next: expect.objectContaining({ restored: false }),
    }))
  })
})
