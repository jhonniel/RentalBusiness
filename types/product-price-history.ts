export type ProductPriceHistoryField =
  | 'daily_price'
  | 'weekly_price'
  | 'monthly_price'
  | 'hourly_price'
  | 'sale_daily_price'
  | 'sale_ends_at'
  | 'sale_hourly_price'
  | 'sale_hourly_ends_at'

export type ProductPriceHistorySource = 'create' | 'update' | 'baseline'

export type ProductPriceHistoryDirection = 'up' | 'down' | 'set' | 'clear' | 'same'

export interface PublicProductPriceHistoryActor {
  uuid: string
  name: string
}

export interface PublicProductPriceHistoryEntry {
  uuid: string
  field: ProductPriceHistoryField
  fieldLabel: string
  previousAmount: number | null
  nextAmount: number | null
  previousEndsAt: string | null
  nextEndsAt: string | null
  direction: ProductPriceHistoryDirection
  source: ProductPriceHistorySource
  createdAt: string
  actor: PublicProductPriceHistoryActor | null
}

export interface PublicProductPriceHistoryProduct {
  uuid: string
  name: string
  sku: string
  slug: string
}

export interface PublicProductPriceHistoryGroup {
  product: PublicProductPriceHistoryProduct
  entries: PublicProductPriceHistoryEntry[]
  latestAt: string
}

export interface ProductPriceHistoryListResponse {
  items: PublicProductPriceHistoryGroup[]
  page: number
  pageSize: number
  total: number
  ready: boolean
  setupMessage?: string
}
