import type { PublicLandingAdvertise, PublicLandingAdvertiseImage } from '~/types/landing-advertise'
import { STORAGE_BUCKETS, publicStorageUrl } from './storage'

export const LANDING_ADVERTISE_SESSION_KEY = 'jry-landing-advertise-seen'
export const LANDING_ADVERTISE_LIMIT = 20
export const LANDING_ADVERTISE_IMAGE_LIMIT = 8
export const LANDING_ADVERTISE_SETUP_MESSAGE
  = 'Paste supabase/migrations/20261227160000_landing_popup_ads.sql in Supabase to turn on landing Advertise.'
export const LANDING_ADVERTISE_MANY_MESSAGE
  = 'Paste supabase/migrations/20261227170000_landing_popup_ads_many.sql in Supabase so Advertise can keep more than one ad.'
export const LANDING_ADVERTISE_LINK_MESSAGE
  = 'Paste supabase/migrations/20261227180000_landing_popup_ads_link.sql in Supabase so Advertise can keep a Read more link.'
export const LANDING_ADVERTISE_IMAGES_MESSAGE
  = 'Paste supabase/migrations/20261227190000_landing_popup_ads_images.sql in Supabase so Advertise can keep more than one image on an ad.'

export interface LandingAdvertiseRow {
  uuid: string
  title: string
  body: string
  image_storage_path: string | null
  link_url: string | null
  sort_order: number
  is_active: boolean
}

export interface LandingAdvertiseImageRow {
  uuid: string
  ad_uuid: string
  storage_path: string
  sort_order: number
}

export function publicLandingAdvertiseImageUrl(supabaseUrl: string, storagePath: string | null | undefined) {
  if (!storagePath) {
    return null
  }
  return publicStorageUrl(supabaseUrl, STORAGE_BUCKETS.landingAdImages, storagePath)
}

export function landingAdvertiseHasContent(input: {
  title?: string | null
  body?: string | null
  imageStoragePath?: string | null
  imageUrl?: string | null
  images?: Array<{ url?: string | null } | null> | null
}) {
  return Boolean(
    input.imageStoragePath
    || input.imageUrl
    || input.images?.some(image => image?.url)
    || input.title?.trim()
    || input.body?.trim(),
  )
}

export function sortLandingAdvertiseImages(images: PublicLandingAdvertiseImage[]) {
  return [...images].sort((left, right) => left.sortOrder - right.sortOrder || left.uuid.localeCompare(right.uuid))
}

export function toPublicLandingAdvertiseImages(
  rows: LandingAdvertiseImageRow[],
  supabaseUrl = '',
): PublicLandingAdvertiseImage[] {
  return sortLandingAdvertiseImages(rows.flatMap((row) => {
    const url = publicLandingAdvertiseImageUrl(supabaseUrl, row.storage_path)
    if (!url) {
      return []
    }
    return [{
      uuid: row.uuid,
      url,
      sortOrder: row.sort_order ?? 0,
    }]
  }))
}

export function toPublicLandingAdvertise(
  row: LandingAdvertiseRow,
  supabaseUrl = '',
  imageRows: LandingAdvertiseImageRow[] = [],
): PublicLandingAdvertise {
  const images = imageRows.length
    ? toPublicLandingAdvertiseImages(imageRows, supabaseUrl)
    : (() => {
        const url = publicLandingAdvertiseImageUrl(supabaseUrl, row.image_storage_path)
        return url
          ? [{ uuid: `${row.uuid}-cover`, url, sortOrder: 0 }]
          : []
      })()
  const imageUrl = images[0]?.url || publicLandingAdvertiseImageUrl(supabaseUrl, row.image_storage_path)

  return {
    uuid: row.uuid,
    title: row.title || '',
    body: row.body || '',
    imageUrl,
    images,
    linkUrl: row.link_url || null,
    sortOrder: row.sort_order ?? 0,
    isActive: row.is_active && landingAdvertiseHasContent({
      title: row.title,
      body: row.body,
      imageStoragePath: row.image_storage_path,
      imageUrl,
      images,
    }),
  }
}

export function sortLandingAdvertise(items: PublicLandingAdvertise[]) {
  return [...items].sort((left, right) => left.sortOrder - right.sortOrder || left.title.localeCompare(right.title))
}

export function hasSeenLandingAdvertise() {
  if (!import.meta.client) {
    return true
  }

  try {
    return sessionStorage.getItem(LANDING_ADVERTISE_SESSION_KEY) === '1'
  }
  catch {
    return false
  }
}

export function markLandingAdvertiseSeen() {
  if (!import.meta.client) {
    return
  }

  try {
    sessionStorage.setItem(LANDING_ADVERTISE_SESSION_KEY, '1')
  }
  catch {
    // Private browsing can block storage. The popup can show again on refresh.
  }
}
