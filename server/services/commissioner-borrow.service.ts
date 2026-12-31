import type { H3Event } from 'h3'
import {
  COMMISSIONER_BORROW_SETUP_MESSAGE,
  borrowHoldIsOpen,
  borrowWindowsOverlap,
  canRequestCommissionerBorrow,
  peerDeviceAvailability,
} from '../../utils/commissioner-borrow'
import { personDisplayName } from '../../utils/person'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import { insertNotification } from '../repositories/notification.repository'
import { findRegisteredDeviceByUuid } from '../repositories/registered-device.repository'
import { findRentalIdentity } from '../repositories/rental.repository'
import {
  findHostedDeviceByAssetId,
  listHostedDevices,
  type HostedDeviceRow,
} from '../repositories/commissioner-hosting.repository'
import { hostedSchemaReady } from '../repositories/commissioner-hosting.repository'
import { COMMISSIONER_HOSTING_SETUP_MESSAGE } from '../../utils/commissioner-hosting'
import {
  borrowSchemaReady,
  findBorrowByUuid,
  findOpenBorrow,
  insertBorrow,
  listApprovedBorrowOccupancy,
  listBorrows,
  updateBorrowStatus,
  type BorrowRow,
} from '../repositories/commissioner-borrow.repository'

function assetOf(row: HostedDeviceRow) {
  return Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets
}

function productOf(row: HostedDeviceRow) {
  const asset = assetOf(row)
  if (!asset) {
    return null
  }
  return Array.isArray(asset.products) ? asset.products[0] : asset.products
}

function commissionerOf(row: HostedDeviceRow) {
  return Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
}

function rentalOf(row: BorrowRow) {
  return Array.isArray(row.rental_requests) ? row.rental_requests[0] : row.rental_requests
}

function borrowAssetOf(row: BorrowRow) {
  return Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets
}

function borrowProductOf(row: BorrowRow) {
  const asset = borrowAssetOf(row)
  if (!asset) {
    return null
  }
  return Array.isArray(asset.products) ? asset.products[0] : asset.products
}

function personOf(value: BorrowRow['requester']) {
  return Array.isArray(value) ? value[0] : value
}

