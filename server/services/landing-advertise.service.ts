import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type {
  AdminLandingAdvertiseListResponse,
  PublicLandingAdvertise,
  PublicLandingAdvertiseResponse,
} from '../../types/landing-advertise'
import type { LandingAdvertiseInput } from '../../utils/landing-advertise-validation'
import type { LandingAdvertiseImageRow, LandingAdvertiseRow } from '../../utils/landing-advertise'
import {
  LANDING_ADVERTISE_IMAGE_LIMIT,
  LANDING_ADVERTISE_IMAGES_MESSAGE,
  LANDING_ADVERTISE_LIMIT,
  LANDING_ADVERTISE_MANY_MESSAGE,
  landingAdvertiseHasContent,
  sortLandingAdvertise,
  toPublicLandingAdvertise,
} from '../../utils/landing-advertise'
import { STORAGE_BUCKETS } from '../../utils/storage'
import { compressImageForStorage, type UploadPart } from '../utils/image-compress'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import {
  createLandingAdvertise,
  deleteLandingAdvertise,
  deleteLandingAdvertiseImage,
  deleteLandingAdvertiseImagesByPaths,
  deleteLandingAdvertiseImagesForAd,
  findLandingAdvertiseByUuid,
  findLandingAdvertiseIdByUuid,
  findLandingAdvertiseImageByUuid,
  insertLandingAdvertiseImage,
  isMissingLandingAdvertiseLink,
  isMissingLandingAdvertiseMany,
  listLandingAdvertise,
  listLandingAdvertiseImages,
  updateLandingAdvertise,
  updateLandingAdvertiseImagePath,
} from '../repositories/landing-advertise.repository'

type Client = SupabaseClient<Database>

const AD_BUCKET = STORAGE_BUCKETS.landingAdImages

function supabasePublicUrl() {
  const config = useRuntimeConfig()
  return String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
}

function imagesByAd(rows: LandingAdvertiseImageRow[] | null) {
  const grouped = new Map<string, LandingAdvertiseImageRow[]>()
  for (const row of rows ?? []) {
    const current = grouped.get(row.ad_uuid) ?? []
    current.push(row)
    grouped.set(row.ad_uuid, current)
  }
  return grouped
}

function mapAds(
  rows: NonNullable<Awaited<ReturnType<typeof listLandingAdvertise>>>,
  imageRows: LandingAdvertiseImageRow[] | null,
) {
  const grouped = imagesByAd(imageRows)
  return sortLandingAdvertise(rows.map(row => toPublicLandingAdvertise(
    row,
    supabasePublicUrl(),
    grouped.get(row.uuid) ?? [],
  )))
}

async function loadMappedAds(client: Client, activeOnly = false) {
  const rows = await listLandingAdvertise(client, activeOnly)
  if (!rows) {
    return null
  }
  const imageRows = await listLandingAdvertiseImages(client)
  return {
    rows,
    imageRows,
    items: mapAds(rows, imageRows),
  }
}

async function publicAd(client: Client, row: LandingAdvertiseRow) {
  const imageRows = await listLandingAdvertiseImages(client)
  return toPublicLandingAdvertise(
    row,
    supabasePublicUrl(),
    (imageRows ?? []).filter(image => image.ad_uuid === row.uuid),
  )
}

async function coverPath(client: Client, row: LandingAdvertiseRow) {
  const imageRows = await listLandingAdvertiseImages(client)
  const images = (imageRows ?? [])
    .filter(image => image.ad_uuid === row.uuid)
    .sort((left, right) => left.sort_order - right.sort_order)
  return images[0]?.storage_path || row.image_storage_path || null
}

async function storagePathsForAd(client: Client, row: LandingAdvertiseRow) {
  const imageRows = await listLandingAdvertiseImages(client)
  const paths = (imageRows ?? [])
    .filter(image => image.ad_uuid === row.uuid)
    .map(image => image.storage_path)
  if (row.image_storage_path && !paths.includes(row.image_storage_path)) {
    paths.push(row.image_storage_path)
  }
  return [...new Set(paths)]
}

async function syncCoverImage(client: Client, uuid: string) {
  const current = await findLandingAdvertiseByUuid(client, uuid)
  if (!current) {
    return null
  }
  const nextPath = await coverPath(client, { ...current, image_storage_path: null })
  if ((current.image_storage_path || null) === (nextPath || null)) {
    return current
  }
  return updateLandingAdvertiseImagePath(client, uuid, nextPath)
}

async function manyReady(client: Client) {
  const { error } = await (client as unknown as SupabaseClient)
    .from('landing_popup_ads')
    .select('sort_order')
    .limit(1)
  return !isMissingLandingAdvertiseMany(error)
}

async function linkReady(client: Client) {
  const { error } = await (client as unknown as SupabaseClient)
    .from('landing_popup_ads')
    .select('link_url')
    .limit(1)
  return !isMissingLandingAdvertiseLink(error)
}

