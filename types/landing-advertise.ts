export interface PublicLandingAdvertiseImage {
  uuid: string
  url: string
  sortOrder: number
}

export interface PublicLandingAdvertise {
  uuid: string
  title: string
  body: string
  imageUrl: string | null
  images: PublicLandingAdvertiseImage[]
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
}

export interface PublicLandingAdvertiseResponse {
  items: PublicLandingAdvertise[]
}

export interface AdminLandingAdvertiseListResponse {
  items: PublicLandingAdvertise[]
  ready: boolean
  manyReady: boolean
  linkReady: boolean
  imagesReady: boolean
}
