import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { DeviceLookupAdRow } from '../../utils/device-lookup-ad'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

const AD_SELECT = `
  uuid,
  title,
  subtitle,
  image_storage_path,
  link_url,
  sort_order,
  is_active,
  updated_at
`

export const DEVICE_LOOKUP_AD_SETUP_MESSAGE
  = 'Paste the device lookup ads SQL in Supabase to turn on Device lookup promotions.'

function table(client: Client) {
  return (client as unknown as SupabaseClient).from('device_lookup_ads')
}

export function isMissingDeviceLookupAdTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function failure(message: string, error: { code?: string } | null): never {
  if (isMissingDeviceLookupAdTable(error)) {
    throw new AppError(DEVICE_LOOKUP_AD_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
}

export async function listDeviceLookupAds(client: Client, activeOnly = false): Promise<DeviceLookupAdRow[] | null> {
  let query = table(client)
    .select(AD_SELECT)
    .order('sort_order')
    .order('created_at')
    .limit(40)
  if (activeOnly) {
    query = query.eq('is_active', true)
  }
  const { data, error } = await query
  if (isMissingDeviceLookupAdTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load the Device lookup promotions.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as unknown as DeviceLookupAdRow[]
}

export async function findDeviceLookupAdByUuid(client: Client, uuid: string): Promise<DeviceLookupAdRow | null> {
  const { data, error } = await table(client).select(AD_SELECT).eq('uuid', uuid).maybeSingle()
  if (error) {
    failure('We could not load that promotion.', error)
  }
  return (data as unknown as DeviceLookupAdRow | null) ?? null
}

export async function createDeviceLookupAd(client: Client, input: {
  title: string
  subtitle: string | null
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
  imageStoragePath?: string | null
}) {
  const { data, error } = await table(client)
    .insert({
      title: input.title,
      subtitle: input.subtitle,
      link_url: input.linkUrl,
      sort_order: input.sortOrder,
      is_active: input.isActive,
      image_storage_path: input.imageStoragePath ?? null,
    })
    .select(AD_SELECT)
    .single()
  if (error || !data) {
    failure('We could not add that promotion.', error)
  }
  return data as unknown as DeviceLookupAdRow
}

export async function updateDeviceLookupAd(client: Client, uuid: string, input: {
  title: string
  subtitle: string | null
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
}) {
  const { data, error } = await table(client)
    .update({
      title: input.title,
      subtitle: input.subtitle,
      link_url: input.linkUrl,
      sort_order: input.sortOrder,
      is_active: input.isActive,
    })
    .eq('uuid', uuid)
    .select(AD_SELECT)
    .maybeSingle()
  if (error) {
    failure('We could not update that promotion.', error)
  }
  if (!data) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as DeviceLookupAdRow
}

export async function updateDeviceLookupAdImagePath(client: Client, uuid: string, storagePath: string | null) {
  const { data, error } = await table(client)
    .update({ image_storage_path: storagePath })
    .eq('uuid', uuid)
    .select(AD_SELECT)
    .maybeSingle()
  if (error) {
    failure('We could not update that promo image.', error)
  }
  if (!data) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as DeviceLookupAdRow
}

export async function deleteDeviceLookupAd(client: Client, uuid: string) {
  const { error } = await table(client).delete().eq('uuid', uuid)
  if (error) {
    failure('We could not delete that promotion.', error)
  }
}
