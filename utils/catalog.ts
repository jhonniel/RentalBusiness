import type {
  CatalogProduct,
  PublicCategory,
  PublicEquipmentAsset,
  PublicProduct,
  PublicProductImage,
} from '~/types/catalog'
import type { EquipmentStatus, ProductStatus } from './constants'
import { isPriceFieldHidden, parseHiddenPriceFields } from './price-visibility'
import { weeklyPriceFromDaily } from './pricing'
import {
  effectiveProductDailyPrice,
  effectiveProductHourlyPrice,
  normalizeSaleBadge,
  pickActiveDailySale,
  productHourlySaleActive,
  productSaleActive,
} from './product-sale'
import { STORAGE_BUCKETS, publicStorageUrl } from './storage'

interface CategoryRow {
  uuid: string
  slug: string
  name: string
  description: string | null
  sort_order: number
  is_active: boolean
}

export interface ProductRow {
  id?: number
  uuid: string
  slug: string
  sku: string
  name: string
  description: string
  short_description: string
  daily_price: number
  sale_daily_price?: number | string | null
  sale_starts_at?: string | null
  sale_ends_at?: string | null
  daily_sales?: Array<{
    uuid: string
    sale_daily_price: number | string
    starts_at: string
    ends_at: string
    sale_badge?: string | null
  }> | null
  sale_badge?: string | null
  sale_keep_long_stay_less?: boolean | null
  sale_keep_hourly_discount?: boolean | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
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
  commissioner_daily_price?: number | null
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

function saleDailyPriceOf(row: ProductRow) {
  return row.sale_daily_price === null || row.sale_daily_price === undefined
    ? null
    : Number(row.sale_daily_price)
}

/** Sellable units before open bookings (quantity minus damaged / maintenance / lost). */
export function productSellableCapacity(product: {
  quantity: number
  damagedQuantity?: number
  maintenanceQuantity?: number
  lostQuantity?: number
}) {
  return Math.max(
    0,
    Number(product.quantity)
    - Number(product.damagedQuantity ?? 0)
    - Number(product.maintenanceQuantity ?? 0)
    - Number(product.lostQuantity ?? 0),
  )
}

/** Free units after subtracting kits whose rental has already started. */
export function liveAvailableToRent(capacity: number, committedQuantity: number) {
  return Math.max(0, capacity - Math.max(0, committedQuantity))
}

export function withLiveAvailableQuantity<T extends {
  uuid: string
  quantity: number
  availableQuantity: number
  rentedQuantity?: number
  damagedQuantity?: number
  maintenanceQuantity?: number
  lostQuantity?: number
}>(product: T, committedByProductUuid: Map<string, number>): T {
  const committed = committedByProductUuid.get(product.uuid) ?? 0
  const capacity = productSellableCapacity(product)
  return {
    ...product,
    rentedQuantity: committed,
    availableQuantity: liveAvailableToRent(capacity, committed),
  }
}

export type AssetStockRow = {
  uuid: string
  status: string
  productUuid: string
}

export type ProductAssetStock = {
  /** Serialized units registered for this kit. */
  assetCount: number
  /** Units whose stored status is Available, including any that are out right now. */
  availableStatusCount: number
  /** Available units that are not on a started rental. */
  availableQuantity: number
  /** Units currently out with a customer. */
  rentedQuantity: number
}

/** Stock from equipment assets. Only status Available can count as free to rent. */
export function productAssetStockByUuid(
  assets: AssetStockRow[],
  holds: { productUuid: string, quantity: number, returnAt: string }[],
  assignedHolds: AssetAssignmentHold[] = [],
): Map<string, ProductAssetStock> {
  const labeled = labelRentedAssets(
    assets.map(asset => ({
      uuid: asset.uuid,
      status: asset.status,
      product: { uuid: asset.productUuid },
      rental: null as { returnAt: string } | null,
    })),
    holds,
    assignedHolds,
  )

  const stock = new Map<string, ProductAssetStock>()
  for (const asset of labeled) {
    const current = stock.get(asset.product.uuid) ?? {
      assetCount: 0,
      availableStatusCount: 0,
      availableQuantity: 0,
      rentedQuantity: 0,
    }
    current.assetCount += 1
    if (asset.status === 'available') {
      current.availableStatusCount += 1
      if (!asset.rental) {
        current.availableQuantity += 1
      }
    }
    if (asset.rental) {
      current.rentedQuantity += 1
    }
    stock.set(asset.product.uuid, current)
  }
  return stock
}

export function withAssetStock<T extends {
  uuid: string
  availableQuantity: number
  rentedQuantity?: number
  assetCount?: number
}>(product: T, stockByProductUuid: Map<string, ProductAssetStock>): T {
  const stock = stockByProductUuid.get(product.uuid)
  return {
    ...product,
    assetCount: stock?.assetCount ?? 0,
    rentedQuantity: stock?.rentedQuantity ?? 0,
    availableQuantity: stock?.availableQuantity ?? 0,
  }
}

export function toPublicProduct(row: ProductRow, images: ImageRow[], supabaseUrl: string): PublicProduct {
  const dailyPrice = Number(row.daily_price)
  const dailySales = (row.daily_sales ?? []).map(sale => ({
    uuid: sale.uuid,
    saleDailyPrice: Number(sale.sale_daily_price),
    startsAt: sale.starts_at,
    endsAt: sale.ends_at,
    saleBadge: sale.sale_badge === undefined
      ? (row.sale_badge?.trim() || null)
      : (sale.sale_badge?.trim() || null),
  }))
  const activeSale = pickActiveDailySale(dailySales, dailyPrice)
  const saleDailyPrice = activeSale ? activeSale.saleDailyPrice : saleDailyPriceOf(row)
  const saleStartsAt = activeSale ? activeSale.startsAt : (row.sale_starts_at ?? null)
  const saleEndsAt = activeSale ? activeSale.endsAt : (row.sale_ends_at ?? null)
  const saleActive = productSaleActive(dailyPrice, saleDailyPrice, saleEndsAt, Date.now(), saleStartsAt)
  const saleBadge = saleActive && activeSale
    ? normalizeSaleBadge(activeSale.saleBadge)
    : normalizeSaleBadge(row.sale_badge)
  const hourlyPrice = row.hourly_price === null || row.hourly_price === undefined ? null : Number(row.hourly_price)
  const saleHourlyPrice = row.sale_hourly_price === null || row.sale_hourly_price === undefined
    ? null
    : Number(row.sale_hourly_price)
  const saleHourlyEndsAt = row.sale_hourly_ends_at ?? null
  const hourlySaleActive = Boolean(row.hourly_enabled) && productHourlySaleActive(hourlyPrice, saleHourlyPrice, saleHourlyEndsAt)
  return {
    uuid: row.uuid,
    slug: row.slug,
    sku: row.sku,
    name: row.name,
    description: row.description,
    shortDescription: row.short_description,
    category: toPublicCategory(asCategory(row.product_categories)),
    dailyPrice,
    saleDailyPrice,
    saleStartsAt,
    saleEndsAt,
    saleActive,
    dailySales,
    saleBadge,
    effectiveDailyPrice: effectiveProductDailyPrice(dailyPrice, saleDailyPrice, saleEndsAt, Date.now(), saleStartsAt),
    saleKeepLongStayLess: row.sale_keep_long_stay_less !== false,
    saleKeepHourlyDiscount: row.sale_keep_hourly_discount !== false,
    saleHourlyPrice,
    saleHourlyEndsAt,
    hourlySaleActive,
    effectiveHourlyPrice: effectiveProductHourlyPrice(hourlyPrice, saleHourlyPrice, saleHourlyEndsAt),
    weeklyPrice: weeklyPriceFromDaily(
      dailyPrice,
      Number(row.long_stay_less ?? 0),
      Math.max(1, Number(row.long_stay_min_days ?? 3) || 3),
    ),
    effectiveWeeklyPrice: weeklyPriceFromDaily(
      effectiveProductDailyPrice(dailyPrice, saleDailyPrice, saleEndsAt, Date.now(), saleStartsAt),
      saleActive && row.sale_keep_long_stay_less === false ? 0 : Number(row.long_stay_less ?? 0),
      Math.max(1, Number(row.long_stay_min_days ?? 3) || 3),
    ),
    monthlyPrice: row.monthly_price === null ? null : Number(row.monthly_price),
    hourlyEnabled: Boolean(row.hourly_enabled),
    hourlyPrice,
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
    commissionerDailyPrice: Number(row.commissioner_daily_price ?? 0),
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
  const dailyHidden = isPriceFieldHidden(hidden, 'daily')
  const onSale = product.saleActive && !dailyHidden
  return {
    uuid: product.uuid,
    slug: product.slug,
    sku: product.sku,
    name: product.name,
    description: product.description,
    shortDescription: product.shortDescription,
    category: product.category,
    dailyPrice: dailyHidden ? null : product.effectiveDailyPrice,
    originalDailyPrice: onSale ? product.dailyPrice : null,
    onSale,
    saleEndsAt: onSale ? product.saleEndsAt : null,
    saleBadge: product.saleBadge,
    weeklyPrice: isPriceFieldHidden(hidden, 'weekly') ? null : product.effectiveWeeklyPrice,
    originalWeeklyPrice: isPriceFieldHidden(hidden, 'weekly') || !product.saleActive ? null : product.weeklyPrice,
    monthlyPrice: isPriceFieldHidden(hidden, 'monthly') ? null : product.monthlyPrice,
    hourlyEnabled: product.hourlyEnabled,
    hourlyPrice: product.hourlyEnabled ? product.effectiveHourlyPrice : null,
    originalHourlyPrice: product.hourlyEnabled && product.hourlySaleActive ? product.hourlyPrice : null,
    onHourlySale: product.hourlyEnabled && product.hourlySaleActive,
    saleHourlyEndsAt: product.hourlyEnabled && product.hourlySaleActive ? product.saleHourlyEndsAt : null,
    hourlyLateFee: product.hourlyEnabled && !isPriceFieldHidden(hidden, 'lateFee') ? product.hourlyLateFee : null,
    hourlyDiscount: product.hourlyEnabled
      ? (product.hourlySaleActive && !product.saleKeepHourlyDiscount ? 'none' : product.hourlyDiscount)
      : 'none',
    hourlyLess: product.hourlyLess,
    hourlyLessHours: product.hourlyLessHours,
    hourlyLessMinHours: product.hourlyLessMinHours,
    longStayLess: product.saleActive && !product.saleKeepLongStayLess ? 0 : product.longStayLess,
    longStayMinDays: product.longStayMinDays,
    depositAmount: isPriceFieldHidden(hidden, 'deposit') ? null : product.depositAmount,
    lateFee: isPriceFieldHidden(hidden, 'lateFee') ? null : product.lateFee,
    replacementValue: isPriceFieldHidden(hidden, 'replacementValue') ? null : product.replacementValue,
    inStock: product.status !== 'coming_soon' && product.availableQuantity > 0,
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
  options: { skipFallbackUuids?: Set<string> } = {},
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
    if (asset.uuid && options.skipFallbackUuids?.has(asset.uuid)) {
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
