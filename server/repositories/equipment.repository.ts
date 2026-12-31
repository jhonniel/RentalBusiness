import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { EquipmentStatus } from '../../utils/constants'
import { isDeviceAssignmentHolding } from '../../utils/registered-device'
import { AppError, ERROR_CODES } from '../utils/errors'

export const EQUIPMENT_STATUS_SETUP_MESSAGE = 'Paste the equipment asset status SQL (20261227020000_equipment_asset_use_statuses.sql) in Supabase to use In Use, Personal Use, and In Merchant.'

export function isMissingEquipmentStatusCheck(error: { code?: string, message?: string } | null) {
  return error?.code === '23514' && Boolean(error.message?.includes('equipment_assets_status_check'))
}

type Client = SupabaseClient<Database>

const ASSET_SELECT = `
  uuid,
  asset_code,
  serial_number,
  condition,
  status,
  purchase_cost,
  purchase_date,
  replacement_value,
  notes,
  products (
    uuid,
    name,
    sku
  )
`

const RENTED_NOW_STATUSES = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue'] as const

export async function listCurrentRentalHolds(client: Client, now = new Date().toISOString()) {
  const { data, error } = await client
    .from('rental_requests')
    .select('return_at, hosted_listing, rental_items!inner(quantity, product_id, products(uuid))')
    .in('status', [...RENTED_NOW_STATUSES])
    .lte('pickup_at', now)
    .gt('return_at', now)

  if (error && /hosted_listing/i.test(error.message || '')) {
    const fallback = await client
      .from('rental_requests')
      .select('return_at, rental_items!inner(quantity, product_id, products(uuid))')
      .in('status', [...RENTED_NOW_STATUSES])
      .lte('pickup_at', now)
      .gt('return_at', now)
    if (fallback.error) {
      throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: fallback.error })
    }
    return (fallback.data ?? []).flatMap((row) => {
      if (!row.return_at) {
        return []
      }
      const items = Array.isArray(row.rental_items) ? row.rental_items : [row.rental_items]
      return items.flatMap((item) => {
        const product = Array.isArray(item.products) ? item.products[0] : item.products
        if (!product?.uuid) {
          return []
        }
        return [{
          productId: item.product_id,
          productUuid: product.uuid,
          quantity: item.quantity,
          returnAt: row.return_at as string,
        }]
      })
    })
  }

  if (error) {
    throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).flatMap((row) => {
    if (!row.return_at || row.hosted_listing) {
      return []
    }

    const items = Array.isArray(row.rental_items) ? row.rental_items : [row.rental_items]
    return items.flatMap((item) => {
      const product = Array.isArray(item.products) ? item.products[0] : item.products
      if (!product?.uuid) {
        return []
      }

      return [{
        productId: item.product_id,
        productUuid: product.uuid,
        quantity: item.quantity,
        returnAt: row.return_at as string,
      }]
    })
  })
}

/** Units currently out: pickup has started and return is still ahead. Future bookings stay available. */
export async function listCommittedProductQuantities(client: Client, now = new Date().toISOString()) {
  const { data, error } = await client
    .from('rental_requests')
    .select('return_at, hosted_listing, rental_items!inner(quantity, products(uuid))')
    .in('status', [...RENTED_NOW_STATUSES])
    .lte('pickup_at', now)
    .gt('return_at', now)

  const fallback = error && /hosted_listing/i.test(error.message || '')
    ? await client
        .from('rental_requests')
        .select('return_at, rental_items!inner(quantity, products(uuid))')
        .in('status', [...RENTED_NOW_STATUSES])
        .lte('pickup_at', now)
        .gt('return_at', now)
    : null

  if (fallback?.error || (error && !fallback)) {
    throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: fallback?.error || error })
  }

  const totals = new Map<string, number>()
  for (const row of (fallback?.data ?? data ?? [])) {
    if (!row.return_at || ('hosted_listing' in row && row.hosted_listing)) {
      continue
    }
    const items = Array.isArray(row.rental_items) ? row.rental_items : [row.rental_items]
    for (const item of items) {
      const product = Array.isArray(item.products) ? item.products[0] : item.products
      if (!product?.uuid) {
        continue
      }
      totals.set(product.uuid, (totals.get(product.uuid) ?? 0) + Math.max(0, Number(item.quantity) || 0))
    }
  }
  return totals
}

/** Serialized units used for product stock and available-to-rent counts. */
export async function listAssetStockRows(client: Client) {
  const { data, error } = await client
    .from('equipment_assets')
    .select('uuid, status, products(uuid)')

  if (error) {
    throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).flatMap((row) => {
    const product = Array.isArray(row.products) ? row.products[0] : row.products
    if (!row.uuid || !product?.uuid) {
      return []
    }

    return [{
      uuid: row.uuid as string,
      status: String(row.status || ''),
      productUuid: product.uuid as string,
    }]
  })
}

