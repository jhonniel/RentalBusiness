import { sanitizeSearchTerm } from '../../utils/request-security'
import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { CategoryInput, EquipmentInput, ProductImageUpdateInput, ProductInput } from '../../utils/product-validation'
import { PUBLIC_CATALOG_PRODUCT_STATUSES, isPublicCatalogProductStatus } from '../../utils/constants'
import { toHiddenPriceFieldDb } from '../../utils/price-visibility'
import {
  canDeleteProduct,
  labelRentedAssets,
  toCatalogProduct,
  toPublicAsset,
  toPublicCategory,
  toPublicImage,
  toPublicProduct,
  withAssetStock,
  withLiveAvailableQuantity,
} from '../../utils/catalog'
import { weeklyPriceFromDaily } from '../../utils/pricing'
import { dailySaleStartError } from '../../utils/product-sale'
import { isUuid, normalizeSku, slugify } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import {
  createCategory,
  listCategories,
  updateCategory,
} from '../repositories/category.repository'
import {
  countAssetAssignments,
  countRentalItemsForProduct,
  deleteAssetsByProductId,
  deleteImageByUuid,
  deleteProductByUuid,
  findCategoryIdBySlug,
  findCategoryIdByUuid,
  findImageByUuid,
  findProductBySlug,
  findProductByUuid,
  findProductIdByUuid,
  listAssetIdsForProduct,
  listImagesByProductIds,
  insertProduct,
  insertProductImage,
  listProductImages,
  listProducts,
  replaceProductDailySales,
  updateProductByUuid,
  updateProductImageByUuid,
} from '../repositories/product.repository'
import {
  insertAsset,
  listActiveAssetAssignmentHolds,
  listAssets,
  listCommittedProductQuantities,
  listCurrentRentalHolds,
  updateAssetByUuid,
} from '../repositories/equipment.repository'
import { compressImageForStorage } from '../utils/image-compress'
import { getProductAddonOffers, getProductLinkedAddonUuids } from './addon.service'
import { loadProductAssetStockOrNull } from './asset-stock.service'
import { recordProductPriceHistory } from './product-price-history.service'

type Client = SupabaseClient<Database>

type StockedProduct = {
  uuid: string
  quantity: number
  availableQuantity: number
  rentedQuantity?: number
  damagedQuantity?: number
  maintenanceQuantity?: number
  lostQuantity?: number
  assetCount?: number
}

async function loadLiveProductStock() {
  const assetStock = await loadProductAssetStockOrNull()
  if (assetStock) {
    return <T extends StockedProduct>(products: T[]) => products.map(product => withAssetStock(product, assetStock))
  }

  const committed = await listCommittedProductQuantities(getSupabaseAdminClient())
    .catch(() => new Map<string, number>())
  return <T extends StockedProduct>(products: T[]) => products.map(product => withLiveAvailableQuantity(product, committed))
}

async function withLiveProductStock<T extends StockedProduct>(products: T[]) {
  const applyStock = await loadLiveProductStock()
  return applyStock(products)
}

function groupImagesByProduct<T extends { product_id?: number | null }>(images: T[]) {
  const imagesByProduct = new Map<number, T[]>()
  for (const image of images) {
    if (!image.product_id) {
      continue
    }
    const list = imagesByProduct.get(image.product_id) ?? []
    list.push(image)
    imagesByProduct.set(image.product_id, list)
  }
  return imagesByProduct
}

function supabaseUrl() {
  const config = useRuntimeConfig()
  return config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || ''
}

function sanitizeSearch(value?: string) {
  return sanitizeSearchTerm(value)
}

function uniqueSlug(base: string, existing: string[]) {
  const root = slugify(base) || 'item'
  if (!existing.includes(root)) {
    return root
  }

  let index = 2
  while (existing.includes(`${root}-${index}`)) {
    index += 1
  }
  return `${root}-${index}`
}

function uniqueSku(base: string, existing: string[]) {
  const root = normalizeSku(base) || 'ITEM'
  if (!existing.includes(root)) {
    return root
  }

  let index = 2
  while (existing.includes(`${root}-${index}`)) {
    index += 1
  }
  return `${root}-${index}`
}

export async function getAdminCategories(client: Client) {
  const rows = await listCategories(client)
  return rows.map(toPublicCategory)
}

