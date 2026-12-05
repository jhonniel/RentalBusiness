import type {
  CatalogProduct,
  PublicCategory,
  PublicEquipmentAsset,
  PublicProduct,
  PublicProductImage,
} from '~/types/catalog'
import type { EquipmentStatus, ProductStatus } from './constants'
import { isPriceFieldHidden, parseHiddenPriceFields } from './price-visibility'
import { STORAGE_BUCKETS, publicStorageUrl } from './storage'

interface CategoryRow {
  uuid: string
  slug: string
  name: string
  description: string | null
  sort_order: number
  is_active: boolean
}

interface ProductRow {
  id?: number
  uuid: string
  slug: string
  sku: string
  name: string
  description: string
  short_description: string
  daily_price: number
  weekly_price: number | null
  monthly_price: number | null
  hourly_enabled?: boolean | null
  hourly_price?: number | null
  hourly_late_fee?: number | null
  hourly_discount?: 'none' | 'per_hour' | 'hours' | null
  hourly_less?: number | null
  hourly_less_hours?: number | null
  hourly_less_min_hours?: number | null
  long_stay_less?: number | null
  long_stay_min_days?: number | null
  deposit_amount: number
  late_fee: number
  commission_per_day?: number | null
  replacement_value: number | null
  hidden_price_fields?: string[] | null
  quantity: number
  reserved_quantity: number
  rented_quantity: number
  damaged_quantity: number
  maintenance_quantity: number
  lost_quantity: number
  available_quantity: number
  status: ProductStatus
  condition: string
  specifications: unknown
  included_accessories: unknown
  rental_rules: string | null
  model_path: string | null
  is_featured: boolean
  product_categories: CategoryRow | CategoryRow[] | null
}

interface ImageRow {
  uuid: string
  storage_path: string
  alt: string
  sort_order: number
  product_id?: number
}

interface AssetRow {
  uuid: string
  asset_code: string
  serial_number: string | null
  condition: string
  status: EquipmentStatus
  purchase_cost: number | null
  purchase_date: string | null
  replacement_value: number | null
  notes: string | null
  products: {
    uuid: string
    name: string
    sku: string
  } | {
    uuid: string
    name: string
    sku: string
  }[] | null
}

export function toPublicCategory(row: CategoryRow): PublicCategory {
  return {
    uuid: row.uuid,
    slug: row.slug,
    name: row.name,
    description: row.description,
    sortOrder: row.sort_order,
    isActive: row.is_active,
  }
}

export function publicImageUrl(supabaseUrl: string, storagePath: string): string {
  return publicStorageUrl(supabaseUrl, STORAGE_BUCKETS.productImages, storagePath)
}

export function toPublicImage(row: ImageRow, supabaseUrl: string): PublicProductImage {
  return {
    uuid: row.uuid,
    url: publicImageUrl(supabaseUrl, row.storage_path),
    alt: row.alt,
    sortOrder: row.sort_order,
    storagePath: row.storage_path,
  }
}

function asCategory(value: ProductRow['product_categories']): CategoryRow {
  const row = Array.isArray(value) ? value[0] : value
  if (!row) {
    throw new Error('Product is missing a category.')
  }
  return row
}

function asStringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {}
  }

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  )
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
}

export function toPublicProduct(row: ProductRow, images: ImageRow[], supabaseUrl: string): PublicProduct {
  return {
    uuid: row.uuid,
    slug: row.slug,
    sku: row.sku,
    name: row.name,
    description: row.description,
    shortDescription: row.short_description,
    category: toPublicCategory(asCategory(row.product_categories)),
    dailyPrice: Number(row.daily_price),
    weeklyPrice: row.weekly_price === null ? null : Number(row.weekly_price),
    monthlyPrice: row.monthly_price === null ? null : Number(row.monthly_price),
    hourlyEnabled: Boolean(row.hourly_enabled),
    hourlyPrice: row.hourly_price === null || row.hourly_price === undefined ? null : Number(row.hourly_price),
    hourlyLateFee: Number(row.hourly_late_fee ?? 0),
    hourlyDiscount: row.hourly_discount === 'per_hour' || row.hourly_discount === 'hours' ? row.hourly_discount : 'none',
    hourlyLess: Number(row.hourly_less ?? 0),
    hourlyLessHours: Math.min(24, Math.max(0, Math.trunc(Number(row.hourly_less_hours ?? 0)))),
    hourlyLessMinHours: Math.min(24, Math.max(1, Math.trunc(Number(row.hourly_less_min_hours ?? 1)) || 1)),
    longStayLess: Number(row.long_stay_less ?? 0),
    longStayMinDays: Math.max(1, Number(row.long_stay_min_days ?? 3) || 3),
    depositAmount: Number(row.deposit_amount),
    lateFee: Number(row.late_fee),
    commissionPerDay: Number(row.commission_per_day ?? 0),
    replacementValue: row.replacement_value === null ? null : Number(row.replacement_value),
    hiddenPriceFields: parseHiddenPriceFields(row.hidden_price_fields),
    quantity: row.quantity,
    reservedQuantity: row.reserved_quantity,
    rentedQuantity: row.rented_quantity,
    damagedQuantity: row.damaged_quantity,
    maintenanceQuantity: row.maintenance_quantity,
    lostQuantity: row.lost_quantity,
    availableQuantity: row.available_quantity,
    status: row.status,
    condition: row.condition,
    specifications: asStringRecord(row.specifications),
    includedAccessories: asStringList(row.included_accessories),
    rentalRules: row.rental_rules,
    modelPath: row.model_path,
    isFeatured: row.is_featured,
    images: images.map(image => toPublicImage(image, supabaseUrl)),
  }
}

