import type { H3Event } from 'h3'
import { COMMISSIONER_HOSTING_SETUP_MESSAGE, hostedListedPrice, hostedPriceError, quoteHostedRentalLine } from '../../utils/commissioner-hosting'
import { personDisplayName } from '../../utils/person'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { findActiveCommissionerByReferralToken, findProfileKeyByUuid } from '../repositories/profile.repository'
import { findProductByUuid, listImagesByProductIds } from '../repositories/product.repository'
import { toCatalogProduct, type ProductRow } from '../../utils/catalog'
import { weeklyPriceFromDaily } from '../../utils/pricing'
import { isBookableProductStatus } from '../../utils/constants'
import type { CatalogProduct } from '../../types/catalog'
import type { CommissionerStorefront } from '../../types/commissioner-storefront'
import { getSupabaseAdminClient } from '../utils/supabase'
import {
  deleteHostedDevice,
  findAssetForHosting,
  findHostedDeviceByAssetId,
  findHostedDeviceByUuid,
  hostedSchemaReady,
  insertHostedDevice,
  listHostedAssetIds,
  listHostedDevices,
  markHostedRental,
  readCommissionerDailyPrice,
  readHostedRental,
  rentalHoldsHostedDevice,
  updateHostedDevicePrice,
  writeCommissionerDailyPrice,
  type HostedDeviceRow,
} from '../repositories/commissioner-hosting.repository'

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

function publicHostedDevice(row: HostedDeviceRow, floorDailyPrice: number) {
  const asset = assetOf(row)
  const product = productOf(row)
  const commissioner = commissionerOf(row)
  return {
    uuid: row.uuid,
    listedDailyPrice: hostedListedPrice(Number(row.listed_daily_price), floorDailyPrice),
    floorDailyPrice,
    asset: asset
      ? {
          uuid: asset.uuid,
          assetCode: asset.asset_code,
          serialNumber: asset.serial_number,
          status: asset.status,
        }
      : null,
    product: product
      ? {
          uuid: product.uuid,
          slug: product.slug,
          name: product.name,
          sku: product.sku,
        }
      : null,
    commissioner: commissioner
      ? {
          uuid: commissioner.uuid,
          firstName: commissioner.first_name,
          lastName: commissioner.last_name,
        }
      : null,
  }
}

export async function commissionerDailyPriceForProduct(productId: number) {
  const amount = await readCommissionerDailyPrice(productId)
  return amount
}

export async function saveCommissionerDailyPrice(productUuid: string, amount: number) {
  await writeCommissionerDailyPrice(productUuid, Math.max(0, amount))
}

export async function listAdminHostedDevices(productUuid?: string) {
  if (!(await hostedSchemaReady())) {
    return { items: [], setupRequired: true, message: COMMISSIONER_HOSTING_SETUP_MESSAGE }
  }

  const rows = await listHostedDevices({ productUuid })
  const items = []
  for (const row of rows) {
    const product = productOf(row)
    const floor = product ? (await readCommissionerDailyPrice(product.id)) ?? 0 : 0
    items.push(publicHostedDevice(row, floor))
  }
  return { items, setupRequired: false, message: null }
}

export async function listOwnHostedDevices(commissionerId: number) {
  if (!(await hostedSchemaReady())) {
    return { items: [], setupRequired: true, message: COMMISSIONER_HOSTING_SETUP_MESSAGE }
  }

  const rows = await listHostedDevices({ commissionerId })
  const items = []
  for (const row of rows) {
    const product = productOf(row)
    const floor = product ? (await readCommissionerDailyPrice(product.id)) ?? 0 : 0
    items.push(publicHostedDevice(row, floor))
  }
  return { items, setupRequired: false, message: null }
}