type AssignmentHoldRental = {
  return_at?: string | null
  pickup_at?: string | null
  status?: string | null
  ends_on?: string | null
  hosted_listing?: boolean | null
}

/** Active registered-device assignments for inventory "rented" labeling. */
export async function listActiveAssetAssignmentHolds(client: Client, now = new Date().toISOString()) {
  const load = (withHosted: boolean) => client
    .from('rental_asset_assignments')
    .select(`
      equipment_assets!inner (
        uuid,
        product_id,
        products ( uuid )
      ),
      rental_requests!inner (
        return_at,
        pickup_at,
        status,
        ends_on
        ${withHosted ? ', hosted_listing' : ''}
      )
    `)
    .is('released_at', null)

  let { data, error } = await load(true)
  if (error && /hosted_listing/i.test(error.message || '')) {
    ({ data, error } = await load(false))
  }

  if (error) {
    // Assignments table may be missing until migrations run — fall back to product-qty labels.
    return [] as Array<{ assetUuid: string, productUuid: string, productId: number, returnAt: string }>
  }

  const nowDate = new Date(now)
  const nowMs = Date.parse(now)
  const holding = new Set<string>(RENTED_NOW_STATUSES)

  return (data ?? []).flatMap((row) => {
    const asset = (Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets) as {
      uuid?: string
      product_id?: number
      products?: { uuid?: string } | Array<{ uuid?: string }> | null
    } | null
    const rental = (Array.isArray(row.rental_requests) ? row.rental_requests[0] : row.rental_requests) as AssignmentHoldRental | null
    const product = asset
      ? (Array.isArray(asset.products) ? asset.products[0] : asset.products)
      : null

    if (!asset?.uuid || !product?.uuid || !rental?.status) {
      return []
    }

    const hosted = Boolean(rental.hosted_listing)
    if (hosted) {
      if (!isDeviceAssignmentHolding(rental, nowDate) || !rental.return_at) {
        return []
      }
    }
    else {
      if (!rental.return_at || !holding.has(rental.status)) {
        return []
      }

      const returnMs = Date.parse(rental.return_at)
      if (!Number.isFinite(returnMs) || returnMs <= nowMs) {
        return []
      }

      if (rental.pickup_at) {
        const pickupMs = Date.parse(rental.pickup_at)
        if (Number.isFinite(pickupMs) && pickupMs > nowMs) {
          return []
        }
      }
    }

    return [{
      assetUuid: asset.uuid as string,
      productUuid: product.uuid as string,
      productId: Number(asset.product_id || 0),
      returnAt: rental.return_at as string,
    }]
  })
}

export async function listAssets(client: Client, filters: {
  search?: string
  status?: EquipmentStatus
  productId?: number
  productIds?: number[]
  from: number
  to: number
}) {
  let query = client
    .from('equipment_assets')
    .select(ASSET_SELECT, { count: 'exact' })
    .order('asset_code')
    .range(filters.from, filters.to)

  if (filters.status) {
    query = query.eq('status', filters.status)
  }

  if (filters.productIds?.length) {
    query = query.in('product_id', filters.productIds)
  }

  if (filters.productId) {
    query = query.eq('product_id', filters.productId)
  }

  if (filters.search) {
    query = query.or(`asset_code.ilike.%${filters.search}%,serial_number.ilike.%${filters.search}%`)
  }

  const { data, error, count } = await query

  if (error) {
    throw new AppError('We could not load inventory.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return { rows: data ?? [], total: count ?? 0 }
}

export async function insertAsset(client: Client, values: Database['public']['Tables']['equipment_assets']['Insert']) {
  const { data, error } = await client
    .from('equipment_assets')
    .insert(values)
    .select(ASSET_SELECT)
    .single()

  if (error || !data) {
    if (isMissingEquipmentStatusCheck(error)) {
      throw new AppError(EQUIPMENT_STATUS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not save that asset.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function updateAssetByUuid(
  client: Client,
  uuid: string,
  values: Database['public']['Tables']['equipment_assets']['Update'],
) {
  const { data, error } = await client
    .from('equipment_assets')
    .update(values)
    .eq('uuid', uuid)
    .select(ASSET_SELECT)
    .single()

  if (error || !data) {
    if (isMissingEquipmentStatusCheck(error)) {
      throw new AppError(EQUIPMENT_STATUS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not update that asset.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}
