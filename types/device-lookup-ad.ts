import type { PromoQrTheme } from './promo-qr'

export interface PublicDeviceLookupAd {
  uuid: string
  title: string
  subtitle: string | null
  imageUrl: string | null
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
  updatedAt: string | null
}

/** Page look for `/devices/lookup` (same style list as promotion QR codes). */
export interface DeviceLookupPageStyle {
  theme: PromoQrTheme
  accentColor: string
}

export interface AdminDeviceLookupAdListResponse {
  items: PublicDeviceLookupAd[]
  ready: boolean
  theme: PromoQrTheme
  accentColor: string
}

export interface PublicDeviceLookupAdsResponse {
  ads: PublicDeviceLookupAd[]
  theme: PromoQrTheme
  accentColor: string
}
