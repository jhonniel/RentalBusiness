import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { LandingAdvertiseImageRow, LandingAdvertiseRow } from '../../utils/landing-advertise'
import {
  LANDING_ADVERTISE_IMAGES_MESSAGE,
  LANDING_ADVERTISE_LINK_MESSAGE,
  LANDING_ADVERTISE_MANY_MESSAGE,
  LANDING_ADVERTISE_SETUP_MESSAGE,
} from '../../utils/landing-advertise'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

const AD_SELECT = 'uuid, title, body, image_storage_path, link_url, sort_order, is_active'
const AD_SELECT_NO_LINK = 'uuid, title, body, image_storage_path, sort_order, is_active'
const AD_SELECT_LEGACY = 'uuid, title, body, image_storage_path, is_active'

export function isMissingLandingAdvertiseImages(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /landing_popup_ad_images/i.test(text)
}

export function isMissingLandingAdvertiseTable(error: { code?: string, message?: string } | null) {
  if (
    !error
    || isMissingLandingAdvertiseMany(error)
    || isMissingLandingAdvertiseLink(error)
    || isMissingLandingAdvertiseImages(error)
  ) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return error.code === '42P01'
    || error.code === 'PGRST205'
    || (/landing_popup_ads/i.test(text) && /schema cache|does not exist|could not find/i.test(text))
}

export function isMissingLandingAdvertiseLink(error: { code?: string, message?: string } | null) {
  if (!error || isMissingLandingAdvertiseImages(error)) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /link_url/i.test(text)
}

export function isMissingLandingAdvertiseMany(error: { code?: string, message?: string } | null) {
  if (!error || isMissingLandingAdvertiseLink(error) || isMissingLandingAdvertiseImages(error)) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return error.code === 'PGRST204'
    || error.code === '42703'
    || /sort_order/i.test(text)
    || /landing_popup_ads_one_row_idx/i.test(text)
}

function table(client: Client) {
  return (client as unknown as SupabaseClient).from('landing_popup_ads')
}

function imagesTable(client: Client) {
  return (client as unknown as SupabaseClient).from('landing_popup_ad_images')
}

function asRows(data: unknown, defaults: Partial<LandingAdvertiseRow> = {}): LandingAdvertiseRow[] {
  return ((data ?? []) as Array<Partial<LandingAdvertiseRow>>).map(row => ({
    uuid: row.uuid || '',
    title: row.title || '',
    body: row.body || '',
    image_storage_path: row.image_storage_path ?? null,
    link_url: row.link_url ?? defaults.link_url ?? null,
    sort_order: row.sort_order ?? defaults.sort_order ?? 0,
    is_active: Boolean(row.is_active),
  }))
}