export async function assignHostedDevice(
  event: H3Event,
  input: { assetUuid: string, commissionerUuid: string },
) {
  if (!(await hostedSchemaReady())) {
    throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const commissioner = await findProfileKeyByUuid(getSupabaseAdminClient(), input.commissionerUuid)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('Choose a commissioner.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const asset = await findAssetForHosting(input.assetUuid)
  if (!asset) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const product = Array.isArray(asset.products) ? asset.products[0] : asset.products
  if (!product?.id) {
    throw new AppError('That device has no equipment.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const floor = await readCommissionerDailyPrice(product.id)
  if (floor === null) {
    throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  const priceError = hostedPriceError(floor, floor)
  if (priceError) {
    throw new AppError(priceError, 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const existing = await findHostedDeviceByAssetId(asset.id)
  if (existing) {
    throw new AppError('That device is already assigned to a commissioner.', 409, ERROR_CODES.CONFLICT)
  }

  const created = await insertHostedDevice({
    equipment_asset_id: asset.id,
    commissioner_id: commissioner.id,
    listed_daily_price: floor,
  })

  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.assign',
    entity: 'commissioner_hosted_devices',
    entityId: created.uuid,
    next: { assetUuid: asset.uuid, commissionerUuid: commissioner.uuid, listedDailyPrice: floor },
  })

  const row = await findHostedDeviceByUuid(created.uuid)
  if (!row) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return publicHostedDevice(row, floor)
}

export async function releaseHostedDevice(event: H3Event, uuid: string) {
  const row = await findHostedDeviceByUuid(uuid)
  if (!row) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const hostedRental = await getSupabaseAdminClient()
    .from('rental_requests')
    .select('id')
    .eq('commissioner_id', row.commissioner_id)
    .eq('hosted_listing', true)
    .in('status', ['draft', 'pending', 'awaiting_payment', 'paid', 'approved', 'ready_for_pickup', 'active', 'overdue'])
    .limit(20)

  if (!hostedRental.error) {
    for (const rental of hostedRental.data ?? []) {
      if (await rentalHoldsHostedDevice(rental.id)) {
        const held = await findHostedDeviceByAssetId(row.equipment_asset_id)
        if (held) {
          // A unit currently out on a hosted booking stays assigned until that booking releases it.
          const assignment = await getSupabaseAdminClient()
            .from('rental_asset_assignments')
            .select('id')
            .eq('equipment_asset_id', row.equipment_asset_id)
            .is('released_at', null)
            .limit(1)
          if ((assignment.data ?? []).length) {
            throw new AppError('That device is on a booking. Release it from the booking first.', 409, ERROR_CODES.CONFLICT)
          }
        }
      }
    }
  }

  await deleteHostedDevice(uuid)
  await recordAudit(event, getSupabaseAdminClient(), {
    action: 'commissioner.device.release',
    entity: 'commissioner_hosted_devices',
    entityId: uuid,
    previous: { assetUuid: assetOf(row)?.uuid ?? null },
  })
  return { uuid }
}

export async function updateOwnHostedPrice(commissionerId: number, uuid: string, listedDailyPrice: number) {
  const row = await findHostedDeviceByUuid(uuid)
  if (!row || row.commissioner_id !== commissionerId) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const product = productOf(row)
  const floor = product ? await readCommissionerDailyPrice(product.id) : null
  if (floor === null) {
    throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  const priceError = hostedPriceError(listedDailyPrice, floor)
  if (priceError) {
    throw new AppError(priceError, 422, ERROR_CODES.VALIDATION_ERROR)
  }

  await updateHostedDevicePrice(uuid, listedDailyPrice)
  const next = await findHostedDeviceByUuid(uuid)
  if (!next) {
    throw new AppError('Device not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return publicHostedDevice(next, floor)
}

export type HostedQuoteContext = {
  commissionerId: number
  commissionerUuid: string
  listedDailyPrice: number
  floorDailyPrice: number
  deviceCount: number
}

export async function resolveHostedListing(hostToken: string, productUuid: string): Promise<HostedQuoteContext> {
  if (!(await hostedSchemaReady())) {
    throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const commissioner = await findActiveCommissionerByReferralToken(getSupabaseAdminClient(), hostToken)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('That commissioner storefront was not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const product = await findProductByUuid(getSupabaseAdminClient(), productUuid)
  if (!product?.id) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const floor = await readCommissionerDailyPrice(product.id)
  if (floor === null || !(floor > 0)) {
    throw new AppError('That equipment is not offered on this commissioner storefront.', 409, ERROR_CODES.CONFLICT)
  }

  const rows = (await listHostedDevices({ commissionerId: commissioner.id, productUuid }))
    .filter(row => assetOf(row)?.status === 'available')
  if (!rows.length) {
    throw new AppError('That equipment is not offered on this commissioner storefront.', 409, ERROR_CODES.CONFLICT)
  }

  const listed = Math.min(...rows.map(row => hostedListedPrice(Number(row.listed_daily_price), floor)))
  return {
    commissionerId: commissioner.id,
    commissionerUuid: commissioner.uuid,
    listedDailyPrice: listed,
    floorDailyPrice: floor,
    deviceCount: rows.length,
  }
}

export async function hostedContextForCommissioner(commissionerId: number, commissionerUuid: string, productUuid: string) {
  if (!(await hostedSchemaReady())) {
    return null
  }
  const product = await findProductByUuid(getSupabaseAdminClient(), productUuid)
  if (!product?.id) {
    return null
  }
  const rows = await listHostedDevices({ commissionerId, productUuid })
  if (!rows.length) {
    return null
  }
  const floor = await readCommissionerDailyPrice(product.id)
  if (floor === null || !(floor > 0)) {
    return null
  }
  const priced = rows.filter(row => assetOf(row)?.status === 'available')
  const listedRows = priced.length ? priced : rows
  const listed = Math.min(...listedRows.map(row => hostedListedPrice(Number(row.listed_daily_price), floor)))
  return {
    commissionerId,
    commissionerUuid,
    listedDailyPrice: listed,
    floorDailyPrice: floor,
    deviceCount: priced.length,
  } satisfies HostedQuoteContext
}

export async function assignedProductUuidsForCommissioner(commissionerId: number) {
  if (!(await hostedSchemaReady())) {
    return []
  }
  const rows = await listHostedDevices({ commissionerId })
  return [...new Set(rows.flatMap((row) => {
    const uuid = productOf(row)?.uuid
    return uuid ? [uuid] : []
  }))]
}

export async function hostedContextForRental(rentalUuid: string): Promise<HostedQuoteContext | null> {
  const rental = await readHostedRental(rentalUuid)
  if (!rental?.commissioner_id) {
    return null
  }

  const { data } = await getSupabaseAdminClient()
    .from('profiles')
    .select('uuid')
    .eq('id', rental.commissioner_id)
    .maybeSingle()

  return {
    commissionerId: rental.commissioner_id,
    commissionerUuid: data?.uuid || '',
    listedDailyPrice: Number(rental.hosted_listed_daily ?? 0),
    floorDailyPrice: Number(rental.hosted_floor_daily ?? 0),
    deviceCount: 0,
  }
}

export async function hostedCommissionForRental(rentalUuid: string, input: {
  productUuid: string
  quantity: number
  days: number
}) {
  const hosted = await hostedContextForRental(rentalUuid)
  if (!hosted) {
    return null
  }
  const product = await findProductByUuid(getSupabaseAdminClient(), input.productUuid)
  const line = hostedLineForQuote(hosted, {
    longStayLess: Number(product?.long_stay_less ?? 0),
    longStayMinDays: Number(product?.long_stay_min_days ?? 3),
    quantity: input.quantity,
    days: input.days,
    depositAmount: 0,
  })
  return {
    hosted,
    commissionAmount: line.commissionAmount,
  }
}

export async function assertHostedCommissionerLocked(rentalUuid: string, commissionerUuid?: string) {
  const hosted = await hostedContextForRental(rentalUuid)
  if (!hosted) {
    return
  }
  if (!commissionerUuid || commissionerUuid !== hosted.commissionerUuid) {
    throw new AppError('A commissioner storefront booking stays with that commissioner.', 409, ERROR_CODES.CONFLICT)
  }
}

export async function saveHostedBooking(rentalUuid: string, context: HostedQuoteContext, commissionAmount: number) {
  await markHostedRental(rentalUuid, {
    commissionerId: context.commissionerId,
    floorDaily: context.floorDailyPrice,
    listedDaily: context.listedDailyPrice,
    commissionAmount,
  })
}

export async function hostedRentableStock(commissionerId: number, productUuid: string) {
  const count = await hostedDeviceCount(commissionerId, productUuid)
  return {
    quantity: count,
    damagedQuantity: 0,
    maintenanceQuantity: 0,
    lostQuantity: 0,
  }
}

export async function occupyingScopeFor(input: {
  host?: string | null
  exceptRentalUuid?: string
  commissionerId?: number
  productUuid?: string
}) {
  if (input.exceptRentalUuid) {
    const hosted = await hostedContextForRental(input.exceptRentalUuid)
    if (hosted) {
      return { hosted: true, commissionerId: hosted.commissionerId, context: hosted }
    }
  }
  if (input.host && input.productUuid) {
    const hosted = await resolveHostedListing(input.host, input.productUuid)
    return { hosted: true, commissionerId: hosted.commissionerId, context: hosted }
  }
  if (input.commissionerId && input.productUuid) {
    const hosted = await hostedContextForCommissioner(input.commissionerId, '', input.productUuid)
    if (hosted) {
      return { hosted: true, commissionerId: hosted.commissionerId, context: hosted }
    }
  }
  return { hosted: false as const, commissionerId: undefined, context: null }
}

export async function hostedShopAssetUuids() {
  const hosted = await listHostedAssetIds()
  return hosted.uuids
}

/** Admin Registered Devices: hosted units stay listed, with the commissioner who holds them. */
export async function hostedDevicesByAssetUuid() {
  const hosted = new Map<string, { commissionerUuid: string, commissionerName: string }>()
  if (!(await hostedSchemaReady())) {
    return hosted
  }

  const rows = await listHostedDevices()
  for (const row of rows) {
    const asset = assetOf(row)
    const commissioner = commissionerOf(row)
    if (!asset?.uuid) {
      continue
    }
    hosted.set(asset.uuid, {
      commissionerUuid: commissioner?.uuid || '',
      commissionerName: personDisplayName({
        firstName: commissioner?.first_name,
        lastName: commissioner?.last_name,
      }, 'Commissioner'),
    })
  }
  return hosted
}

export async function hostedDeviceCount(commissionerId: number, productUuid: string) {
  const rows = await listHostedDevices({ commissionerId, productUuid })
  return rows.filter(row => assetOf(row)?.status === 'available').length
}

export async function assertDeviceMatchesRental(assetId: number, rentalUuid: string) {
  if (!(await hostedSchemaReady())) {
    return
  }
  const hosted = await findHostedDeviceByAssetId(assetId)
  const rental = await readHostedRental(rentalUuid)
  const { findRentalIdentity } = await import('../repositories/rental.repository')
  const identity = await findRentalIdentity(getSupabaseAdminClient(), rentalUuid)
  if (hosted) {
    const { approvedBorrowForRentalAsset, reservedBorrowBlocksAssignment } = await import('./commissioner-borrow.service')
    if (await reservedBorrowBlocksAssignment(assetId, rentalUuid)) {
      throw new AppError('That device is borrowed for another booking.', 409, ERROR_CODES.CONFLICT)
    }
    if (rental && hosted.commissioner_id === rental.commissioner_id) {
      return
    }
    if (identity && await approvedBorrowForRentalAsset(identity.id, assetId)) {
      return
    }
    if (rental) {
      throw new AppError('Assign a device this commissioner hosts for that booking.', 422, ERROR_CODES.VALIDATION_ERROR)
    }
    throw new AppError('That device is assigned to a commissioner storefront.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
}

function storefrontIdentity(commissioner: {
  uuid: string
  referral_code?: string | null
  first_name?: string | null
  last_name?: string | null
}): Omit<CommissionerStorefront, 'items'> {
  return {
    uuid: commissioner.uuid,
    referralCode: commissioner.referral_code || null,
    firstName: commissioner.first_name || '',
    lastName: commissioner.last_name || '',
  }
}

function storefrontSupabaseUrl() {
  const config = useRuntimeConfig()
  return String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '')
}

function hostedCatalogProduct(
  row: ProductRow,
  images: Awaited<ReturnType<typeof listImagesByProductIds>>,
  listedDailyPrice: number,
  deviceCount: number,
): CatalogProduct {
  const catalog = toCatalogProduct(row, images, storefrontSupabaseUrl())
  const dailyPrice = catalog.dailyPrice === null ? null : listedDailyPrice
  return {
    ...catalog,
    dailyPrice,
    originalDailyPrice: null,
    onSale: false,
    saleEndsAt: null,
    weeklyPrice: catalog.weeklyPrice === null || dailyPrice === null
      ? catalog.weeklyPrice
      : weeklyPriceFromDaily(dailyPrice, catalog.longStayLess, catalog.longStayMinDays),
    originalWeeklyPrice: null,
    hourlyEnabled: false,
    hourlyPrice: null,
    originalHourlyPrice: null,
    onHourlySale: false,
    saleHourlyEndsAt: null,
    inStock: deviceCount > 0,
    comingSoon: false,
  }
}

export async function publicCommissionerStorefront(token: string): Promise<CommissionerStorefront> {
  const client = getSupabaseAdminClient()
  const commissioner = await findActiveCommissionerByReferralToken(client, token)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('Commissioner link not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const identity = storefrontIdentity(commissioner)
  if (!(await hostedSchemaReady())) {
    return { ...identity, items: [] }
  }

  const rows = await listHostedDevices({ commissionerId: commissioner.id })
  const grouped = new Map<string, { productId: number, listedDailyPrice: number, deviceCount: number, row: ProductRow }>()

  for (const row of rows) {
    const asset = assetOf(row)
    const product = productOf(row)
    if (!asset || !product || asset.status !== 'available') {
      continue
    }
    const floor = (await readCommissionerDailyPrice(product.id)) ?? 0
    if (!(floor > 0)) {
      continue
    }
    const listed = hostedListedPrice(Number(row.listed_daily_price), floor)
    const current = grouped.get(product.uuid)
    if (!current) {
      const full = await findProductByUuid(client, product.uuid)
      if (!full?.id || !isBookableProductStatus(full.status)) {
        continue
      }
      grouped.set(product.uuid, {
        productId: full.id,
        listedDailyPrice: listed,
        deviceCount: 1,
        row: full as ProductRow,
      })
    }
    else {
      current.deviceCount += 1
      current.listedDailyPrice = Math.min(current.listedDailyPrice, listed)
    }
  }

  const groupedItems = [...grouped.values()]
  const images = await listImagesByProductIds(client, groupedItems.map(item => item.productId))
  const imagesByProduct = new Map<number, typeof images>()
  for (const image of images) {
    const productId = Number(image.product_id)
    if (!productId) {
      continue
    }
    const current = imagesByProduct.get(productId) ?? []
    current.push(image)
    imagesByProduct.set(productId, current)
  }

  return {
    ...identity,
    items: groupedItems.map(item => hostedCatalogProduct(
      item.row,
      imagesByProduct.get(item.productId) ?? [],
      item.listedDailyPrice,
      item.deviceCount,
    )),
  }
}

export function hostedLineForQuote(context: HostedQuoteContext, input: {
  longStayLess: number
  longStayMinDays: number
  quantity: number
  days: number
  depositAmount: number
}) {
  return quoteHostedRentalLine({
    listedDailyPrice: context.listedDailyPrice,
    floorDailyPrice: context.floorDailyPrice,
    longStayLess: input.longStayLess,
    longStayMinDays: input.longStayMinDays,
    quantity: input.quantity,
    days: input.days,
    depositAmount: input.depositAmount,
  })
}
