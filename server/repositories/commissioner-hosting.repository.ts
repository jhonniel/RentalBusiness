import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { COMMISSIONER_HOSTING_SETUP_MESSAGE } from '../../utils/commissioner-hosting'
import { AppError, ERROR_CODES } from '../utils/errors'
import { getSupabaseAdminClient } from '../utils/supabase'

type Client = SupabaseClient<Database>

export type HostedDeviceRow = {
  id: number
  uuid: string
  equipment_asset_id: number
  commissioner_id: number
  listed_daily_price: number
  equipment_assets: {
    uuid: string
    asset_code: string
    serial_number: string | null
    status: string
    product_id: number
    products: { id: number, uuid: string, slug: string, name: string, sku: string } | { id: number, uuid: string, slug: string, name: string, sku: string }[] | null
  } | {
    uuid: string
    asset_code: string
    serial_number: string | null
    status: string
    product_id: number
    products: { id: number, uuid: string, slug: string, name: string, sku: string } | { id: number, uuid: string, slug: string, name: string, sku: string }[] | null
  }[] | null
  profiles: {
    uuid: string
    first_name: string
    last_name: string
    role: string
  } | {
    uuid: string
    first_name: string
    last_name: string
    role: string
  }[] | null
}

const HOSTED_SELECT = `
  id,
  uuid,
  equipment_asset_id,
  commissioner_id,
  listed_daily_price,
  equipment_assets!inner (
    uuid,
    asset_code,
    serial_number,
    status,
    product_id,
    products!inner ( id, uuid, slug, name, sku )
  ),
  profiles!commissioner_hosted_devices_commissioner_id_fkey (
    uuid,
    first_name,
    last_name,
    role
  )
`