function failure(message: string, error: { code?: string, message?: string } | null): never {
  if (isMissingLandingAdvertiseTable(error)) {
    throw new AppError(LANDING_ADVERTISE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (isMissingLandingAdvertiseLink(error)) {
    throw new AppError(LANDING_ADVERTISE_LINK_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (isMissingLandingAdvertiseImages(error)) {
    throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (isMissingLandingAdvertiseMany(error) || error?.code === '23505') {
    throw new AppError(LANDING_ADVERTISE_MANY_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
}

async function selectAdvertise(
  client: Client,
  columns: string,
  activeOnly = false,
) {
  let query = table(client)
    .select(columns)
    .order(columns.includes('sort_order') ? 'sort_order' : 'created_at')
    .limit(40)
  if (columns.includes('sort_order')) {
    query = query.order('created_at')
  }
  if (activeOnly) {
    query = query.eq('is_active', true)
  }
  return query
}

export async function listLandingAdvertise(
  client: Client,
  activeOnly = false,
): Promise<LandingAdvertiseRow[] | null> {
  const full = await selectAdvertise(client, AD_SELECT, activeOnly)
  if (isMissingLandingAdvertiseTable(full.error)) {
    return null
  }

  if (isMissingLandingAdvertiseLink(full.error)) {
    const withoutLink = await selectAdvertise(client, AD_SELECT_NO_LINK, activeOnly)
    if (isMissingLandingAdvertiseTable(withoutLink.error)) {
      return null
    }
    if (isMissingLandingAdvertiseMany(withoutLink.error)) {
      return listLegacyAdvertise(client, activeOnly)
    }
    if (withoutLink.error) {
      throw new AppError('We could not load the landing advertise.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: withoutLink.error })
    }
    const rows = asRows(withoutLink.data, { link_url: null })
    return activeOnly ? rows.filter(row => row.is_active) : rows
  }

  if (isMissingLandingAdvertiseMany(full.error)) {
    return listLegacyAdvertise(client, activeOnly)
  }
  if (full.error) {
    throw new AppError('We could not load the landing advertise.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: full.error })
  }
  return asRows(full.data)
}

async function listLegacyAdvertise(client: Client, activeOnly: boolean) {
  const fallback = await table(client)
    .select(AD_SELECT_LEGACY)
    .order('created_at')
    .limit(40)
  if (fallback.error) {
    if (isMissingLandingAdvertiseTable(fallback.error)) {
      return null
    }
    throw new AppError('We could not load the landing advertise.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: fallback.error })
  }
  const rows = asRows(fallback.data, { sort_order: 0, link_url: null })
  return activeOnly ? rows.filter(row => row.is_active) : rows
}

export async function findLandingAdvertiseByUuid(client: Client, uuid: string): Promise<LandingAdvertiseRow | null> {
  const rows = await listLandingAdvertise(client)
  if (!rows) {
    throw new AppError(LANDING_ADVERTISE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  return rows.find(row => row.uuid === uuid) ?? null
}

type AdvertiseWrite = {
  title: string
  body: string
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
}

export async function createLandingAdvertise(client: Client, input: AdvertiseWrite) {
  const payload = {
    title: input.title,
    body: input.body,
    link_url: input.linkUrl,
    sort_order: input.sortOrder,
    is_active: input.isActive,
  }
  const { data, error } = await table(client)
    .insert(payload)
    .select(AD_SELECT)
    .single()

  if (isMissingLandingAdvertiseLink(error)) {
    if (input.linkUrl) {
      throw new AppError(LANDING_ADVERTISE_LINK_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    const withoutLink = await table(client)
      .insert({
        title: input.title,
        body: input.body,
        sort_order: input.sortOrder,
        is_active: input.isActive,
      })
      .select(AD_SELECT_NO_LINK)
      .single()
    if (isMissingLandingAdvertiseMany(withoutLink.error)) {
      return createLegacyAdvertise(client, input)
    }
    if (withoutLink.error || !withoutLink.data) {
      failure('We could not add that advertise.', withoutLink.error)
    }
    return asRows([withoutLink.data], { link_url: null })[0]!
  }

  if (isMissingLandingAdvertiseMany(error)) {
    return createLegacyAdvertise(client, input)
  }

  if (error || !data) {
    failure('We could not add that advertise.', error)
  }
  return asRows([data])[0]!
}

async function createLegacyAdvertise(client: Client, input: AdvertiseWrite) {
  if (input.linkUrl) {
    throw new AppError(LANDING_ADVERTISE_LINK_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  const legacy = await table(client)
    .insert({
      title: input.title,
      body: input.body,
      is_active: input.isActive,
    })
    .select(AD_SELECT_LEGACY)
    .single()
  if (legacy.error || !legacy.data) {
    failure('We could not add that advertise.', legacy.error)
  }
  const row = asRows([legacy.data], { sort_order: 0, link_url: null })[0]
  if (!row) {
    throw new AppError('We could not add that advertise.', 400, ERROR_CODES.VALIDATION_ERROR)
  }
  return row
}

export async function updateLandingAdvertise(
  client: Client,
  uuid: string,
  input: AdvertiseWrite,
) {
  const { data, error } = await table(client)
    .update({
      title: input.title,
      body: input.body,
      link_url: input.linkUrl,
      sort_order: input.sortOrder,
      is_active: input.isActive,
    })
    .eq('uuid', uuid)
    .select(AD_SELECT)
    .maybeSingle()

  if (isMissingLandingAdvertiseLink(error)) {
    if (input.linkUrl) {
      throw new AppError(LANDING_ADVERTISE_LINK_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    const withoutLink = await table(client)
      .update({
        title: input.title,
        body: input.body,
        sort_order: input.sortOrder,
        is_active: input.isActive,
      })
      .eq('uuid', uuid)
      .select(AD_SELECT_NO_LINK)
      .maybeSingle()
    if (isMissingLandingAdvertiseMany(withoutLink.error)) {
      return updateLegacyAdvertise(client, uuid, input)
    }
    if (withoutLink.error) {
      failure('We could not save that advertise.', withoutLink.error)
    }
    if (!withoutLink.data) {
      throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    return asRows([withoutLink.data], { link_url: null })[0]!
  }

  if (isMissingLandingAdvertiseMany(error)) {
    return updateLegacyAdvertise(client, uuid, input)
  }

  if (error) {
    failure('We could not save that advertise.', error)
  }
  if (!data) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return asRows([data])[0]!
}

async function updateLegacyAdvertise(client: Client, uuid: string, input: AdvertiseWrite) {
  if (input.linkUrl) {
    throw new AppError(LANDING_ADVERTISE_LINK_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }
  const legacy = await table(client)
    .update({
      title: input.title,
      body: input.body,
      is_active: input.isActive,
    })
    .eq('uuid', uuid)
    .select(AD_SELECT_LEGACY)
    .maybeSingle()
  if (legacy.error) {
    failure('We could not save that advertise.', legacy.error)
  }
  if (!legacy.data) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const row = asRows([legacy.data], { sort_order: 0, link_url: null })[0]
  if (!row) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return row
}

export async function updateLandingAdvertiseImagePath(
  client: Client,
  uuid: string,
  imageStoragePath: string | null,
) {
  const { data, error } = await table(client)
    .update({ image_storage_path: imageStoragePath })
    .eq('uuid', uuid)
    .select(AD_SELECT)
    .maybeSingle()

  if (isMissingLandingAdvertiseLink(error)) {
    const withoutLink = await table(client)
      .update({ image_storage_path: imageStoragePath })
      .eq('uuid', uuid)
      .select(AD_SELECT_NO_LINK)
      .maybeSingle()
    if (isMissingLandingAdvertiseMany(withoutLink.error)) {
      return updateLegacyImagePath(client, uuid, imageStoragePath)
    }
    if (withoutLink.error) {
      failure('We could not save the advertise image.', withoutLink.error)
    }
    if (!withoutLink.data) {
      throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    return asRows([withoutLink.data], { link_url: null })[0]!
  }

  if (isMissingLandingAdvertiseMany(error)) {
    return updateLegacyImagePath(client, uuid, imageStoragePath)
  }

  if (error) {
    failure('We could not save the advertise image.', error)
  }
  if (!data) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return asRows([data])[0]!
}

async function updateLegacyImagePath(client: Client, uuid: string, imageStoragePath: string | null) {
  const legacy = await table(client)
    .update({ image_storage_path: imageStoragePath })
    .eq('uuid', uuid)
    .select(AD_SELECT_LEGACY)
    .maybeSingle()
  if (legacy.error) {
    failure('We could not save the advertise image.', legacy.error)
  }
  if (!legacy.data) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const row = asRows([legacy.data], { sort_order: 0, link_url: null })[0]
  if (!row) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return row
}

export async function deleteLandingAdvertise(client: Client, uuid: string) {
  const { error } = await table(client).delete().eq('uuid', uuid)
  if (error) {
    failure('We could not delete that advertise.', error)
  }
}

export async function findLandingAdvertiseIdByUuid(client: Client, uuid: string): Promise<number | null> {
  const { data, error } = await table(client)
    .select('id')
    .eq('uuid', uuid)
    .maybeSingle()
  if (isMissingLandingAdvertiseTable(error)) {
    throw new AppError(LANDING_ADVERTISE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error) {
    throw new AppError('We could not load the landing advertise.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  const id = (data as { id?: number } | null)?.id
  return typeof id === 'number' ? id : null
}

function asImageRows(data: unknown): LandingAdvertiseImageRow[] {
  return ((data ?? []) as Array<{
    uuid?: string
    storage_path?: string
    sort_order?: number
    landing_popup_ads?: { uuid?: string } | Array<{ uuid?: string }> | null
  }>).flatMap((row) => {
    const nested = Array.isArray(row.landing_popup_ads) ? row.landing_popup_ads[0] : row.landing_popup_ads
    const adUuid = nested?.uuid || ''
    if (!row.uuid || !row.storage_path || !adUuid) {
      return []
    }
    return [{
      uuid: row.uuid,
      ad_uuid: adUuid,
      storage_path: row.storage_path,
      sort_order: row.sort_order ?? 0,
    }]
  })
}

export async function listLandingAdvertiseImages(client: Client): Promise<LandingAdvertiseImageRow[] | null> {
  const { data, error } = await imagesTable(client)
    .select('uuid, storage_path, sort_order, landing_popup_ads!inner(uuid)')
    .order('sort_order')
    .order('created_at')
    .limit(200)
  if (isMissingLandingAdvertiseImages(error) || isMissingLandingAdvertiseTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load the advertise images.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return asImageRows(data)
}

export async function insertLandingAdvertiseImage(
  client: Client,
  input: { adId: number, storagePath: string, sortOrder: number },
) {
  const { data, error } = await imagesTable(client)
    .insert({
      ad_id: input.adId,
      storage_path: input.storagePath,
      sort_order: input.sortOrder,
    })
    .select('uuid, storage_path, sort_order, landing_popup_ads!inner(uuid)')
    .single()
  if (isMissingLandingAdvertiseImages(error)) {
    throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error || !data) {
    failure('We could not save that advertise image.', error)
  }
  const row = asImageRows([data])[0]
  if (!row) {
    throw new AppError('We could not save that advertise image.', 400, ERROR_CODES.VALIDATION_ERROR)
  }
  return row
}

export async function findLandingAdvertiseImageByUuid(client: Client, imageUuid: string) {
  const { data, error } = await imagesTable(client)
    .select('uuid, storage_path, sort_order, landing_popup_ads!inner(uuid)')
    .eq('uuid', imageUuid)
    .maybeSingle()
  if (isMissingLandingAdvertiseImages(error)) {
    throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error) {
    throw new AppError('We could not load that advertise image.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data ? asImageRows([data])[0] ?? null : null
}

export async function deleteLandingAdvertiseImage(client: Client, imageUuid: string) {
  const { error } = await imagesTable(client).delete().eq('uuid', imageUuid)
  if (isMissingLandingAdvertiseImages(error)) {
    throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error) {
    failure('We could not remove that advertise image.', error)
  }
}

export async function deleteLandingAdvertiseImagesForAd(client: Client, adId: number) {
  const { error } = await imagesTable(client).delete().eq('ad_id', adId)
  if (isMissingLandingAdvertiseImages(error)) {
    return
  }
  if (error) {
    failure('We could not remove those advertise images.', error)
  }
}

export async function deleteLandingAdvertiseImagesByPaths(
  client: Client,
  adId: number,
  storagePaths: string[],
) {
  if (!storagePaths.length) {
    return
  }
  const { error } = await imagesTable(client)
    .delete()
    .eq('ad_id', adId)
    .in('storage_path', storagePaths)
  if (isMissingLandingAdvertiseImages(error)) {
    return
  }
  if (error) {
    failure('We could not remove those advertise images.', error)
  }
}