export async function getPublicLandingAdvertise(): Promise<PublicLandingAdvertiseResponse> {
  try {
    const loaded = await loadMappedAds(getSupabaseAdminClient(), true)
    const items = loaded
      ? loaded.items.filter(item => item.isActive)
      : []
    return { items }
  }
  catch {
    return { items: [] }
  }
}

export async function getAdminLandingAdvertise(client: Client): Promise<AdminLandingAdvertiseListResponse> {
  const loaded = await loadMappedAds(client)
  if (!loaded) {
    return { items: [], ready: false, manyReady: false, linkReady: false, imagesReady: false }
  }
  return {
    items: loaded.items,
    ready: true,
    manyReady: await manyReady(client),
    linkReady: await linkReady(client),
    imagesReady: loaded.imageRows !== null,
  }
}

export async function saveLandingAdvertise(
  event: H3Event,
  client: Client,
  input: LandingAdvertiseInput,
  uuid?: string,
) {
  const previous = uuid ? await findLandingAdvertiseByUuid(client, uuid) : null
  if (uuid && !previous) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!uuid) {
    const rows = await listLandingAdvertise(client)
    if (!rows) {
      throw new AppError(
        'Paste supabase/migrations/20261227160000_landing_popup_ads.sql in Supabase to turn on landing Advertise.',
        409,
        ERROR_CODES.CONFLICT,
      )
    }
    if (rows.length >= LANDING_ADVERTISE_LIMIT) {
      throw new AppError(`Advertise can keep up to ${LANDING_ADVERTISE_LIMIT} ads.`, 422, ERROR_CODES.VALIDATION_ERROR)
    }
    if (rows.length >= 1 && !(await manyReady(client))) {
      throw new AppError(LANDING_ADVERTISE_MANY_MESSAGE, 409, ERROR_CODES.CONFLICT)
    }
  }

  const previousImages = previous
    ? ((await listLandingAdvertiseImages(client)) ?? []).filter(image => image.ad_uuid === previous.uuid)
    : []
  const hasContent = landingAdvertiseHasContent({
    title: input.title,
    body: input.body,
    imageStoragePath: previous?.image_storage_path,
    images: previousImages.map(image => ({ url: image.storage_path })),
  })

  if (input.isActive && !hasContent) {
    throw new AppError(
      'Add a title, text, or image before showing this advertise.',
      422,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }

  const payload = {
    title: input.title,
    body: input.body,
    linkUrl: input.linkUrl,
    sortOrder: input.sortOrder,
    isActive: input.isActive && hasContent,
  }

  const row = uuid
    ? await updateLandingAdvertise(client, uuid, payload)
    : await createLandingAdvertise(client, payload)
  const next = await publicAd(client, row)

  await recordAudit(event, client, {
    action: uuid ? 'landing_advertise.update' : 'landing_advertise.create',
    entity: 'landing_popup_ads',
    entityId: next.uuid,
    previous: previous ? await publicAd(client, previous) as unknown as Json : undefined,
    next: next as unknown as Json,
  })

  return next
}