export async function saveCategory(event: H3Event, client: Client, input: CategoryInput, uuid?: string) {
  const rows = await listCategories(client)
  const slug = uniqueSlug(input.slug || input.name, rows.filter(row => row.uuid !== uuid).map(row => row.slug))
  const payload = {
    name: input.name,
    slug,
    description: input.description || null,
    sortOrder: input.sortOrder,
    isActive: input.isActive,
  }

  const row = uuid
    ? await updateCategory(client, uuid, payload)
    : await createCategory(client, payload)

  await recordAudit(event, client, {
    action: uuid ? 'category.update' : 'category.create',
    entity: 'product_categories',
    entityId: row.uuid,
    next: toPublicCategory(row) as unknown as Json,
  })

  return toPublicCategory(row)
}

export async function getAdminProducts(client: Client, query: {
  search?: string
  status?: ProductInput['status']
  categoryUuid?: string
  page: number
  pageSize: number
}) {
  let categoryId: number | undefined
  if (query.categoryUuid) {
    const category = await findCategoryIdByUuid(client, query.categoryUuid)
    if (!category) {
      throw new AppError('Category not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    categoryId = category.id
  }

  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listProducts(client, {
    search: sanitizeSearch(query.search),
    status: query.status,
    categoryId,
    from,
    to: from + query.pageSize - 1,
  })

  const [images, applyStock] = await Promise.all([
    listImagesByProductIds(client, rows.flatMap(row => row.id ? [row.id] : [])),
    loadLiveProductStock(),
  ])
  const imagesByProduct = groupImagesByProduct(images)
  const mapped = rows.map(row => toPublicProduct(row, row.id ? imagesByProduct.get(row.id) ?? [] : [], supabaseUrl()))

  return {
    items: applyStock(mapped),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function getAdminProduct(client: Client, uuid: string) {
  const row = await findProductByUuid(client, uuid)
  if (!row) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const productId = row.id ?? (await findProductIdByUuid(client, uuid))?.id
  if (!productId) {
    const [product] = await withLiveProductStock([toPublicProduct(row, [], supabaseUrl())])
    if (!product) {
      throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    return product
  }

  const [images, applyStock, addonUuids, addons] = await Promise.all([
    listProductImages(client, productId),
    loadLiveProductStock(),
    getProductLinkedAddonUuids(client, productId),
    getProductAddonOffers(client, productId),
  ])
  const [product] = applyStock([toPublicProduct(row, images, supabaseUrl())])
  if (!product) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  const { commissionerDailyPriceForProduct } = await import('./commissioner-hosting.service')
  return {
    ...product,
    commissionerDailyPrice: (await commissionerDailyPriceForProduct(productId)) ?? 0,
    addonUuids,
    addons,
  }
}

function toProductWrite(input: ProductInput, categoryId: number, slug: string, sku: string) {
  return {
    name: input.name,
    slug,
    sku,
    category_id: categoryId,
    description: input.description,
    short_description: input.shortDescription,
    daily_price: input.dailyPrice,
    sale_daily_price: input.saleDailyPrice,
    sale_starts_at: input.saleStartsAt,
    sale_ends_at: input.saleEndsAt,
    sale_badge: input.saleBadge,
    sale_keep_long_stay_less: input.saleKeepLongStayLess,
    sale_keep_hourly_discount: input.saleKeepHourlyDiscount,
    sale_hourly_price: input.saleHourlyPrice,
    sale_hourly_ends_at: input.saleHourlyEndsAt,
    weekly_price: weeklyPriceFromDaily(input.dailyPrice, input.longStayLess, input.longStayMinDays),
    monthly_price: input.monthlyPrice,
    hourly_enabled: input.hourlyEnabled,
    hourly_price: input.hourlyPrice,
    hourly_late_fee: input.hourlyLateFee,
    hourly_discount: input.hourlyDiscount,
    hourly_less: input.hourlyLess,
    hourly_less_hours: input.hourlyLessHours,
    hourly_less_min_hours: input.hourlyLessMinHours,
    long_stay_less: input.longStayLess,
    long_stay_min_days: input.longStayMinDays,
    deposit_amount: input.depositAmount,
    late_fee: input.lateFee,
    commission_per_day: input.commissionPerDay,
    replacement_value: input.replacementValue,
    hidden_price_fields: toHiddenPriceFieldDb(input.hiddenPriceFields),
    quantity: input.quantity,
    reserved_quantity: input.reservedQuantity,
    rented_quantity: input.rentedQuantity,
    damaged_quantity: input.damagedQuantity,
    maintenance_quantity: input.maintenanceQuantity,
    lost_quantity: input.lostQuantity,
    status: input.status,
    condition: input.condition,
    specifications: input.specifications,
    included_accessories: input.includedAccessories,
    rental_rules: input.rentalRules || null,
    model_path: input.modelPath || null,
    is_featured: input.isFeatured,
  }
}

export async function saveProduct(
  event: H3Event,
  client: Client,
  input: ProductInput,
  uuid?: string,
  options?: { actorId?: number | null },
) {
  const category = await findCategoryIdByUuid(client, input.categoryUuid)
  if (!category) {
    throw new AppError('Category not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const existing = await listProducts(client, { from: 0, to: 499 })
  const others = existing.rows.filter(row => row.uuid !== uuid)
  const previous = uuid ? await findProductByUuid(client, uuid) : null
  const previousSales = previous && 'daily_sales' in previous && Array.isArray(previous.daily_sales)
    ? previous.daily_sales
    : []
  const existingSales = previousSales.length
    ? previousSales.map(sale => ({
        uuid: sale.uuid,
        startsAt: sale.starts_at,
      }))
    : (previous?.sale_starts_at
        ? [{ startsAt: previous.sale_starts_at }]
        : [])
  const startError = dailySaleStartError(input.dailySales, existingSales)
  if (startError) {
    throw new AppError(startError, 422, ERROR_CODES.VALIDATION_ERROR)
  }
  const slug = uniqueSlug(input.name, others.map(row => row.slug))
  const sku = previous?.sku || uniqueSku(input.name, others.map(row => row.sku))
  const values = toProductWrite(input, category.id, slug, sku)
  const row = uuid
    ? await updateProductByUuid(client, uuid, values)
    : await insertProduct(client, values)

  const identity = await findProductIdByUuid(client, row.uuid)
  if (identity) {
    await replaceProductDailySales(client, identity.id, input.dailySales)
  }
  const saved = identity ? await findProductByUuid(client, row.uuid) : row
  const images = identity ? await listProductImages(client, identity.id) : []
  const { saveCommissionerDailyPrice, commissionerDailyPriceForProduct } = await import('./commissioner-hosting.service')
  await saveCommissionerDailyPrice(row.uuid, input.commissionerDailyPrice ?? 0)
  const product = toPublicProduct(saved ?? row, images, supabaseUrl())
  const floor = identity ? await commissionerDailyPriceForProduct(identity.id) : 0
  product.commissionerDailyPrice = floor ?? 0

  if (identity) {
    await recordProductPriceHistory({
      event,
      client,
      productId: identity.id,
      previous,
      next: {
        daily_price: (saved ?? row).daily_price,
        weekly_price: (saved ?? row).weekly_price,
        monthly_price: (saved ?? row).monthly_price,
        hourly_price: (saved ?? row).hourly_price,
        sale_daily_price: (saved ?? row).sale_daily_price,
        sale_ends_at: (saved ?? row).sale_ends_at,
        sale_hourly_price: row.sale_hourly_price,
        sale_hourly_ends_at: row.sale_hourly_ends_at,
      },
      actorId: options?.actorId ?? null,
      source: uuid ? 'update' : 'create',
    })
  }

  await recordAudit(event, client, {
    action: uuid ? 'product.update' : 'product.create',
    entity: 'products',
    entityId: row.uuid,
    previous: previous ? { uuid: previous.uuid, status: previous.status, daily_price: previous.daily_price } : null,
    next: { uuid: product.uuid, status: product.status, dailyPrice: product.dailyPrice },
  })

  return product
}

export async function archiveProduct(event: H3Event, client: Client, uuid: string) {
  const previous = await getAdminProduct(client, uuid)
  const row = await updateProductByUuid(client, uuid, { status: 'archived' })
  const identity = await findProductIdByUuid(client, uuid)
  const images = identity ? await listProductImages(client, identity.id) : []
  const product = toPublicProduct(row, images, supabaseUrl())

  await recordAudit(event, client, {
    action: 'product.archive',
    entity: 'products',
    entityId: uuid,
    previous: { status: previous.status },
    next: { status: 'archived' },
  })

  return product
}

export async function deleteProduct(event: H3Event, client: Client, uuid: string) {
  const identity = await findProductIdByUuid(client, uuid)
  if (!identity) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const previous = await findProductByUuid(client, uuid)
  const assetIds = await listAssetIdsForProduct(client, identity.id)
  const [rentalItems, assignments] = await Promise.all([
    countRentalItemsForProduct(client, identity.id),
    countAssetAssignments(client, assetIds),
  ])

  if (!canDeleteProduct({ rentalItems, assignments })) {
    throw new AppError(
      'This product is on rental history and cannot be deleted. Archive it to hide it from the catalog.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const images = await listProductImages(client, identity.id)
  const paths = images.map(image => image.storage_path).filter(Boolean)
  if (paths.length) {
    await client.storage.from('product-images').remove(paths)
  }

  await deleteAssetsByProductId(client, identity.id)
  await deleteProductByUuid(client, uuid)

  await recordAudit(event, client, {
    action: 'product.delete',
    entity: 'products',
    entityId: uuid,
    previous: previous
      ? { uuid: previous.uuid, name: previous.name, sku: previous.sku, status: previous.status }
      : { uuid },
  })

  return { deleted: true, uuid }
}

export async function addProductImage(
  event: H3Event,
  client: Client,
  productUuid: string,
  file: { filename?: string, type?: string, data: Buffer },
  alt: string,
) {
  const product = await findProductIdByUuid(client, productUuid)
  if (!product) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const image = await compressImageForStorage(file)
  const storagePath = `${productUuid}/${crypto.randomUUID()}.jpg`
  const { error } = await client.storage.from('product-images').upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })

  if (error) {
    throw new AppError('We could not upload that image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  const existing = await listProductImages(client, product.id)
  const row = await insertProductImage(client, {
    productId: product.id,
    storagePath,
    alt,
    sortOrder: existing.length,
  })

  await recordAudit(event, client, {
    action: 'product.image.create',
    entity: 'product_images',
    entityId: row.uuid,
    next: { productUuid, storagePath },
  })

  return toPublicImage(row, supabaseUrl())
}

export async function addProductImages(
  event: H3Event,
  client: Client,
  productUuid: string,
  files: { filename?: string, type?: string, data: Buffer }[],
  alt: string,
) {
  const uploaded = []
  for (const file of files) {
    uploaded.push(await addProductImage(event, client, productUuid, file, alt))
  }
  return uploaded
}

export async function removeProductImage(event: H3Event, client: Client, imageUuid: string) {
  const image = await findImageByUuid(client, imageUuid)
  if (!image) {
    throw new AppError('Image not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  await client.storage.from('product-images').remove([image.storage_path])
  await deleteImageByUuid(client, imageUuid)
  await recordAudit(event, client, {
    action: 'product.image.delete',
    entity: 'product_images',
    entityId: imageUuid,
    previous: { storagePath: image.storage_path },
  })
}

export async function updateProductImage(
  event: H3Event,
  client: Client,
  imageUuid: string,
  input: ProductImageUpdateInput,
) {
  const image = await findImageByUuid(client, imageUuid)
  if (!image) {
    throw new AppError('Image not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const row = await updateProductImageByUuid(client, imageUuid, {
    sortOrder: input.sortOrder,
    alt: input.alt,
  })

  await recordAudit(event, client, {
    action: 'product.image.update',
    entity: 'product_images',
    entityId: imageUuid,
    previous: { alt: image.alt, sortOrder: image.sort_order },
    next: { alt: row.alt, sortOrder: row.sort_order },
  })

  return toPublicImage(row, supabaseUrl())
}

export async function getInventory(client: Client, query: {
  search?: string
  status?: EquipmentInput['status']
  productUuid?: string
  page: number
  pageSize: number
}) {
  let productId: number | undefined
  if (query.productUuid) {
    const product = await findProductIdByUuid(client, query.productUuid)
    if (!product) {
      throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    productId = product.id
  }

  const { hostedShopAssetUuids } = await import('./commissioner-hosting.service')
  const [holds, assignedHolds, hostedUuids] = await Promise.all([
    listCurrentRentalHolds(client),
    listActiveAssetAssignmentHolds(client),
    hostedShopAssetUuids().catch(() => new Set<string>()),
  ])
  const rentedProductIds = query.status === 'rented'
    ? [...new Set([
        ...holds.map(hold => hold.productId),
        ...assignedHolds.map(hold => hold.productId).filter(id => id > 0),
      ])]
    : undefined
  if (query.status === 'rented' && !rentedProductIds?.length && !assignedHolds.length) {
    return {
      items: [],
      page: query.page,
      pageSize: query.pageSize,
      total: 0,
    }
  }

  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listAssets(client, {
    search: sanitizeSearch(query.search),
    status: query.status === 'rented' ? undefined : query.status,
    productId,
    productIds: rentedProductIds,
    from,
    to: from + query.pageSize - 1,
  })
  const items = labelRentedAssets(rows.map(toPublicAsset), holds, assignedHolds, {
    skipFallbackUuids: hostedUuids,
  })
    .filter(asset => query.status !== 'rented' || asset.rental || asset.status === 'rented')

  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total: query.status === 'rented' ? items.length : total,
  }
}

export async function saveAsset(
  event: H3Event,
  client: Client,
  input: EquipmentInput,
  options: { productUuid?: string, assetUuid?: string },
) {
  const values = {
    asset_code: normalizeSku(input.assetCode),
    serial_number: input.serialNumber || null,
    condition: input.condition,
    status: input.status,
    purchase_cost: input.purchaseCost,
    purchase_date: input.purchaseDate || null,
    replacement_value: input.replacementValue,
    notes: input.notes || null,
  }

  let row
  if (options.assetUuid) {
    row = await updateAssetByUuid(client, options.assetUuid, values)
  }
  else {
    if (!options.productUuid) {
      throw new AppError('Product is required.', 422, ERROR_CODES.VALIDATION_ERROR)
    }
    const product = await findProductIdByUuid(client, options.productUuid)
    if (!product) {
      throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    row = await insertAsset(client, { ...values, product_id: product.id })
  }

  const asset = toPublicAsset(row)
  await recordAudit(event, client, {
    action: options.assetUuid ? 'equipment.update' : 'equipment.create',
    entity: 'equipment_assets',
    entityId: asset.uuid,
    next: { assetCode: asset.assetCode, status: asset.status },
  })

  return asset
}

export async function getPublicCategories(client: Client) {
  const rows = await listCategories(client)
  return rows.filter(row => row.is_active).map(toPublicCategory)
}

export async function getPublicProducts(client: Client, query: {
  search?: string
  categoryUuid?: string
  categorySlug?: string
  featured?: boolean
  page: number
  pageSize: number
}) {
  let categoryId: number | undefined

  if (query.categorySlug) {
    const category = await findCategoryIdBySlug(client, query.categorySlug)
    if (!category) {
      throw new AppError('Category not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    categoryId = category.id
  }
  else if (query.categoryUuid) {
    const category = await findCategoryIdByUuid(client, query.categoryUuid)
    if (!category) {
      throw new AppError('Category not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    categoryId = category.id
  }

  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listProducts(client, {
    search: sanitizeSearch(query.search),
    statuses: [...PUBLIC_CATALOG_PRODUCT_STATUSES],
    availableFirst: true,
    categoryId,
    featured: query.featured,
    from,
    to: from + query.pageSize - 1,
  })

  const [images, stocked] = await Promise.all([
    listImagesByProductIds(client, rows.flatMap(row => row.id ? [row.id] : [])),
    withLiveProductStock(rows.map(row => toPublicProduct(row, [], supabaseUrl()))),
  ])
  const imagesByProduct = groupImagesByProduct(images)
  const availableByUuid = new Map(stocked.map(product => [product.uuid, product.availableQuantity]))

  return {
    items: rows.map((row) => {
      const catalog = toCatalogProduct(row, row.id ? imagesByProduct.get(row.id) ?? [] : [], supabaseUrl())
      return {
        ...catalog,
        inStock: !catalog.comingSoon && (availableByUuid.get(row.uuid) ?? 0) > 0,
      }
    }),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function getPublicProduct(client: Client, identifier: string) {
  const row = isUuid(identifier)
    ? await findProductByUuid(client, identifier)
    : await findProductBySlug(client, identifier)

  if (!row || !isPublicCatalogProductStatus(row.status)) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const [images, [publicProduct], addons] = await Promise.all([
    row.id ? listProductImages(client, row.id) : Promise.resolve([]),
    withLiveProductStock([toPublicProduct(row, [], supabaseUrl())]),
    row.id ? getProductAddonOffers(client, row.id, { bookableOnly: true }) : Promise.resolve(null),
  ])
  const catalog = toCatalogProduct(row, images, supabaseUrl())
  const product = {
    ...catalog,
    inStock: !catalog.comingSoon && (publicProduct?.availableQuantity ?? 0) > 0,
  }
  if (!row.id || !addons) {
    return product
  }

  return { ...product, addons }
}
