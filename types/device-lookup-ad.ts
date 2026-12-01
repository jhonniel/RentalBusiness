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

export interface AdminDeviceLookupAdListResponse {
  items: PublicDeviceLookupAd[]
  ready: boolean
}

export interface PublicDeviceLookupAdsResponse {
  ads: PublicDeviceLookupAd[]
}
