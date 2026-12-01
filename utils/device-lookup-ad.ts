import type { PublicDeviceLookupAd } from '~/types/device-lookup-ad'
import { STORAGE_BUCKETS, publicStorageUrl } from './storage'

export interface DeviceLookupAdRow {
  uuid: string
  title: string
  subtitle: string | null
  image_storage_path: string | null
  link_url: string | null
  sort_order: number
  is_active: boolean
  updated_at: string | null
}

export function publicDeviceLookupAdImageUrl(supabaseUrl: string, storagePath: string | null | undefined) {
  if (!storagePath) {
    return null
  }
  return publicStorageUrl(supabaseUrl, STORAGE_BUCKETS.deviceLookupAdImages, storagePath)
}

export function toPublicDeviceLookupAd(row: DeviceLookupAdRow, supabaseUrl = ''): PublicDeviceLookupAd {
  return {
    uuid: row.uuid,
    title: row.title || '',
    subtitle: row.subtitle,
    imageUrl: publicDeviceLookupAdImageUrl(supabaseUrl, row.image_storage_path),
    linkUrl: row.link_url,
    sortOrder: row.sort_order,
    isActive: row.is_active,
    updatedAt: row.updated_at,
  }
}

export function sortDeviceLookupAds(ads: PublicDeviceLookupAd[]) {
  return [...ads].sort((left, right) => left.sortOrder - right.sortOrder || left.title.localeCompare(right.title))
}
