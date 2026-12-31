import type { EquipmentStatus, PriceFieldKey, ProductStatus } from '~/utils/constants'

export interface PublicCategory {
  uuid: string
  slug: string
  name: string
  description: string | null
  sortOrder: number
  isActive: boolean
}

export interface PublicProductImage {
  uuid: string
  url: string
  alt: string
  sortOrder: number
  storagePath: string
}

export interface PublicDailySale {
  uuid: string
  saleDailyPrice: number
  startsAt: string
  endsAt: string
  saleBadge: string | null
}

export interface PublicProduct {
  uuid: string
  slug: string
  sku: string
  name: string
  description: string
  shortDescription: string
  category: PublicCategory
  dailyPrice: number
  saleDailyPrice: number | null
  saleStartsAt: string | null
  saleEndsAt: string | null
  saleActive: boolean
  dailySales: PublicDailySale[]
  /** Storefront badge text while a sale is on (defaults to Sale). */
  saleBadge: string
  effectiveDailyPrice: number
  saleKeepLongStayLess: boolean
  saleKeepHourlyDiscount: boolean
  saleHourlyPrice: number | null
  saleHourlyEndsAt: string | null
  hourlySaleActive: boolean
  effectiveHourlyPrice: number | null
  weeklyPrice: number | null
  effectiveWeeklyPrice: number
  monthlyPrice: number | null
  hourlyEnabled: boolean
  hourlyPrice: number | null
  hourlyLateFee: number
  hourlyDiscount: 'none' | 'per_hour' | 'hours'
  hourlyLess: number
  hourlyLessHours: number
  hourlyLessMinHours: number
  longStayLess: number
  longStayMinDays: number
  depositAmount: number
  lateFee: number
  commissionPerDay: number
  /** Admin floor a commissioner may list this equipment at. Not shown on the public catalog. */
  commissionerDailyPrice?: number
  replacementValue: number | null
  hiddenPriceFields: PriceFieldKey[]
  quantity: number
  reservedQuantity: number
  rentedQuantity: number
  damagedQuantity: number
  maintenanceQuantity: number
  lostQuantity: number
  availableQuantity: number
  /** Serialized units for this kit. Stock uses this instead of `quantity` when present. */
  assetCount?: number
  status: ProductStatus
  condition: string
  specifications: Record<string, string>
  includedAccessories: string[]
  rentalRules: string | null
  modelPath: string | null
  isFeatured: boolean
  images: PublicProductImage[]
  /** Admin product detail: linked add-on uuids for binding. */
  addonUuids?: string[]
  /** Linked add-ons offered with this kit (admin or public). */
  addons?: import('~/types/addon').PublicAddonOffer[]
}

export interface PublicEquipmentAsset {
  uuid: string
  assetCode: string
  serialNumber: string | null
  condition: string
  status: EquipmentStatus
  purchaseCost: number | null
  purchaseDate: string | null
  replacementValue: number | null
  notes: string | null
  product: {
    uuid: string
    name: string
    sku: string
  }
  rental: {
    returnAt: string
  } | null
}

export interface ProductListResponse {
  items: PublicProduct[]
  page: number
  pageSize: number
  total: number
}

export interface InventoryListResponse {
  items: PublicEquipmentAsset[]
  page: number
  pageSize: number
  total: number
}

export interface CatalogProduct {
  uuid: string
  slug: string
  sku: string
  name: string
  description: string
  shortDescription: string
  category: PublicCategory
  dailyPrice: number | null
  originalDailyPrice?: number | null
  onSale?: boolean
  saleEndsAt?: string | null
  /** Badge label when onSale or onHourlySale (defaults to Sale). */
  saleBadge?: string
  weeklyPrice: number | null
  originalWeeklyPrice?: number | null
  monthlyPrice: number | null
  hourlyEnabled: boolean
  hourlyPrice: number | null
  originalHourlyPrice?: number | null
  onHourlySale?: boolean
  saleHourlyEndsAt?: string | null
  hourlyLateFee: number | null
  hourlyDiscount: 'none' | 'per_hour' | 'hours'
  hourlyLess: number
  hourlyLessHours: number
  hourlyLessMinHours: number
  longStayLess: number
  longStayMinDays: number
  depositAmount: number | null
  lateFee: number | null
  replacementValue: number | null
  /** Public catalog never exposes unit counts — only whether anything can be booked. */
  inStock: boolean
  condition: string
  specifications: Record<string, string>
  includedAccessories: string[]
  rentalRules: string | null
  isFeatured: boolean
  comingSoon: boolean
  images: PublicProductImage[]
  addons?: import('~/types/addon').PublicAddonOffer[]
}

export interface CatalogListResponse {
  items: CatalogProduct[]
  page: number
  pageSize: number
  total: number
}