export function toCatalogProduct(row: ProductRow, images: ImageRow[], supabaseUrl: string): CatalogProduct {
  const product = toPublicProduct(row, images, supabaseUrl)
  const hidden = product.hiddenPriceFields
  return {
    uuid: product.uuid,
    slug: product.slug,
    sku: product.sku,
    name: product.name,
    description: product.description,
    shortDescription: product.shortDescription,
    category: product.category,
    dailyPrice: isPriceFieldHidden(hidden, 'daily') ? null : product.dailyPrice,
    weeklyPrice: isPriceFieldHidden(hidden, 'weekly') ? null : product.weeklyPrice,
    monthlyPrice: isPriceFieldHidden(hidden, 'monthly') ? null : product.monthlyPrice,
    hourlyEnabled: product.hourlyEnabled,
    hourlyPrice: product.hourlyEnabled ? product.hourlyPrice : null,
    hourlyLateFee: product.hourlyEnabled && !isPriceFieldHidden(hidden, 'lateFee') ? product.hourlyLateFee : null,
    hourlyDiscount: product.hourlyEnabled ? product.hourlyDiscount : 'none',
    hourlyLess: product.hourlyLess,
    hourlyLessHours: product.hourlyLessHours,
    hourlyLessMinHours: product.hourlyLessMinHours,
    longStayLess: product.longStayLess,
    longStayMinDays: product.longStayMinDays,
    depositAmount: isPriceFieldHidden(hidden, 'deposit') ? null : product.depositAmount,
    lateFee: isPriceFieldHidden(hidden, 'lateFee') ? null : product.lateFee,
    replacementValue: isPriceFieldHidden(hidden, 'replacementValue') ? null : product.replacementValue,
    availableQuantity: product.availableQuantity,
    condition: product.condition,
    specifications: product.specifications,
    includedAccessories: product.includedAccessories,
    rentalRules: product.rentalRules,
    isFeatured: product.isFeatured,
    comingSoon: product.status === 'coming_soon',
    images: product.images,
  }
}

export function toPublicAsset(row: AssetRow): PublicEquipmentAsset {
  const product = Array.isArray(row.products) ? row.products[0] : row.products
  if (!product) {
    throw new Error('Asset is missing a product.')
  }

  return {
    uuid: row.uuid,
    assetCode: row.asset_code,
    serialNumber: row.serial_number,
    condition: row.condition,
    status: row.status,
    purchaseCost: row.purchase_cost === null ? null : Number(row.purchase_cost),
    purchaseDate: row.purchase_date,
    replacementValue: row.replacement_value === null ? null : Number(row.replacement_value),
    notes: row.notes,
    product: {
      uuid: product.uuid,
      name: product.name,
      sku: product.sku,
    },
    rental: null,
  }
}

const RENTAL_LABEL_STATUSES = new Set(['available', 'reserved', 'rented'])

export type AssetAssignmentHold = {
  assetUuid: string
  productUuid: string
  returnAt: string
}

/**
 * Prefer active registered-device assignments when painting "rented".
 * Remaining product-qty holds still fall onto the next eligible assets.
 */
export function labelRentedAssets<T extends { uuid?: string, status: string, product: { uuid: string }, rental?: { returnAt: string } | null }>(
  assets: T[],
  holds: { productUuid: string, quantity: number, returnAt: string }[],
  assignedHolds: AssetAssignmentHold[] = [],
): T[] {
  const returns = new Map<string, string[]>()
  for (const hold of holds) {
    const dates = returns.get(hold.productUuid) ?? []
    for (let index = 0; index < hold.quantity; index += 1) {
      dates.push(hold.returnAt)
    }
    returns.set(hold.productUuid, dates)
  }

  for (const dates of returns.values()) {
    dates.sort()
  }

  const assignedByAsset = new Map(assignedHolds.map(hold => [hold.assetUuid, hold]))

  const consumeHold = (productUuid: string, preferredReturnAt?: string) => {
    const dates = returns.get(productUuid)
    if (!dates?.length) {
      return
    }
    if (preferredReturnAt) {
      const index = dates.indexOf(preferredReturnAt)
      if (index >= 0) {
        dates.splice(index, 1)
        return
      }
    }
    dates.shift()
  }

  // Pass 1: honor registered-device assignments and consume matching product holds.
  const labeled = assets.map((asset) => {
    if (!RENTAL_LABEL_STATUSES.has(asset.status)) {
      return { ...asset, rental: null as { returnAt: string } | null, assigned: false }
    }

    const assigned = asset.uuid ? assignedByAsset.get(asset.uuid) : undefined
    if (assigned) {
      consumeHold(assigned.productUuid, assigned.returnAt)
      return { ...asset, rental: { returnAt: assigned.returnAt }, assigned: true }
    }

    return { ...asset, rental: null as { returnAt: string } | null, assigned: false }
  })

  // Pass 2: leftover product-qty holds fall onto the next unassigned eligible units.
  return labeled.map(({ assigned, ...asset }) => {
    if (assigned || asset.rental || !RENTAL_LABEL_STATUSES.has(asset.status)) {
      return asset
    }

    const dates = returns.get(asset.product.uuid)
    if (!dates?.length) {
      return asset
    }

    const returnAt = dates.shift()
    return returnAt ? { ...asset, rental: { returnAt } } : asset
  })
}

export function canDeleteProduct(input: { rentalItems: number, assignments: number }) {
  return input.rentalItems === 0 && input.assignments === 0
}