async function uploadStoredAdvertiseImage(client: Client, uuid: string, file: UploadPart) {
  const image = await compressImageForStorage(file, {
    label: 'advertise image',
    maxEdge: 1600,
  })
  const storagePath = `${uuid}/${crypto.randomUUID()}.${image.extension}`
  const { error } = await client.storage.from(AD_BUCKET).upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })
  if (error) {
    throw new AppError('We could not upload that advertise image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
  return storagePath
}

async function replaceLegacyAdvertiseImage(
  event: H3Event,
  client: Client,
  current: LandingAdvertiseRow,
  file: UploadPart,
) {
  const storagePath = await uploadStoredAdvertiseImage(client, current.uuid, file)
  let row
  try {
    row = await updateLandingAdvertiseImagePath(client, current.uuid, storagePath)
  }
  catch (caught) {
    await client.storage.from(AD_BUCKET).remove([storagePath])
    throw caught
  }

  const previousPath = current.image_storage_path || null
  if (previousPath && previousPath !== storagePath) {
    await client.storage.from(AD_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'landing_advertise.image.upload',
    entity: 'landing_popup_ads',
    entityId: current.uuid,
    previous: { storagePath: previousPath },
    next: { storagePath },
  })

  return publicAd(client, row)
}

export async function uploadLandingAdvertiseImages(
  event: H3Event,
  client: Client,
  uuid: string,
  files: UploadPart[],
) {
  const current = await findLandingAdvertiseByUuid(client, uuid)
  if (!current) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!files.length) {
    throw new AppError('Choose one or more advertise images.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const imageRows = await listLandingAdvertiseImages(client)
  if (imageRows === null) {
    if (files.length > 1) {
      throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT)
    }
    return replaceLegacyAdvertiseImage(event, client, current, files[0]!)
  }

  const existing = imageRows.filter(image => image.ad_uuid === uuid)
  if (!existing.length && current.image_storage_path) {
    const adId = await findLandingAdvertiseIdByUuid(client, uuid)
    if (!adId) {
      throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    existing.push(await insertLandingAdvertiseImage(client, {
      adId,
      storagePath: current.image_storage_path,
      sortOrder: 0,
    }))
  }

  if (existing.length + files.length > LANDING_ADVERTISE_IMAGE_LIMIT) {
    throw new AppError(
      `Advertise can keep up to ${LANDING_ADVERTISE_IMAGE_LIMIT} images on one ad.`,
      422,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }

  const adId = await findLandingAdvertiseIdByUuid(client, uuid)
  if (!adId) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  let nextOrder = existing.reduce((max, image) => Math.max(max, image.sort_order), -1) + 1
  const uploaded: string[] = []
  try {
    for (const file of files) {
      const storagePath = await uploadStoredAdvertiseImage(client, uuid, file)
      uploaded.push(storagePath)
      await insertLandingAdvertiseImage(client, {
        adId,
        storagePath,
        sortOrder: nextOrder,
      })
      nextOrder += 1
    }
  }
  catch (caught) {
    if (uploaded.length) {
      await deleteLandingAdvertiseImagesByPaths(client, adId, uploaded).catch(() => null)
      await client.storage.from(AD_BUCKET).remove(uploaded).catch(() => null)
    }
    throw caught
  }

  const row = await syncCoverImage(client, uuid) ?? current
  await recordAudit(event, client, {
    action: 'landing_advertise.image.upload',
    entity: 'landing_popup_ads',
    entityId: uuid,
    previous: { count: existing.length },
    next: { count: existing.length + files.length },
  })

  return publicAd(client, row)
}

export async function uploadLandingAdvertiseImage(
  event: H3Event,
  client: Client,
  uuid: string,
  file: UploadPart,
) {
  return uploadLandingAdvertiseImages(event, client, uuid, [file])
}

async function hideIfEmpty(client: Client, row: LandingAdvertiseRow) {
  const next = await publicAd(client, row)
  if (row.is_active && !landingAdvertiseHasContent({
    title: row.title,
    body: row.body,
    imageUrl: next.imageUrl,
    images: next.images,
  })) {
    return updateLandingAdvertise(client, row.uuid, {
      title: row.title,
      body: row.body,
      linkUrl: row.link_url,
      sortOrder: row.sort_order,
      isActive: false,
    })
  }
  return row
}

export async function removeLandingAdvertiseImage(event: H3Event, client: Client, uuid: string) {
  const current = await findLandingAdvertiseByUuid(client, uuid)
  if (!current) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const previousPaths = await storagePathsForAd(client, current)
  const adId = await findLandingAdvertiseIdByUuid(client, uuid)
  if (adId) {
    await deleteLandingAdvertiseImagesForAd(client, adId)
  }

  let row = await updateLandingAdvertiseImagePath(client, uuid, null)
  row = await hideIfEmpty(client, row)

  if (previousPaths.length) {
    await client.storage.from(AD_BUCKET).remove(previousPaths)
  }

  await recordAudit(event, client, {
    action: 'landing_advertise.image.remove',
    entity: 'landing_popup_ads',
    entityId: uuid,
    previous: { storagePaths: previousPaths },
    next: { storagePaths: [] },
  })

  return publicAd(client, row)
}

export async function removeLandingAdvertiseImageByUuid(
  event: H3Event,
  client: Client,
  uuid: string,
  imageUuid: string,
) {
  const current = await findLandingAdvertiseByUuid(client, uuid)
  if (!current) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const imageRows = await listLandingAdvertiseImages(client)
  if (imageRows === null) {
    if (imageUuid === `${uuid}-cover` || imageUuid === uuid) {
      return removeLandingAdvertiseImage(event, client, uuid)
    }
    throw new AppError(LANDING_ADVERTISE_IMAGES_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const image = await findLandingAdvertiseImageByUuid(client, imageUuid)
  if (!image && imageUuid === `${uuid}-cover`) {
    return removeLandingAdvertiseImage(event, client, uuid)
  }
  if (!image || image.ad_uuid !== uuid) {
    throw new AppError('Advertise image not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  await deleteLandingAdvertiseImage(client, imageUuid)
  let row = await syncCoverImage(client, uuid) ?? current
  row = await hideIfEmpty(client, row)
  await client.storage.from(AD_BUCKET).remove([image.storage_path]).catch(() => null)

  await recordAudit(event, client, {
    action: 'landing_advertise.image.remove',
    entity: 'landing_popup_ad_images',
    entityId: imageUuid,
    previous: { storagePath: image.storage_path },
    next: { storagePath: null },
  })

  return publicAd(client, row)
}

export async function removeLandingAdvertise(event: H3Event, client: Client, uuid: string) {
  const previous = await findLandingAdvertiseByUuid(client, uuid)
  if (!previous) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const previousPaths = await storagePathsForAd(client, previous)
  const previousPublic = await publicAd(client, previous)
  await deleteLandingAdvertise(client, uuid)
  if (previousPaths.length) {
    await client.storage.from(AD_BUCKET).remove(previousPaths).catch(() => null)
  }

  await recordAudit(event, client, {
    action: 'landing_advertise.delete',
    entity: 'landing_popup_ads',
    entityId: uuid,
    previous: previousPublic as unknown as Json,
  })

  return { uuid }
}

export type { PublicLandingAdvertise }
