import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type {
  AdminDeviceUsageResponse,
  AdminRegisteredDeviceListResponse,
  PublicDeviceLockedPreview,
  PublicDeviceLookupResponse,
  PublicDevicePage,
  PublicRegisteredDevice,
  PublicRentalDeviceRecord,
} from '../../types/registered-device'
import type {
  AssignDeviceInput,
  DeviceUsageQuery,
  RegisteredDeviceInput,
  UnlockDeviceInput,
} from '../../utils/registered-device-validation'
import {
  createDevicePublicCode,
  isDeviceAssignmentHolding,
  isDevicePublicCode,
  normalizeDevicePublicCode,
  rankMostRentedDevices,
  registeredDeviceDisplayStatus,
  rentalCodeMatchesAssignment,
  toDeviceUsage,
  toPublicDeviceLockedPreview,
  toPublicDevicePage,
  toPublicRegisteredDevice,
  toRentalDeviceRecords,
} from '../../utils/registered-device'
import { normalizeSku } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findProductIdByUuid } from '../repositories/product.repository'
import { isRentalCode } from '../../utils/rental'
import { isUuid } from '../../utils/slug'
import { listRentalAddonItems } from '../repositories/addon.repository'
import { findRentalByCode, findRentalIdentity } from '../repositories/rental.repository'
import {
  countAssignmentsByAssetIds,
  findActiveAssignmentForAsset,
  findRegisteredDeviceByPublicCode,
  findRegisteredDeviceByUuid,
  insertAssignment,
  insertRegisteredDevice,
  listActiveAssignmentsForAssets,
  listActiveAssignmentsForRental,
  listAssignmentDeviceRanks,
  listAssignmentsForAsset,
  listAssignmentsForRental,
  listRemovedAssignmentUuidsForRental,
  markAssignmentRemoved,
  markRentalDeviceRecordRemoved,
  listBlockingAssignmentsWithRentals,
  listRegisteredDevices,
  REGISTERED_DEVICE_SETUP_MESSAGE,
  releaseAssignmentByUuid,
  releaseAssignmentsForRental,
  rentalHasProductLine,
  restoreRemovedAssignment,
  updateRegisteredDeviceByUuid,
} from '../repositories/registered-device.repository'

type Client = SupabaseClient<Database>

/** Free devices whose open assignment sits on a past/closed rental window (usage stays counted). */
async function releaseExpiredHoldingAssignments(client: Client) {
  const rows = await listBlockingAssignmentsWithRentals(client)
  const now = new Date()
  for (const row of rows) {
    const rental = Array.isArray(row.rental_requests) ? row.rental_requests[0] : row.rental_requests
    if (isDeviceAssignmentHolding(rental, now)) {
      continue
    }
    await releaseAssignmentByUuid(client, row.uuid, now.toISOString()).catch(() => undefined)
  }
}

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function sanitizeSearch(value?: string) {
  const trimmed = value?.trim()
  return trimmed || undefined
}

async function mapDevices(
  client: Client,
  rows: Awaited<ReturnType<typeof listRegisteredDevices>>['rows'],
  options: { released?: boolean } = {},
): Promise<PublicRegisteredDevice[]> {
  if (!options.released) {
    await releaseExpiredHoldingAssignments(client)
  }
  const assetIds = rows
    .map(row => Number((row as { id?: number }).id || 0))
    .filter(Boolean)
  const [usageCounts, assignments, hostedByUuid] = await Promise.all([
    countAssignmentsByAssetIds(client, assetIds),
    listActiveAssignmentsForAssets(client, assetIds),
    import('./commissioner-hosting.service').then(mod => mod.hostedDevicesByAssetUuid()).catch(() => new Map<string, { commissionerUuid: string, commissionerName: string }>()),
  ])
  const now = new Date()
  const assignmentByAsset = new Map(
    assignments
      .filter((row) => {
        const rental = Array.isArray(row.rental_requests) ? row.rental_requests[0] : row.rental_requests
        return isDeviceAssignmentHolding(rental, now)
      })
      .map(row => [row.equipment_asset_id, row]),
  )

  return rows.map((row) => {
    const id = Number((row as { id?: number }).id || 0)
    return toPublicRegisteredDevice(row, {
      siteUrl: siteOrigin(),
      usageCount: usageCounts.get(id) || 0,
      assignment: assignmentByAsset.get(id) || null,
      hosted: hostedByUuid.get(row.uuid) || null,
    })
  })
}

