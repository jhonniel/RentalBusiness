import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { AdminDeviceLookupAdListResponse, PublicDeviceLookupAdsResponse } from '../../types/device-lookup-ad'
import type { DeviceLookupAdInput } from '../../utils/device-lookup-ad-validation'
import type { DeviceLookupPageAppearanceInput } from '../../utils/device-lookup-page-validation'
import { sortDeviceLookupAds, toPublicDeviceLookupAd } from '../../utils/device-lookup-ad'
import {
  DEVICE_LOOKUP_PAGE_SETTING_KEY,
  normalizeDeviceLookupPageAppearance,
} from '../../utils/device-lookup-page'
import { STORAGE_BUCKETS } from '../../utils/storage'
import { compressImageForStorage, type UploadPart } from '../utils/image-compress'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findSettingByKey, upsertSetting } from '../repositories/setting.repository'
import {
  createDeviceLookupAd,
  deleteDeviceLookupAd,
  findDeviceLookupAdByUuid,
  listDeviceLookupAds,
  updateDeviceLookupAd,
  updateDeviceLookupAdImagePath,
} from '../repositories/device-lookup-ad.repository'

type Client = SupabaseClient<Database>

const AD_BUCKET = STORAGE_BUCKETS.deviceLookupAdImages

function supabasePublicUrl() {
  const config = useRuntimeConfig()
  return String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
}

function mapAds(rows: NonNullable<Awaited<ReturnType<typeof listDeviceLookupAds>>>) {
  return sortDeviceLookupAds(rows.map(row => toPublicDeviceLookupAd(row, supabasePublicUrl())))
}

async function loadPageAppearance(client: Client) {
  const setting = await findSettingByKey(client, DEVICE_LOOKUP_PAGE_SETTING_KEY).catch(() => null)
  return normalizeDeviceLookupPageAppearance(setting?.value)
}

export async function getPublicDeviceLookupAds(): Promise<PublicDeviceLookupAdsResponse> {
  const admin = getSupabaseAdminClient()
  const [rows, appearance] = await Promise.all([
    listDeviceLookupAds(admin, true),
    loadPageAppearance(admin),
  ])
  return {
    ads: rows ? mapAds(rows) : [],
    theme: appearance.theme,
    accentColor: appearance.accentColor,
  }
}

export async function getAdminDeviceLookupAds(client: Client): Promise<AdminDeviceLookupAdListResponse> {
  const [rows, appearance] = await Promise.all([
    listDeviceLookupAds(client),
    loadPageAppearance(client),
  ])
  return {
    items: rows ? mapAds(rows) : [],
    ready: rows !== null,
    theme: appearance.theme,
    accentColor: appearance.accentColor,
  }
}

export async function saveDeviceLookupPageAppearance(
  event: H3Event,
  client: Client,
  input: DeviceLookupPageAppearanceInput,
) {
  const previous = await loadPageAppearance(client)
  const next = normalizeDeviceLookupPageAppearance(input)
  await upsertSetting(client, DEVICE_LOOKUP_PAGE_SETTING_KEY, next as unknown as Json)
  await recordAudit(event, client, {
    action: 'device_lookup_page.appearance',
    entity: 'settings',
    entityId: DEVICE_LOOKUP_PAGE_SETTING_KEY,
    previous,
    next,
  })
  return next
}

export async function saveDeviceLookupAd(
  event: H3Event,
  client: Client,
  input: DeviceLookupAdInput,
  uuid?: string,
) {
  const previous = uuid ? await findDeviceLookupAdByUuid(client, uuid) : null
  if (uuid && !previous) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const title = input.title || ''
  const hasContent = Boolean(previous?.image_storage_path) || Boolean(title.trim())
  if (input.isActive && !hasContent) {
    throw new AppError('Add a title or upload a promo image before showing this promotion.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const payload = {
    title,
    subtitle: input.subtitle || null,
    linkUrl: input.linkUrl || null,
    sortOrder: input.sortOrder,
    isActive: input.isActive && hasContent,
  }

  const row = uuid
    ? await updateDeviceLookupAd(client, uuid, payload)
    : await createDeviceLookupAd(client, payload)

  const next = toPublicDeviceLookupAd(row, supabasePublicUrl())
  await recordAudit(event, client, {
    action: uuid ? 'device_lookup_ad.update' : 'device_lookup_ad.create',
    entity: 'device_lookup_ads',
    entityId: next.uuid,
    previous: previous ? toPublicDeviceLookupAd(previous, supabasePublicUrl()) as unknown as Json : undefined,
    next: next as unknown as Json,
  })
  return next
}

export async function uploadDeviceLookupAdImage(
  event: H3Event,
  client: Client,
  uuid: string,
  file: UploadPart,
) {
  const current = await findDeviceLookupAdByUuid(client, uuid)
  if (!current) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const image = await compressImageForStorage(file, {
    label: 'promo image',
    maxEdge: 1600,
  })
  const storagePath = `${uuid}/${crypto.randomUUID()}.${image.extension}`
  const { error } = await client.storage.from(AD_BUCKET).upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })
  if (error) {
    throw new AppError('We could not upload that promo image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  let row
  try {
    row = await updateDeviceLookupAdImagePath(client, uuid, storagePath)
  }
  catch (caught) {
    await client.storage.from(AD_BUCKET).remove([storagePath])
    throw caught
  }

  const previousPath = current.image_storage_path || null
  if (previousPath) {
    await client.storage.from(AD_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'device_lookup_ad.image.upload',
    entity: 'device_lookup_ads',
    entityId: uuid,
    previous: { storagePath: previousPath },
    next: { storagePath },
  })

  return toPublicDeviceLookupAd(row, supabasePublicUrl())
}

export async function removeDeviceLookupAdImage(event: H3Event, client: Client, uuid: string) {
  const current = await findDeviceLookupAdByUuid(client, uuid)
  if (!current) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!current.image_storage_path) {
    throw new AppError('This promotion has no promo image.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  if (!current.title?.trim() && current.is_active) {
    throw new AppError('Hide the promotion or add a title before removing the only promo image.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const previousPath = current.image_storage_path || null
  const row = await updateDeviceLookupAdImagePath(client, uuid, null)
  if (previousPath) {
    await client.storage.from(AD_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'device_lookup_ad.image.delete',
    entity: 'device_lookup_ads',
    entityId: uuid,
    previous: { storagePath: previousPath },
  })

  return toPublicDeviceLookupAd(row, supabasePublicUrl())
}

export async function removeDeviceLookupAd(event: H3Event, client: Client, uuid: string) {
  const previous = await findDeviceLookupAdByUuid(client, uuid)
  if (!previous) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  await deleteDeviceLookupAd(client, uuid)
  if (previous.image_storage_path) {
    await client.storage.from(AD_BUCKET).remove([previous.image_storage_path]).catch(() => null)
  }

  await recordAudit(event, client, {
    action: 'device_lookup_ad.delete',
    entity: 'device_lookup_ads',
    entityId: uuid,
    previous: toPublicDeviceLookupAd(previous, supabasePublicUrl()) as unknown as Json,
  })

  return { uuid }
}

export type { PublicDeviceLookupAd }
