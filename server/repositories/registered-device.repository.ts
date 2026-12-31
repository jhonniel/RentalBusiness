import { sanitizeSearchTerm } from '../../utils/request-security'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { EquipmentStatus } from '../../utils/constants'
import type { DeviceAssignmentRow, RegisteredDeviceRow } from '../../utils/registered-device'
import { AppError, ERROR_CODES } from '../utils/errors'
import { EQUIPMENT_STATUS_SETUP_MESSAGE, isMissingEquipmentStatusCheck } from './equipment.repository'

type Client = SupabaseClient<Database>

const DEVICE_SELECT = `
  id,
  uuid,
  public_code,
  label,
  asset_code,
  serial_number,
  condition,
  status,
  bag_pin,
  wifi_name,
  wifi_password,
  bag_contents,
  notes,
  updated_at,
  product_id,
  products (
    uuid,
    name,
    sku,
    included_accessories
  )
`

const ASSIGNMENT_SELECT = `
  uuid,
  assigned_at,
  released_at,
  equipment_asset_id,
  rental_id,
  rental_requests (
    uuid,
    code,
    starts_on,
    ends_on,
    return_at,
    status,
    profiles!rental_requests_customer_id_fkey (
      first_name,
      last_name
    )
  )
`

export const REGISTERED_DEVICE_SETUP_MESSAGE
  = 'Paste the registered devices SQL in Supabase to turn on Registered Devices.'

/**
 * `removed_at` comes from 20261208130000_device_assignment_removed.sql. Until that SQL is pasted
 * nothing counts as removed, so these queries are simply run again without it.
 * Checked before `isMissingColumn`, which would otherwise read it as "registered devices are not set up".
 */
function isMissingRemovedColumn(error: { code?: string, message?: string } | null) {
  return (error?.code === '42703' || error?.code === 'PGRST204')
    && Boolean(error?.message?.includes('removed_at'))
}

function isMissingColumn(error: { code?: string, message?: string } | null) {
  return error?.code === '42703'
    || error?.code === 'PGRST204'
    || Boolean(error?.message?.includes('public_code'))
}

function isMissingTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function failure(message: string, error: { code?: string, message?: string } | null): never {
  if (isMissingColumn(error) || isMissingTable(error)) {
    throw new AppError(REGISTERED_DEVICE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error?.code === '23505') {
    throw new AppError('That asset code or QR code is already in use.', 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (isMissingEquipmentStatusCheck(error)) {
    throw new AppError(EQUIPMENT_STATUS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
}

export function isRegisteredDevicesReadyError(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error) || isMissingTable(error)
}

export async function listRegisteredDevices(client: Client, filters: {
  search?: string
  status?: EquipmentStatus
  productId?: number
  uuid?: string
  from: number
  to: number
  all?: boolean
}) {
  let query = client
    .from('equipment_assets')
    .select(DEVICE_SELECT, { count: 'exact' })
    .order('label', { ascending: true, nullsFirst: false })
    .order('asset_code')

  if (!filters.all) {
    query = query.range(filters.from, filters.to)
  }

  if (filters.uuid) {
    query = query.eq('uuid', filters.uuid)
  }
  if (filters.status) {
    query = query.eq('status', filters.status)
  }
  if (filters.productId) {
    query = query.eq('product_id', filters.productId)
  }
  if (filters.search) {
    const term = sanitizeSearchTerm(filters.search) || ''
    query = query.or(
      `label.ilike.%${term}%,asset_code.ilike.%${term}%,serial_number.ilike.%${term}%,public_code.ilike.%${term}%`,
    )
  }

  const { data, error, count } = await query
  if (isRegisteredDevicesReadyError(error)) {
    return { rows: [] as RegisteredDeviceRow[], total: 0, ready: false as const }
  }
  if (error) {
    throw new AppError('We could not load registered devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return {
    rows: (data ?? []) as unknown as RegisteredDeviceRow[],
    total: count ?? 0,
    ready: true as const,
  }
}

export async function findRegisteredDeviceByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('equipment_assets')
    .select(DEVICE_SELECT)
    .eq('uuid', uuid)
    .maybeSingle()

  if (isRegisteredDevicesReadyError(error)) {
    failure(REGISTERED_DEVICE_SETUP_MESSAGE, error)
  }
  if (error) {
    throw new AppError('We could not load that device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data as unknown as (RegisteredDeviceRow & { id: number, product_id: number }) | null
}

export async function findRegisteredDeviceByPublicCode(client: Client, publicCode: string) {
  const { data, error } = await client
    .from('equipment_assets')
    .select(DEVICE_SELECT)
    .eq('public_code', publicCode)
    .maybeSingle()

  if (isRegisteredDevicesReadyError(error)) {
    failure(REGISTERED_DEVICE_SETUP_MESSAGE, error)
  }
  if (error) {
    throw new AppError('We could not load that device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data as unknown as (RegisteredDeviceRow & { id: number, product_id: number }) | null
}

export async function insertRegisteredDevice(
  client: Client,
  values: Database['public']['Tables']['equipment_assets']['Insert'],
) {
  const { data, error } = await client
    .from('equipment_assets')
    .insert(values)
    .select(DEVICE_SELECT)
    .single()

  if (error || !data) {
    failure('We could not save that device.', error)
  }
  return data as unknown as RegisteredDeviceRow & { id: number, product_id: number }
}

export async function updateRegisteredDeviceByUuid(
  client: Client,
  uuid: string,
  values: Database['public']['Tables']['equipment_assets']['Update'],
) {
  const { data, error } = await client
    .from('equipment_assets')
    .update(values)
    .eq('uuid', uuid)
    .select(DEVICE_SELECT)
    .single()

  if (error || !data) {
    failure('We could not update that device.', error)
  }
  return data as unknown as RegisteredDeviceRow & { id: number, product_id: number }
}

export async function countAssignmentsByAssetIds(client: Client, assetIds: number[]) {
  const counts = new Map<number, number>()
  if (!assetIds.length) {
    return counts
  }

  const load = (skipRemoved: boolean) => {
    const query = client
      .from('rental_asset_assignments')
      .select('equipment_asset_id')
      .in('equipment_asset_id', assetIds)
    return skipRemoved ? query.is('removed_at' as never, null) : query
  }
  let { data, error } = await load(true)
  if (isMissingRemovedColumn(error)) {
    ({ data, error } = await load(false))
  }

  if (isRegisteredDevicesReadyError(error)) {
    return counts
  }
  if (error) {
    throw new AppError('We could not load device usage.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  for (const row of data ?? []) {
    const id = Number((row as { equipment_asset_id: number }).equipment_asset_id)
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  return counts
}

/** Assignment rows with device identity for most-rented ranking. */
export async function listAssignmentDeviceRanks(client: Client) {
  const load = (skipRemoved: boolean) => {
    const query = client
      .from('rental_asset_assignments')
      .select(`
        equipment_asset_id,
        equipment_assets (
          uuid,
          label,
          asset_code,
          products ( name )
        )
      `)
    return skipRemoved ? query.is('removed_at' as never, null) : query
  }
  let { data, error } = await load(true)
  if (isMissingRemovedColumn(error)) {
    ({ data, error } = await load(false))
  }

  if (isRegisteredDevicesReadyError(error)) {
    return [] as Array<{
      equipmentAssetId: number
      uuid: string
      label: string | null
      assetCode: string
      productName: string
    }>
  }
  if (error) {
    throw new AppError('We could not load device rental ranks.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).flatMap((row) => {
    const assetRaw = (row as {
      equipment_asset_id: number
      equipment_assets: unknown
    }).equipment_assets
    const asset = (Array.isArray(assetRaw) ? assetRaw[0] : assetRaw) as {
      uuid?: string
      label?: string | null
      asset_code?: string
      products?: { name?: string } | Array<{ name?: string }> | null
    } | null
    if (!asset?.uuid) {
      return []
    }
    const productRaw = asset.products
    const product = Array.isArray(productRaw) ? productRaw[0] : productRaw
    return [{
      equipmentAssetId: Number((row as { equipment_asset_id: number }).equipment_asset_id),
      uuid: asset.uuid,
      label: asset.label ?? null,
      assetCode: String(asset.asset_code || ''),
      productName: String(product?.name || 'Device'),
    }]
  })
}

export async function listActiveAssignmentsForAssets(client: Client, assetIds: number[]) {
  if (!assetIds.length) {
    return [] as Array<DeviceAssignmentRow & { equipment_asset_id: number, rental_id: number }>
  }

  const { data, error } = await client
    .from('rental_asset_assignments')
    .select(ASSIGNMENT_SELECT)
    .in('equipment_asset_id', assetIds)
    .is('released_at', null)

  if (isRegisteredDevicesReadyError(error)) {
    return []
  }
  if (error) {
    throw new AppError('We could not load device assignments.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []) as unknown as Array<DeviceAssignmentRow & { equipment_asset_id: number, rental_id: number }>
}

/** Every booking a device was on (current and past), newest first, one page at a time. */
export async function listAssignmentsForAsset(client: Client, assetId: number, range: { from: number, to: number }) {
  // A device an admin took off a booking was not really used on it, so it is left out.
  const load = (skipRemoved: boolean) => {
    const query = client
      .from('rental_asset_assignments')
      .select(ASSIGNMENT_SELECT, { count: 'exact' })
      .eq('equipment_asset_id', assetId)
    return (skipRemoved ? query.is('removed_at' as never, null) : query)
      .order('assigned_at', { ascending: false })
      .range(range.from, range.to)
  }
  let { data, error, count } = await load(true)
  if (isMissingRemovedColumn(error)) {
    ({ data, error, count } = await load(false))
  }

  if (isRegisteredDevicesReadyError(error)) {
    return { rows: [] as DeviceAssignmentRow[], total: 0 }
  }
  if (error) {
    throw new AppError('We could not load who used that device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return { rows: (data ?? []) as unknown as DeviceAssignmentRow[], total: count ?? 0 }
}

type AssignmentWithAsset = DeviceAssignmentRow & {
  equipment_asset_id: number
  rental_id: number
  equipment_assets: (RegisteredDeviceRow & { id: number, product_id: number }) | null
}

function mapLegacyAssignmentRows(data: unknown[] | null): AssignmentWithAsset[] {
  return ((data ?? []) as Array<Record<string, unknown>>).map(row => ({
    uuid: String(row.uuid),
    assigned_at: String(row.assigned_at || row.created_at || new Date().toISOString()),
    released_at: (row.released_at as string | null | undefined) ?? null,
    equipment_asset_id: Number(row.equipment_asset_id),
    rental_id: Number(row.rental_id),
    equipment_assets: (Array.isArray(row.equipment_assets)
      ? row.equipment_assets[0]
      : row.equipment_assets) as AssignmentWithAsset['equipment_assets'],
  }))
}

/** All assignments for a rental (active + history) so past bookings keep their usage record visible. */
export async function listAssignmentsForRental(client: Client, rentalId: number) {
  const nested = await client
    .from('rental_asset_assignments')
    .select(`${ASSIGNMENT_SELECT}, equipment_assets (${DEVICE_SELECT})`)
    .eq('rental_id', rentalId)
    .order('assigned_at', { ascending: false })

  if (!nested.error) {
    return {
      rows: (nested.data ?? []) as unknown as AssignmentWithAsset[],
      ready: true as const,
    }
  }

  if (isRegisteredDevicesReadyError(nested.error)) {
    const legacy = await client
      .from('rental_asset_assignments')
      .select(`uuid, equipment_asset_id, rental_id, created_at, equipment_assets (${DEVICE_SELECT})`)
      .eq('rental_id', rentalId)

    if (isRegisteredDevicesReadyError(legacy.error)) {
      return { rows: [] as AssignmentWithAsset[], ready: false as const }
    }
    if (legacy.error) {
      throw new AppError('We could not load assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: legacy.error })
    }

    return {
      rows: mapLegacyAssignmentRows(legacy.data as unknown[] | null),
      ready: true as const,
    }
  }

  throw new AppError('We could not load assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: nested.error })
}

export async function listActiveAssignmentsForRental(client: Client, rentalId: number) {
  const nested = await client
    .from('rental_asset_assignments')
    .select(`${ASSIGNMENT_SELECT}, equipment_assets (${DEVICE_SELECT})`)
    .eq('rental_id', rentalId)
    .is('released_at', null)

  if (!nested.error) {
    return {
      rows: (nested.data ?? []) as unknown as AssignmentWithAsset[],
      ready: true as const,
    }
  }

  if (isRegisteredDevicesReadyError(nested.error)) {
    const all = await listAssignmentsForRental(client, rentalId)
    return {
      rows: all.rows.filter(row => !row.released_at),
      ready: all.ready,
    }
  }

  throw new AppError('We could not load assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: nested.error })
}

/** Active assignments whose rental window is already over — free the devices for new bookings. */
export async function listBlockingAssignmentsWithRentals(client: Client) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .select(`
      uuid,
      equipment_asset_id,
      rental_id,
      assigned_at,
      released_at,
      rental_requests (
        uuid,
        code,
        status,
        starts_on,
        ends_on,
        return_at
      )
    `)
    .is('released_at', null)

  if (isRegisteredDevicesReadyError(error)) {
    return [] as Array<DeviceAssignmentRow & {
      equipment_asset_id: number
      rental_id: number
      rental_requests: {
        uuid: string
        code: string
        status: string
        starts_on: string
        ends_on: string
        return_at: string | null
      } | null
    }>
  }
  if (error) {
    throw new AppError('We could not load device assignments.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []) as unknown as Array<DeviceAssignmentRow & {
    equipment_asset_id: number
    rental_id: number
    rental_requests: {
      uuid: string
      code: string
      status: string
      starts_on: string
      ends_on: string
      return_at: string | null
    } | Array<{
      uuid: string
      code: string
      status: string
      starts_on: string
      ends_on: string
      return_at: string | null
    }> | null
  }>
}

export async function findActiveAssignmentForAsset(client: Client, assetId: number) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .select(ASSIGNMENT_SELECT)
    .eq('equipment_asset_id', assetId)
    .is('released_at', null)
    .maybeSingle()

  if (isRegisteredDevicesReadyError(error)) {
    failure(REGISTERED_DEVICE_SETUP_MESSAGE, error)
  }
  if (error) {
    throw new AppError('We could not load that assignment.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data as unknown as (DeviceAssignmentRow & { equipment_asset_id: number, rental_id: number }) | null
}

export async function insertAssignment(client: Client, values: {
  rental_id: number
  equipment_asset_id: number
  assigned_at?: string
  released_at?: string | null
}) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .insert(values)
    .select(ASSIGNMENT_SELECT)
    .single()

  if (error || !data) {
    if (error?.code === '23505') {
      throw new AppError('That device is already assigned to a rental.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    failure('We could not assign that device.', error)
  }
  return data as unknown as DeviceAssignmentRow & { equipment_asset_id: number, rental_id: number }
}

export async function releaseAssignmentByUuid(client: Client, uuid: string, releasedAt = new Date().toISOString()) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .update({ released_at: releasedAt })
    .eq('uuid', uuid)
    .is('released_at', null)
    .select(ASSIGNMENT_SELECT)
    .single()

  if (error || !data) {
    failure('We could not release that device.', error)
  }
  return data as unknown as DeviceAssignmentRow
}

/** Assignment uuids of a booking that an admin took off it. `ready` is false until the removed-mark SQL is applied. */
export async function listRemovedAssignmentUuidsForRental(client: Client, rentalId: number) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .select('uuid')
    .eq('rental_id', rentalId)
    .not('removed_at' as never, 'is', null)

  if (isMissingRemovedColumn(error) || isRegisteredDevicesReadyError(error)) {
    return { uuids: new Set<string>(), ready: false as const }
  }
  if (error) {
    throw new AppError('We could not load assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  const rows = (data ?? []) as unknown as Array<{ uuid: string }>
  return { uuids: new Set(rows.map(row => String(row.uuid))), ready: true as const }
}

/**
 * Marks a released assignment as taken off its booking by an admin. The row stays on file.
 * Returns false when the removed-mark SQL is not applied yet.
 */
export async function markAssignmentRemoved(client: Client, uuid: string, removedAt = new Date().toISOString()) {
  const { error } = await client
    .from('rental_asset_assignments')
    .update({ removed_at: removedAt } as never)
    .eq('uuid', uuid)

  if (isMissingRemovedColumn(error)) {
    return false
  }
  if (error) {
    failure('We could not remove that device from the booking.', error)
  }
  return true
}

/**
 * Takes a device off the record of a booking it is no longer held by. Returns the assignment uuids
 * it marked (empty when the device is not on that record), or null when the SQL is not applied yet.
 */
export async function markRentalDeviceRecordRemoved(
  client: Client,
  rentalId: number,
  assetId: number,
  removedAt = new Date().toISOString(),
) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .update({ removed_at: removedAt } as never)
    .eq('rental_id', rentalId)
    .eq('equipment_asset_id', assetId)
    .not('released_at', 'is', null)
    .is('removed_at' as never, null)
    .select('uuid')

  if (isMissingRemovedColumn(error)) {
    return null
  }
  if (error) {
    failure('We could not remove that device from the booking.', error)
  }
  return ((data ?? []) as Array<{ uuid: string }>).map(row => String(row.uuid))
}

/**
 * Puts a device back on a booking an admin had taken it off. One device has one row per booking,
 * so the removed row is reused instead of adding a second one. Null when there is no such row.
 */
export async function restoreRemovedAssignment(client: Client, values: {
  rental_id: number
  equipment_asset_id: number
  assigned_at: string
  released_at: string | null
}) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .update({
      assigned_at: values.assigned_at,
      released_at: values.released_at,
      removed_at: null,
    } as never)
    .eq('rental_id', values.rental_id)
    .eq('equipment_asset_id', values.equipment_asset_id)
    .not('removed_at' as never, 'is', null)
    .select(ASSIGNMENT_SELECT)
    .maybeSingle()

  if (isMissingRemovedColumn(error)) {
    return null
  }
  if (error) {
    if (error.code === '23505') {
      throw new AppError('That device is already assigned to a rental.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    failure('We could not assign that device.', error)
  }
  return (data as unknown as DeviceAssignmentRow | null) ?? null
}

export async function releaseAssignmentsForRental(client: Client, rentalId: number, releasedAt = new Date().toISOString()) {
  const { error } = await client
    .from('rental_asset_assignments')
    .update({ released_at: releasedAt })
    .eq('rental_id', rentalId)
    .is('released_at', null)

  if (isRegisteredDevicesReadyError(error)) {
    return
  }
  if (error) {
    throw new AppError('We could not release assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
}

export async function rentalHasProductLine(client: Client, rentalId: number, productId: number) {
  const { data, error } = await client
    .from('rental_items')
    .select('id, quantity, product_id')
    .eq('rental_id', rentalId)
    .eq('product_id', productId)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not check rental products.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data
}

export async function countActiveAssignmentsByRentalIds(client: Client, rentalIds: number[]) {
  const counts = new Map<number, number>()
  if (!rentalIds.length) {
    return counts
  }

  const { data, error } = await client
    .from('rental_asset_assignments')
    .select('rental_id')
    .in('rental_id', rentalIds)
    .is('released_at', null)

  if (isRegisteredDevicesReadyError(error)) {
    return counts
  }
  if (error) {
    throw new AppError('We could not load assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  for (const row of data ?? []) {
    const id = Number((row as { rental_id: number }).rental_id)
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  return counts
}

export async function countActiveAssignmentsForRentalProduct(
  client: Client,
  rentalId: number,
  productId: number,
) {
  const { data, error } = await client
    .from('rental_asset_assignments')
    .select('uuid, equipment_assets!inner(product_id)')
    .eq('rental_id', rentalId)
    .is('released_at', null)
    .eq('equipment_assets.product_id', productId)

  if (isRegisteredDevicesReadyError(error)) {
    return 0
  }
  if (error) {
    throw new AppError('We could not count assigned devices.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []).length
}