async function loadMappedDevice(client: Client, uuid: string) {
  const row = await findRegisteredDeviceByUuid(client, uuid)
  if (!row) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const [mapped] = await mapDevices(client, [row])
  return mapped
}

export async function getAdminRegisteredDevices(
  client: Client,
  query: {
    search?: string
    status?: RegisteredDeviceInput['status']
    productUuid?: string
    uuid?: string
    page: number
    pageSize: number
  },
): Promise<AdminRegisteredDeviceListResponse> {
  let productId: number | undefined
  if (query.productUuid) {
    const product = await findProductIdByUuid(client, query.productUuid)
    if (!product) {
      throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    productId = product.id
  }

  const from = (query.page - 1) * query.pageSize
  const rentedFilter = query.status === 'rented'
  const { rows, total, ready } = await listRegisteredDevices(client, {
    search: sanitizeSearch(query.search),
    status: rentedFilter ? undefined : query.status,
    productId,
    uuid: query.uuid,
    from,
    to: from + query.pageSize - 1,
    all: rentedFilter,
  })

  if (!ready) {
    return {
      items: [],
      page: query.page,
      pageSize: query.pageSize,
      total: 0,
      ready: false,
      mostRented: [],
    }
  }

  const [mapped, rankRows] = await Promise.all([
    mapDevices(client, rows),
    listAssignmentDeviceRanks(client).catch(() => []),
  ])
  const rentedItems = rentedFilter
    ? mapped.filter(item => registeredDeviceDisplayStatus(item) === 'rented')
    : mapped

  return {
    items: rentedFilter ? rentedItems.slice(from, from + query.pageSize) : rentedItems,
    page: query.page,
    pageSize: query.pageSize,
    total: rentedFilter ? rentedItems.length : total,
    ready: true,
    mostRented: rankMostRentedDevices(rankRows, 8),
  }
}

export async function saveRegisteredDevice(
  event: H3Event,
  client: Client,
  input: RegisteredDeviceInput,
  options: { deviceUuid?: string } = {},
) {
  const product = await findProductIdByUuid(client, input.productUuid)
  if (!product) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const values = {
    product_id: product.id,
    label: input.label,
    asset_code: normalizeSku(input.assetCode),
    serial_number: input.serialNumber,
    condition: input.condition,
    status: input.status,
    bag_pin: input.bagPin,
    wifi_name: input.wifiName,
    wifi_password: input.wifiPassword,
    bag_contents: input.bagContents,
    notes: input.notes,
  }

  let row
  if (options.deviceUuid) {
    row = await updateRegisteredDeviceByUuid(client, options.deviceUuid, values)
  }
  else {
    row = await insertRegisteredDevice(client, {
      ...values,
      public_code: createDevicePublicCode(),
    })
  }

  const device = await loadMappedDevice(client, row.uuid)
  await recordAudit(event, client, {
    action: options.deviceUuid ? 'device.update' : 'device.create',
    entity: 'equipment_assets',
    entityId: device.uuid,
    next: {
      label: device.label,
      assetCode: device.assetCode,
      publicCode: device.publicCode,
      status: device.status,
    },
  })
  return device
}

export async function rotateRegisteredDeviceCode(event: H3Event, client: Client, deviceUuid: string) {
  const existing = await findRegisteredDeviceByUuid(client, deviceUuid)
  if (!existing) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const previousCode = existing.public_code
  const row = await updateRegisteredDeviceByUuid(client, deviceUuid, {
    public_code: createDevicePublicCode(),
  })
  const device = await loadMappedDevice(client, row.uuid)
  await recordAudit(event, client, {
    action: 'device.rotate_code',
    entity: 'equipment_assets',
    entityId: device.uuid,
    previous: { publicCode: previousCode },
    next: { publicCode: device.publicCode },
  })
  return device
}

export async function assignRegisteredDevice(
  event: H3Event,
  client: Client,
  deviceUuid: string,
  input: AssignDeviceInput,
) {
  const device = await findRegisteredDeviceByUuid(client, deviceUuid)
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  await releaseExpiredHoldingAssignments(client)

  const active = await findActiveAssignmentForAsset(client, device.id)
  if (active) {
    const rentalOnHold = Array.isArray(active.rental_requests)
      ? active.rental_requests[0]
      : active.rental_requests
    if (isDeviceAssignmentHolding(rentalOnHold)) {
      throw new AppError('That device is already assigned. Release it first.', 409, ERROR_CODES.CONFLICT)
    }
    await releaseAssignmentByUuid(client, active.uuid)
  }

  const rental = await findRentalByCode(client, input.rentalCode)
  if (!rental) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  // Prefer devices whose product is on the rental, but allow extra units (ops tracking, not stock).
  const line = await rentalHasProductLine(client, rental.id, device.product_id)
  if (!line) {
    throw new AppError('This device’s product is not on that rental.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const { assertDeviceMatchesRental } = await import('./commissioner-hosting.service')
  await assertDeviceMatchesRental(device.id, rental.uuid)

  const nowIso = new Date().toISOString()
  const holdsDevice = isDeviceAssignmentHolding({
    status: rental.status,
    ends_on: rental.ends_on,
    return_at: rental.return_at,
  })

  // Past / finished bookings still get a usage row, but released immediately so the unit stays free.
  const assignment = {
    rental_id: rental.id,
    equipment_asset_id: device.id,
    assigned_at: nowIso,
    released_at: holdsDevice ? null : nowIso,
  }
  // A device an admin took off this booking earlier is put back on its existing row.
  const restored = await restoreRemovedAssignment(client, assignment)
  if (!restored) {
    await insertAssignment(client, assignment)
  }

  const mapped = await loadMappedDevice(client, device.uuid)
  await recordAudit(event, client, {
    action: 'device.assign',
    entity: 'rental_asset_assignments',
    entityId: mapped.assignment?.uuid || device.uuid,
    next: {
      deviceUuid: device.uuid,
      rentalCode: rental.code,
      rentalUuid: rental.uuid,
      holding: holdsDevice,
      usageOnly: !holdsDevice,
      restored: Boolean(restored),
    },
  })
  return mapped
}

export async function releaseRegisteredDevice(event: H3Event, client: Client, deviceUuid: string) {
  const device = await findRegisteredDeviceByUuid(client, deviceUuid)
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const active = await findActiveAssignmentForAsset(client, device.id)
  if (!active) {
    throw new AppError('That device is not assigned.', 409, ERROR_CODES.CONFLICT)
  }

  await releaseAssignmentByUuid(client, active.uuid)
  // An admin took the device off the booking, so the booking no longer lists it.
  // (A device that stays until the booking ends is released by the system and stays on the record.)
  const removedFromBooking = await markAssignmentRemoved(client, active.uuid)
  const mapped = await loadMappedDevice(client, device.uuid)
  await recordAudit(event, client, {
    action: 'device.release',
    entity: 'rental_asset_assignments',
    entityId: active.uuid,
    previous: { deviceUuid: device.uuid },
    next: { removedFromBooking },
  })
  return mapped
}

/**
 * Takes a device off the record of a booking it was on (wrong unit, or it was never really used there).
 * The row stays in the database; the booking just stops listing it.
 */
export async function removeRentalDeviceRecord(
  event: H3Event,
  client: Client,
  rentalIdentifier: string,
  deviceUuid: string,
) {
  const rental = await findRentalForDevices(client, rentalIdentifier)
  const device = await findRegisteredDeviceByUuid(client, deviceUuid)
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const removed = await markRentalDeviceRecordRemoved(client, rental.id, device.id)
  if (removed === null) {
    throw new AppError(
      'Paste supabase/migrations/20261208130000_device_assignment_removed.sql in Supabase to remove devices from a booking record.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }
  if (!removed.length) {
    throw new AppError('That device is not on this booking’s record.', 404, ERROR_CODES.NOT_FOUND)
  }

  await recordAudit(event, client, {
    action: 'device.record_remove',
    entity: 'rental_asset_assignments',
    entityId: removed[0]!,
    previous: { deviceUuid: device.uuid, rentalCode: rental.code, rentalUuid: rental.uuid },
  })
  return { ok: true }
}

async function findRentalForDevices(client: Client, rentalIdentifier: string) {
  // Do not query uuid with a rental code — Postgres rejects non-uuid strings and the page looked empty.
  const row = isUuid(rentalIdentifier)
    ? await findRentalIdentity(client, rentalIdentifier)
    : isRentalCode(rentalIdentifier)
      ? await findRentalByCode(client, rentalIdentifier)
      : null
  if (!row) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return row
}

export async function getRentalAssignedDevices(client: Client, rentalIdentifier: string) {
  const row = await findRentalForDevices(client, rentalIdentifier)

  // Free what is due first, so a device never shows as held here and then vanishes on the next load.
  await releaseExpiredHoldingAssignments(client)

  // `items` are the units this booking holds now (they can be removed, and are hidden from "Add devices").
  // `history` are the released ones: kept on the booking as a record, free for other bookings.
  // A device an admin took off the booking is not part of its record.
  const [{ rows: assignments, ready }, removed] = await Promise.all([
    listAssignmentsForRental(client, row.id),
    listRemovedAssignmentUuidsForRental(client, row.id),
  ])
  if (!ready) {
    return {
      items: [] as PublicRegisteredDevice[],
      history: [] as PublicRentalDeviceRecord[],
      ready: false,
      removeReady: false,
    }
  }
  const rows = assignments.filter(assignment => !assignment.released_at)
  const history = toRentalDeviceRecords(assignments.filter(assignment => !removed.uuids.has(assignment.uuid)))

  const byAsset = new Map<number, (typeof rows)[number]>()
  for (const assignment of rows) {
    if (!byAsset.has(assignment.equipment_asset_id)) {
      byAsset.set(assignment.equipment_asset_id, assignment)
    }
  }
  const devices = [...byAsset.values()].flatMap((assignment) => {
    const asset = assignment.equipment_assets
    if (!asset) {
      return []
    }
    return [Array.isArray(asset) ? asset[0] : asset].filter(Boolean)
  })
  const mapped = await mapDevices(client, devices, { released: true })
  return { items: mapped, history, ready: true, removeReady: removed.ready }
}

/** Who used a device: the customer and booking of every time it was assigned, newest first. */
export async function getDeviceUsageHistory(
  client: Client,
  deviceUuid: string,
  query: DeviceUsageQuery,
): Promise<AdminDeviceUsageResponse> {
  const device = isUuid(deviceUuid) ? await findRegisteredDeviceByUuid(client, deviceUuid) : null
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listAssignmentsForAsset(client, device.id, { from, to: from + query.pageSize - 1 })
  return {
    items: toDeviceUsage(rows),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function releaseDevicesForRental(client: Client, rentalId: number) {
  await releaseAssignmentsForRental(client, rentalId)
}

async function loadPublicDeviceRow(code: string) {
  const publicCode = normalizeDevicePublicCode(code)
  if (!isDevicePublicCode(publicCode)) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const admin = getSupabaseAdminClient()
  let row
  try {
    row = await findRegisteredDeviceByPublicCode(admin, publicCode)
  }
  catch (error) {
    if (error instanceof AppError && (error.statusCode === 409 || error.userMessage === REGISTERED_DEVICE_SETUP_MESSAGE)) {
      throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    throw error
  }

  if (!row) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return { admin, row }
}

async function buildUnlockedDevicePage(
  admin: Client,
  row: NonNullable<Awaited<ReturnType<typeof findRegisteredDeviceByPublicCode>>>,
  assignment: NonNullable<Awaited<ReturnType<typeof findActiveAssignmentForAsset>>>,
): Promise<PublicDevicePage> {
  let addonLabels: string[] = []
  if (assignment.rental_id) {
    const addons = await listRentalAddonItems(admin, assignment.rental_id).catch(() => [])
    addonLabels = addons.map((item) => {
      const addon = Array.isArray(item.addons) ? item.addons[0] : item.addons
      const name = String(addon?.name || '').trim()
      if (!name) {
        return ''
      }
      const quantity = Number(item.quantity) || 1
      return quantity > 1 ? `${name} × ${quantity}` : name
    }).filter(Boolean)
  }

  return {
    locked: false,
    ...toPublicDevicePage(row, assignment, { addonLabels }),
  }
}

/** Locked preview only — bag pin / Wi‑Fi stay hidden until booking unlock. */
export async function getPublicRegisteredDevice(code: string): Promise<PublicDeviceLockedPreview> {
  const { row } = await loadPublicDeviceRow(code)
  return toPublicDeviceLockedPreview(row)
}

/**
 * Unlock device details when the entered booking code matches the active assignment
 * on this registered device and that rental is still ongoing.
 */
export async function unlockPublicRegisteredDevice(
  code: string,
  input: UnlockDeviceInput,
): Promise<PublicDevicePage> {
  const { admin, row } = await loadPublicDeviceRow(code)
  await releaseExpiredHoldingAssignments(admin)

  const assignment = await findActiveAssignmentForAsset(admin, row.id)
  if (!assignment || assignment.released_at) {
    throw new AppError(
      'This device isn’t linked to an active booking yet.',
      403,
      ERROR_CODES.FORBIDDEN,
    )
  }

  const rental = Array.isArray(assignment.rental_requests)
    ? assignment.rental_requests[0]
    : assignment.rental_requests

  if (!rental || !isDeviceAssignmentHolding(rental)) {
    throw new AppError(
      'This device isn’t linked to an active booking yet.',
      403,
      ERROR_CODES.FORBIDDEN,
    )
  }

  const entered = input.rentalCode.trim().toUpperCase()
  if (!rentalCodeMatchesAssignment(entered, rental.code)) {
    throw new AppError(
      'That booking code doesn’t match this device.',
      403,
      ERROR_CODES.FORBIDDEN,
    )
  }

  return buildUnlockedDevicePage(admin, row, assignment)
}

const LOOKUP_DENIED_MESSAGE = 'No active device found for that booking code.'

/**
 * Settings main QR flow: resolve bag / Wi‑Fi details from an active (holding) booking code
 * and the registered devices currently assigned to that rental.
 */
export async function lookupDevicesByBookingCode(
  input: UnlockDeviceInput,
): Promise<PublicDeviceLookupResponse> {
  const admin = getSupabaseAdminClient()
  await releaseExpiredHoldingAssignments(admin)

  const entered = input.rentalCode.trim().toUpperCase()
  const rental = await findRentalByCode(admin, entered).catch(() => null)
  if (!rental || !isDeviceAssignmentHolding(rental) || !rentalCodeMatchesAssignment(entered, rental.code)) {
    throw new AppError(LOOKUP_DENIED_MESSAGE, 403, ERROR_CODES.FORBIDDEN)
  }

  let assignmentRows
  try {
    const listed = await listActiveAssignmentsForRental(admin, rental.id)
    if (!listed.ready) {
      throw new AppError(LOOKUP_DENIED_MESSAGE, 403, ERROR_CODES.FORBIDDEN)
    }
    assignmentRows = listed.rows
  }
  catch (error) {
    if (error instanceof AppError && error.statusCode === 409) {
      throw new AppError(LOOKUP_DENIED_MESSAGE, 403, ERROR_CODES.FORBIDDEN)
    }
    throw error
  }

  const devices: PublicDevicePage[] = []
  for (const assignment of assignmentRows) {
    if (assignment.released_at) {
      continue
    }
    const assetRaw = assignment.equipment_assets
    const asset = Array.isArray(assetRaw) ? assetRaw[0] : assetRaw
    if (!asset) {
      continue
    }
    devices.push(await buildUnlockedDevicePage(admin, asset, assignment))
  }

  if (!devices.length) {
    throw new AppError(LOOKUP_DENIED_MESSAGE, 403, ERROR_CODES.FORBIDDEN)
  }

  return { devices }
}