async function rentalWindow(rentalUuid: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from('rental_requests')
    .select('id, uuid, code, status, commissioner_id, pickup_at, return_at, starts_on, ends_on, rental_items(product_id, products(uuid))')
    .eq('uuid', rentalUuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that booking.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data
}

function productUuidsOf(rental: { rental_items?: unknown }) {
  const items = Array.isArray(rental.rental_items) ? rental.rental_items : rental.rental_items ? [rental.rental_items] : []
  return new Set(items.flatMap((item) => {
    const product = item && typeof item === 'object' && 'products' in item
      ? (Array.isArray((item as { products?: unknown }).products)
          ? (item as { products: Array<{ uuid?: string }> }).products[0]
          : (item as { products?: { uuid?: string } | null }).products)
      : null
    return product?.uuid ? [product.uuid] : []
  }))
}

async function holdingByAsset(assetIds: number[]) {
  const holding = new Map<number, { pickupAt: string | null, returnAt: string | null, status: string | null, endsOn: string | null, uuid: string | null }>()
  if (!assetIds.length) {
    return holding
  }

  const { data, error } = await getSupabaseAdminClient()
    .from('rental_asset_assignments')
    .select('equipment_asset_id, rental_requests(uuid, status, ends_on, pickup_at, return_at)')
    .in('equipment_asset_id', assetIds)
    .is('released_at', null)

  if (error) {
    throw new AppError('We could not load device assignments.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  for (const assignment of data ?? []) {
    const rental = Array.isArray(assignment.rental_requests) ? assignment.rental_requests[0] : assignment.rental_requests
    if (!borrowHoldIsOpen(rental)) {
      continue
    }
    holding.set(Number(assignment.equipment_asset_id), {
      pickupAt: rental?.pickup_at ?? null,
      returnAt: rental?.return_at ?? null,
      status: rental?.status ?? null,
      endsOn: rental?.ends_on ?? null,
      uuid: rental?.uuid ?? null,
    })
  }
  return holding
}

async function reservedByAsset(exceptRentalUuid?: string) {
  const rows = await listApprovedBorrowOccupancy()
  const reserved = new Map<number, Array<{ rentalUuid: string, pickupAt: string | null, returnAt: string | null }>>()
  for (const row of rows) {
    const rental = rentalOf(row)
    if (!rental || rental.uuid === exceptRentalUuid || !borrowHoldIsOpen(rental)) {
      continue
    }
    const current = reserved.get(row.equipment_asset_id) ?? []
    current.push({
      rentalUuid: rental.uuid,
      pickupAt: rental.pickup_at,
      returnAt: rental.return_at,
    })
    reserved.set(row.equipment_asset_id, current)
  }
  return reserved
}

function windowBusy(
  pickupAt?: string | null,
  returnAt?: string | null,
  otherPickup?: string | null,
  otherReturn?: string | null,
) {
  if (!pickupAt || !returnAt || !otherPickup || !otherReturn) {
    return true
  }
  return borrowWindowsOverlap(pickupAt, returnAt, otherPickup, otherReturn)
}

export async function listPeerHostedDevices(commissionerId: number, rentalUuid?: string) {
  if (!(await hostedSchemaReady())) {
    return { items: [], setupRequired: true, message: COMMISSIONER_HOSTING_SETUP_MESSAGE }
  }
  if (!(await borrowSchemaReady())) {
    return { items: [], setupRequired: true, message: COMMISSIONER_BORROW_SETUP_MESSAGE }
  }

  const rental = rentalUuid ? await rentalWindow(rentalUuid) : null
  if (rentalUuid && (!rental || rental.commissioner_id !== commissionerId)) {
    throw new AppError('Booking not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const productUuids = rental ? productUuidsOf(rental) : null

  const rows = (await listHostedDevices()).filter(row => row.commissioner_id !== commissionerId)
  const assetIds = rows.map(row => row.equipment_asset_id)
  const [holding, reserved, openBorrows] = await Promise.all([
    holdingByAsset(assetIds),
    reservedByAsset(rental?.uuid),
    rental ? listBorrows({ rentalId: rental.id, requesterId: commissionerId, statuses: ['pending', 'approved'] }) : Promise.resolve([]),
  ])
  const borrowByAsset = new Map(openBorrows.map(row => [row.equipment_asset_id, row]))

  const items = rows.flatMap((row) => {
    const asset = assetOf(row)
    const product = productOf(row)
    const commissioner = commissionerOf(row)
    if (!asset || !product) {
      return []
    }
    if (productUuids?.size && !productUuids.has(product.uuid)) {
      return []
    }

    const hold = holding.get(row.equipment_asset_id)
    const reservations = reserved.get(row.equipment_asset_id) ?? []
    const busyForBooking = rental
      ? Boolean(
          (hold && windowBusy(rental.pickup_at, rental.return_at, hold.pickupAt, hold.returnAt))
          || reservations.some(item => windowBusy(rental.pickup_at, rental.return_at, item.pickupAt, item.returnAt)),
        )
      : Boolean(hold || reservations.length)

    const availability = peerDeviceAvailability({
      assetStatus: asset.status,
      holding: rental ? busyForBooking && Boolean(hold && windowBusy(rental.pickup_at, rental.return_at, hold.pickupAt, hold.returnAt)) : Boolean(hold),
      reserved: rental
        ? reservations.some(item => windowBusy(rental.pickup_at, rental.return_at, item.pickupAt, item.returnAt))
        : reservations.length > 0,
    })
    const borrow = borrowByAsset.get(row.equipment_asset_id)

    return [{
      uuid: asset.uuid,
      assetCode: asset.asset_code,
      availability,
      canRequest: Boolean(
        rental
        && canRequestCommissionerBorrow(rental.status)
        && availability === 'available'
        && !borrow,
      ),
      borrowStatus: borrow?.status ?? null,
      borrowUuid: borrow?.uuid ?? null,
      product: { uuid: product.uuid, name: product.name },
      commissioner: {
        uuid: commissioner?.uuid || '',
        name: personDisplayName({
          firstName: commissioner?.first_name,
          lastName: commissioner?.last_name,
        }, 'Commissioner'),
      },
    }]
  })

  return { items, setupRequired: false, message: null }
}

function publicBorrow(row: BorrowRow, viewerId: number) {
  const rental = rentalOf(row)
  const asset = borrowAssetOf(row)
  const product = borrowProductOf(row)
  const requester = personOf(row.requester)
  const lender = personOf(row.lender)
  return {
    uuid: row.uuid,
    status: row.status,
    createdAt: row.created_at,
    respondedAt: row.responded_at,
    direction: row.requester_id === viewerId ? 'outgoing' as const : 'incoming' as const,
    device: asset
      ? {
          uuid: asset.uuid,
          assetCode: asset.asset_code,
          productName: product?.name || 'Equipment',
          productUuid: product?.uuid || null,
        }
      : null,
    rental: rental
      ? { uuid: rental.uuid, code: rental.code, status: rental.status, startsOn: rental.starts_on, endsOn: rental.ends_on }
      : null,
    requester: {
      uuid: requester?.uuid || '',
      name: personDisplayName({ firstName: requester?.first_name, lastName: requester?.last_name }, 'Commissioner'),
    },
    lender: {
      uuid: lender?.uuid || '',
      name: personDisplayName({ firstName: lender?.first_name, lastName: lender?.last_name }, 'Commissioner'),
    },
  }
}

export async function outgoingBorrowedProductUuids(commissionerId: number) {
  if (!(await borrowSchemaReady())) {
    return []
  }
  const outgoing = await listBorrows({ requesterId: commissionerId, statuses: ['pending', 'approved'] })
  return [...new Set(outgoing.flatMap((row) => {
    const uuid = borrowProductOf(row)?.uuid
    return uuid ? [uuid] : []
  }))]
}

export async function listOwnDeviceBorrows(commissionerId: number) {
  if (!(await borrowSchemaReady())) {
    return {
      incoming: [],
      outgoing: [],
      bookings: [],
      setupRequired: true,
      message: COMMISSIONER_BORROW_SETUP_MESSAGE,
    }
  }

  const [incoming, outgoing, rentals] = await Promise.all([
    listBorrows({ lenderId: commissionerId }),
    listBorrows({ requesterId: commissionerId }),
    getSupabaseAdminClient()
      .from('rental_requests')
      .select('uuid, code, status, rental_items(products(uuid, name))')
      .eq('commissioner_id', commissionerId)
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  if (rentals.error) {
    throw new AppError('We could not load those bookings.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: rentals.error })
  }

  const bookings = (rentals.data ?? []).flatMap((row) => {
    if (!canRequestCommissionerBorrow(row.status)) {
      return []
    }
    const items = Array.isArray(row.rental_items) ? row.rental_items : row.rental_items ? [row.rental_items] : []
    const product = items[0] && typeof items[0] === 'object' && 'products' in items[0]
      ? (Array.isArray((items[0] as { products?: unknown }).products)
          ? (items[0] as { products: Array<{ uuid?: string, name?: string }> }).products[0]
          : (items[0] as { products?: { uuid?: string, name?: string } | null }).products)
      : null
    return [{
      uuid: row.uuid,
      code: row.code,
      status: row.status,
      productUuid: product?.uuid || null,
      productName: product?.name || 'Equipment',
    }]
  })

  return {
    incoming: incoming.map(row => publicBorrow(row, commissionerId)),
    outgoing: outgoing.map(row => publicBorrow(row, commissionerId)),
    bookings,
    setupRequired: false,
    message: null,
  }
}

async function notifyBorrow(recipientId: number, input: {
  type: string
  title: string
  body: string
  page: string
  rentalCode?: string | null
  borrowUuid: string
}) {
  await insertNotification(getSupabaseAdminClient(), {
    recipient_id: recipientId,
    type: input.type,
    title: input.title,
    body: input.body,
    metadata: {
      page: input.page,
      rentalCode: input.rentalCode || null,
      borrowUuid: input.borrowUuid,
    },
  }).catch(() => undefined)
}

export async function requestDeviceBorrow(
  event: H3Event,
  commissionerId: number,
  input: { deviceUuid: string, rentalUuid: string },
) {
  if (!(await hostedSchemaReady())) {
    throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  if (!(await borrowSchemaReady())) {
    throw new AppError(COMMISSIONER_BORROW_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const identity = await findRentalIdentity(getSupabaseAdminClient(), input.rentalUuid)
  if (!identity || identity.commissioner_id !== commissionerId) {
    throw new AppError('Booking not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!canRequestCommissionerBorrow(identity.status)) {
    throw new AppError('Request a device while that booking is still open.', 409, ERROR_CODES.CONFLICT)
  }

  const device = await findRegisteredDeviceByUuid(getSupabaseAdminClient(), input.deviceUuid)
  if (!device) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const hosted = await findHostedDeviceByAssetId(device.id)
  if (!hosted) {
    throw new AppError('That device is not assigned to a commissioner.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  if (hosted.commissioner_id === commissionerId) {
    throw new AppError('That device is already assigned to you.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const rental = await rentalWindow(identity.uuid)
  const productUuids = rental ? productUuidsOf(rental) : new Set<string>()
  const hostedRows = await listHostedDevices({ assetUuid: input.deviceUuid })
  const product = productOf(hostedRows[0]!)
  if (!product?.uuid || (productUuids.size && !productUuids.has(product.uuid))) {
    throw new AppError('Choose a device for the equipment on that booking.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const peers = await listPeerHostedDevices(commissionerId, identity.uuid)
  const peer = peers.items.find(item => item.uuid === device.uuid)
  if (!peer || peer.availability !== 'available') {
    throw new AppError('That device is not available for those dates.', 409, ERROR_CODES.CONFLICT)
  }

  const existing = await findOpenBorrow(device.id, identity.id)
  if (existing) {
    throw new AppError('That device is already requested for this booking.', 409, ERROR_CODES.CONFLICT)
  }

  const created = await insertBorrow({
    equipment_asset_id: device.id,
    rental_id: identity.id,
    requester_id: commissionerId,
    lender_id: hosted.commissioner_id,
  })

  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.borrow.request',
    entity: 'commissioner_device_borrows',
    entityId: created.uuid,
    next: { deviceUuid: device.uuid, rentalUuid: identity.uuid },
  })

  await notifyBorrow(hosted.commissioner_id, {
    type: 'commissioner.device.borrow.requested',
    title: 'Device borrow request',
    body: `A commissioner asked to borrow ${device.asset_code} for booking ${identity.code}.`,
    page: 'commissioner-equipment',
    rentalCode: identity.code,
    borrowUuid: created.uuid,
  })

  const row = await findBorrowByUuid(created.uuid)
  if (!row) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return publicBorrow(row, commissionerId)
}

async function loadOwnedBorrow(uuid: string, commissionerId: number, role: 'lender' | 'requester') {
  const row = await findBorrowByUuid(uuid)
  if (!row) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (role === 'lender' && row.lender_id !== commissionerId) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (role === 'requester' && row.requester_id !== commissionerId) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return row
}

export async function approveDeviceBorrow(event: H3Event, commissionerId: number, uuid: string) {
  const row = await loadOwnedBorrow(uuid, commissionerId, 'lender')
  if (row.status !== 'pending') {
    throw new AppError('That borrow request is no longer waiting.', 409, ERROR_CODES.CONFLICT)
  }

  const rental = rentalOf(row)
  const asset = borrowAssetOf(row)
  if (!rental || !asset) {
    throw new AppError('Borrow request not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!canRequestCommissionerBorrow(rental.status)) {
    throw new AppError('That booking is no longer open.', 409, ERROR_CODES.CONFLICT)
  }

  const peers = await listPeerHostedDevices(row.requester_id, rental.uuid)
  const peer = peers.items.find(item => item.uuid === asset.uuid)
  if (!peer || (peer.availability !== 'available' && peer.borrowUuid !== row.uuid)) {
    throw new AppError('That device is not available for those dates.', 409, ERROR_CODES.CONFLICT)
  }

  await updateBorrowStatus(uuid, 'approved')
  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.borrow.approve',
    entity: 'commissioner_device_borrows',
    entityId: uuid,
    previous: { status: row.status },
    next: { status: 'approved' },
  })
  await notifyBorrow(row.requester_id, {
    type: 'commissioner.device.borrow.approved',
    title: 'Device borrow approved',
    body: `${asset.asset_code} is approved for booking ${rental.code}. You can assign it on that booking.`,
    page: 'commissioner-booking',
    rentalCode: rental.code,
    borrowUuid: uuid,
  })

  const next = await findBorrowByUuid(uuid)
  return publicBorrow(next || row, commissionerId)
}

export async function declineDeviceBorrow(event: H3Event, commissionerId: number, uuid: string) {
  const row = await loadOwnedBorrow(uuid, commissionerId, 'lender')
  if (row.status !== 'pending') {
    throw new AppError('That borrow request is no longer waiting.', 409, ERROR_CODES.CONFLICT)
  }
  const rental = rentalOf(row)
  const asset = borrowAssetOf(row)
  await updateBorrowStatus(uuid, 'declined')
  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.borrow.decline',
    entity: 'commissioner_device_borrows',
    entityId: uuid,
    previous: { status: row.status },
    next: { status: 'declined' },
  })
  await notifyBorrow(row.requester_id, {
    type: 'commissioner.device.borrow.declined',
    title: 'Device borrow declined',
    body: `${asset?.asset_code || 'That device'} was not lent for booking ${rental?.code || 'your booking'}.`,
    page: 'commissioner-equipment',
    rentalCode: rental?.code,
    borrowUuid: uuid,
  })
  const next = await findBorrowByUuid(uuid)
  return publicBorrow(next || row, commissionerId)
}

export async function cancelDeviceBorrow(event: H3Event, commissionerId: number, uuid: string) {
  const row = await loadOwnedBorrow(uuid, commissionerId, 'requester')
  if (row.status !== 'pending' && row.status !== 'approved') {
    throw new AppError('That borrow request cannot be cancelled.', 409, ERROR_CODES.CONFLICT)
  }
  await updateBorrowStatus(uuid, 'cancelled')
  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.borrow.cancel',
    entity: 'commissioner_device_borrows',
    entityId: uuid,
    previous: { status: row.status },
    next: { status: 'cancelled' },
  })
  const next = await findBorrowByUuid(uuid)
  return publicBorrow(next || row, commissionerId)
}

export async function approvedBorrowForRentalAsset(rentalId: number, assetId: number) {
  const row = await findOpenBorrow(assetId, rentalId)
  return row?.status === 'approved' ? row : null
}

export async function approvedBorrowsForRental(rentalId: number) {
  return listBorrows({ rentalId, statuses: ['approved'] })
}

export async function reservedBorrowBlocksAssignment(assetId: number, rentalUuid: string) {
  const reserved = await reservedByAsset(rentalUuid)
  return (reserved.get(assetId) ?? []).length > 0
}

export async function listApprovedBorrowRanges(productId: number, commissionerId: number) {
  const rows = await listApprovedBorrowOccupancy()
  return rows.flatMap((row) => {
    if (row.lender_id !== commissionerId) {
      return []
    }
    const rental = rentalOf(row)
    const asset = borrowAssetOf(row)
    if (!rental || !asset || asset.product_id !== productId || !borrowHoldIsOpen(rental)) {
      return []
    }
    return [{
      uuid: rental.uuid,
      starts_on: rental.starts_on,
      ends_on: rental.ends_on,
      pickup_at: rental.pickup_at,
      return_at: rental.return_at,
      quantity: 1,
    }]
  })
}