export function isMissingHostedSchema(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /commissioner_hosted_devices|commissioner_daily_price|hosted_listing|hosted_floor_daily|hosted_listed_daily/i.test(text)
    && (error.code === '42P01' || error.code === '42703' || error.code === 'PGRST204' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

function missingSchema(error: { code?: string, message?: string } | null): never {
  throw new AppError(COMMISSIONER_HOSTING_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
}

export async function hostedSchemaReady() {
  const { error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .select('id')
    .limit(1)
  if (!error) {
    return true
  }
  if (isMissingHostedSchema(error)) {
    return false
  }
  throw new AppError('We could not load commissioner equipment.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function listHostedDevices(filters: {
  productUuid?: string
  commissionerId?: number
  assetUuid?: string
} = {}) {
  let query = getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .select(HOSTED_SELECT)
    .order('id', { ascending: true })

  if (filters.commissionerId) {
    query = query.eq('commissioner_id', filters.commissionerId)
  }

  const { data, error } = await query
  if (error) {
    if (isMissingHostedSchema(error)) {
      return [] as HostedDeviceRow[]
    }
    throw new AppError('We could not load commissioner equipment.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return ((data ?? []) as unknown as HostedDeviceRow[]).filter((row) => {
    const asset = Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets
    const product = asset
      ? (Array.isArray(asset.products) ? asset.products[0] : asset.products)
      : null
    if (filters.productUuid && product?.uuid !== filters.productUuid) {
      return false
    }
    if (filters.assetUuid && asset?.uuid !== filters.assetUuid) {
      return false
    }
    return true
  })
}

export async function findHostedDeviceByUuid(uuid: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .select(HOSTED_SELECT)
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    if (isMissingHostedSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not load that commissioner device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? null) as unknown as HostedDeviceRow | null
}

export async function findHostedDeviceByAssetId(assetId: number) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .select('id, uuid, commissioner_id, equipment_asset_id, listed_daily_price')
    .eq('equipment_asset_id', assetId)
    .maybeSingle()

  if (error) {
    if (isMissingHostedSchema(error)) {
      return null
    }
    throw new AppError('We could not load that commissioner device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function insertHostedDevice(values: {
  equipment_asset_id: number
  commissioner_id: number
  listed_daily_price: number
}) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .insert(values)
    .select('uuid')
    .single()

  if (error || !data) {
    if (isMissingHostedSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not assign that device.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function updateHostedDevicePrice(uuid: string, listedDailyPrice: number) {
  const { error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .update({ listed_daily_price: listedDailyPrice, updated_at: new Date().toISOString() })
    .eq('uuid', uuid)

  if (error) {
    if (isMissingHostedSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not save that commissioner price.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function deleteHostedDevice(uuid: string) {
  const { error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .delete()
    .eq('uuid', uuid)

  if (error) {
    if (isMissingHostedSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not return that device to the shop.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function readCommissionerDailyPrice(productId: number) {
  const { data, error } = await getSupabaseAdminClient()
    .from('products')
    .select('commissioner_daily_price')
    .eq('id', productId)
    .maybeSingle()

  if (error) {
    if (isMissingHostedSchema(error)) {
      return null
    }
    throw new AppError('We could not load the commissioner price.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ? Number((data as { commissioner_daily_price?: number | null }).commissioner_daily_price ?? 0) : 0
}

export async function writeCommissionerDailyPrice(productUuid: string, amount: number) {
  const { error } = await getSupabaseAdminClient()
    .from('products')
    .update({ commissioner_daily_price: amount })
    .eq('uuid', productUuid)

  if (error) {
    if (isMissingHostedSchema(error)) {
      if (!(amount > 0)) {
        return false
      }
      missingSchema(error)
    }
    throw new AppError('We could not save the commissioner price.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return true
}

export async function readHostedRental(uuid: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from('rental_requests')
    .select('id, uuid, commissioner_id, hosted_listing, hosted_floor_daily, hosted_listed_daily')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    if (isMissingHostedSchema(error)) {
      return null
    }
    throw new AppError('We could not load that booking.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  if (!data || !(data as { hosted_listing?: boolean }).hosted_listing) {
    return null
  }

  const row = data as {
    id: number
    uuid: string
    commissioner_id: number | null
    hosted_listing: boolean
    hosted_floor_daily: number | null
    hosted_listed_daily: number | null
  }

  return row
}

export async function markHostedRental(uuid: string, values: {
  commissionerId: number
  floorDaily: number
  listedDaily: number
  commissionAmount: number
}) {
  const { error } = await getSupabaseAdminClient()
    .from('rental_requests')
    .update({
      commissioner_id: values.commissionerId,
      commission_per_day: 0,
      commission_amount: values.commissionAmount,
      hosted_listing: true,
      hosted_floor_daily: values.floorDaily,
      hosted_listed_daily: values.listedDaily,
    })
    .eq('uuid', uuid)

  if (error) {
    if (isMissingHostedSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not save that commissioner booking.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function listHostedAssetIds() {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_hosted_devices')
    .select('equipment_asset_id, equipment_assets!inner(uuid)')

  if (error) {
    if (isMissingHostedSchema(error)) {
      return { ids: new Set<number>(), uuids: new Set<string>() }
    }
    throw new AppError('We could not load commissioner equipment.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  const ids = new Set<number>()
  const uuids = new Set<string>()
  for (const row of data ?? []) {
    const asset = Array.isArray(row.equipment_assets) ? row.equipment_assets[0] : row.equipment_assets
    ids.add(Number(row.equipment_asset_id))
    if (asset && typeof asset === 'object' && 'uuid' in asset && asset.uuid) {
      uuids.add(String(asset.uuid))
    }
  }
  return { ids, uuids }
}

export async function findAssetForHosting(assetUuid: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from('equipment_assets')
    .select('id, uuid, status, product_id, products(id, uuid, name)')
    .eq('uuid', assetUuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that device.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function rentalHoldsHostedDevice(rentalId: number) {
  const { data, error } = await getSupabaseAdminClient()
    .from('rental_asset_assignments')
    .select('equipment_asset_id')
    .eq('rental_id', rentalId)
    .is('released_at', null)

  if (error) {
    return false
  }

  const hosted = await listHostedAssetIds()
  return (data ?? []).some(row => hosted.ids.has(Number(row.equipment_asset_id)))
}

export type { Client }
