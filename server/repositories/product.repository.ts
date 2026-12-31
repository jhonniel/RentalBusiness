import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { ProductStatus } from '../../utils/constants'
import type { ProductRow } from '../../utils/catalog'
import { snapshotDailySale, type DailySaleWindow } from '../../utils/product-sale'
import { AppError, ERROR_CODES } from '../utils/errors'
import { isSessionClient } from '../utils/session-client'

type ProductQueryRow = ProductRow & { id: number }
type Client = SupabaseClient<Database>

export const PRODUCT_SALE_SETUP_MESSAGE = 'Paste the equipment sale SQL (20261210140000_product_sale_price.sql) in Supabase to set a sale price.'

export const PRODUCT_SALE_BADGE_SETUP_MESSAGE = 'Paste the sale badge SQL (20261213130000_product_sale_badge.sql) in Supabase to customize the storefront sale badge.'

const PRODUCT_SELECT_BASE = `
  id,
  uuid,
  slug,
  sku,
  name,
  description,
  short_description,
  daily_price,
  weekly_price,
  monthly_price,
  hourly_enabled,
  hourly_price,
  long_stay_less,
  long_stay_min_days,
  deposit_amount,
  late_fee,
  hourly_late_fee,
  hourly_discount,
  hourly_less,
  hourly_less_hours,
  hourly_less_min_hours,
  commission_per_day,
  replacement_value,
  hidden_price_fields,
  quantity,
  reserved_quantity,
  rented_quantity,
  damaged_quantity,
  maintenance_quantity,
  lost_quantity,
  available_quantity,
  status,
  condition,
  specifications,
  included_accessories,
  rental_rules,
  model_path,
  is_featured,
  product_categories (
    uuid,
    slug,
    name,
    description,
    sort_order,
    is_active
  )
`

const PRODUCT_SELECT_SALE = `
  id,
  uuid,
  slug,
  sku,
  name,
  description,
  short_description,
  daily_price,
  weekly_price,
  monthly_price,
  hourly_enabled,
  hourly_price,
  long_stay_less,
  long_stay_min_days,
  deposit_amount,
  late_fee,
  hourly_late_fee,
  hourly_discount,
  hourly_less,
  hourly_less_hours,
  hourly_less_min_hours,
  commission_per_day,
  replacement_value,
  hidden_price_fields,
  quantity,
  reserved_quantity,
  rented_quantity,
  damaged_quantity,
  maintenance_quantity,
  lost_quantity,
  available_quantity,
  status,
  condition,
  specifications,
  included_accessories,
  rental_rules,
  model_path,
  is_featured,
  sale_daily_price,
  sale_starts_at,
  sale_ends_at,
  product_categories (
    uuid,
    slug,
    name,
    description,
    sort_order,
    is_active
  )
`

const PRODUCT_SELECT_FLAGS = PRODUCT_SELECT_SALE.replace(
  'sale_ends_at,',
  `sale_ends_at,
  sale_keep_long_stay_less,
  sale_keep_hourly_discount,`,
)

const PRODUCT_SELECT_HOURLY = PRODUCT_SELECT_FLAGS.replace(
  'sale_keep_hourly_discount,',
  `sale_keep_hourly_discount,
  sale_hourly_price,
  sale_hourly_ends_at,`,
)

const PRODUCT_SELECT = PRODUCT_SELECT_HOURLY.replace(
  'sale_hourly_ends_at,',
  `sale_hourly_ends_at,
  sale_badge,`,
)

function productSelectFor(client: Client, select: string) {
  return isSessionClient(client) ? select.replace('  commission_per_day,\n', '') : select
}

function isMissingColumn(error: { code?: string, message?: string } | null, pattern: RegExp) {
  if (!error) {
    return false
  }
  const text = error.message ?? ''
  return pattern.test(text)
    && (error.code === '42703' || error.code === 'PGRST204' || /column|schema cache/i.test(text))
}

function isMissingSaleColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_daily_price|sale_ends_at/)
}

function isMissingSaleFlagColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_keep_long_stay_less|sale_keep_hourly_discount/)
}

function isMissingHourlySaleColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_hourly_price|sale_hourly_ends_at/)
}

function isMissingSaleBadgeColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_badge/)
}

function saleIsSet(values: { sale_daily_price?: number | null, sale_ends_at?: string | null }) {
  return values.sale_daily_price != null || values.sale_ends_at != null
}

function hourlySaleIsSet(values: { sale_hourly_price?: number | null, sale_hourly_ends_at?: string | null }) {
  return values.sale_hourly_price != null || values.sale_hourly_ends_at != null
}

function withoutHourlySaleColumns<T extends {
  sale_hourly_price?: number | null
  sale_hourly_ends_at?: string | null
}>(values: T) {
  const {
    sale_hourly_price: _hourlySale,
    sale_hourly_ends_at: _hourlyEnds,
    ...rest
  } = values
  return rest
}

function withoutSaleFlagColumns<T extends {
  sale_keep_long_stay_less?: boolean
  sale_keep_hourly_discount?: boolean
}>(values: T) {
  const {
    sale_keep_long_stay_less: _keepLess,
    sale_keep_hourly_discount: _keepHourly,
    ...rest
  } = values
  return rest
}

function withoutSaleBadgeColumn<T extends { sale_badge?: string | null }>(values: T) {
  const { sale_badge: _saleBadge, ...rest } = values
  return rest
}

function saleBadgeIsSet(values: { sale_badge?: string | null }) {
  return Boolean(values.sale_badge && String(values.sale_badge).trim())
}

function withoutSaleColumns<T extends {
  sale_daily_price?: number | null
  sale_starts_at?: string | null
  sale_ends_at?: string | null
  sale_badge?: string | null
  sale_keep_long_stay_less?: boolean
  sale_keep_hourly_discount?: boolean
  sale_hourly_price?: number | null
  sale_hourly_ends_at?: string | null
}>(values: T) {
  const {
    sale_daily_price: _salePrice,
    sale_starts_at: _saleStarts,
    sale_ends_at: _saleEnds,
    sale_badge: _saleBadge,
    sale_keep_long_stay_less: _keepLess,
    sale_keep_hourly_discount: _keepHourly,
    sale_hourly_price: _hourlySale,
    sale_hourly_ends_at: _hourlyEnds,
    ...rest
  } = values
  return rest
}

function withoutSaleStartColumn<T extends { sale_starts_at?: string | null }>(values: T) {
  const { sale_starts_at: _saleStarts, ...rest } = values
  return rest
}

function isMissingSaleStartColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_starts_at/)
}

function productSelectWithoutStart(select: string) {
  return select.replace('  sale_starts_at,\n', '')
}

async function selectProductRows<T>(
  run: (select: string) => PromiseLike<{ data: T, error: { code?: string, message?: string } | null }>,
  select: string,
) {
  const first = await run(select)
  if (!isMissingSaleStartColumn(first.error)) {
    return first
  }
  return run(productSelectWithoutStart(select))
}

function isMissingDailySalesTable(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /product_daily_sales/i.test(text)
    && (error.code === '42P01' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

type DailySaleRecord = {
  uuid: string
  product_id: number
  sale_daily_price: number
  starts_at: string
  ends_at: string
  sale_badge?: string | null
}

function isMissingDailySaleBadgeColumn(error: { code?: string, message?: string } | null) {
  return isMissingColumn(error, /sale_badge/)
}

async function attachDailySales<T extends ProductQueryRow>(client: Client, rows: T[]): Promise<T[]> {
  const ids = rows.map(row => row.id).filter(id => Number.isFinite(id))
  if (!ids.length) {
    return rows
  }

  let { data, error } = await client
    .from('product_daily_sales')
    .select('uuid, product_id, sale_daily_price, starts_at, ends_at, sale_badge')
    .in('product_id', ids)
    .order('starts_at', { ascending: true })

  if (error && isMissingDailySaleBadgeColumn(error)) {
    ;({ data, error } = await client
      .from('product_daily_sales')
      .select('uuid, product_id, sale_daily_price, starts_at, ends_at')
      .in('product_id', ids)
      .order('starts_at', { ascending: true }))
  }

  if (error) {
    if (isMissingDailySalesTable(error)) {
      return rows
    }
    throw new AppError('We could not load daily sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  const byProduct = new Map<number, DailySaleRecord[]>()
  for (const sale of (data ?? []) as DailySaleRecord[]) {
    const list = byProduct.get(sale.product_id) ?? []
    list.push(sale)
    byProduct.set(sale.product_id, list)
  }

  return rows.map((row) => {
    const sales = byProduct.get(row.id) ?? []
    if (!sales.length) {
      return row
    }
    const windows: DailySaleWindow[] = sales.map(sale => ({
      uuid: sale.uuid,
      saleDailyPrice: Number(sale.sale_daily_price),
      startsAt: sale.starts_at,
      endsAt: sale.ends_at,
      ...(sale.sale_badge !== undefined ? { saleBadge: sale.sale_badge } : {}),
    }))
    const snapshot = snapshotDailySale(windows, Number(row.daily_price))
    return {
      ...row,
      daily_sales: sales.map(sale => ({
        uuid: sale.uuid,
        sale_daily_price: sale.sale_daily_price,
        starts_at: sale.starts_at,
        ends_at: sale.ends_at,
        ...(sale.sale_badge !== undefined ? { sale_badge: sale.sale_badge } : {}),
      })),
      sale_daily_price: snapshot?.saleDailyPrice ?? null,
      sale_starts_at: snapshot?.startsAt ?? null,
      sale_ends_at: snapshot?.endsAt ?? null,
    }
  })
}

function dailySaleInsertRows(
  productId: number,
  sales: Array<{ uuid?: string, saleDailyPrice: number, startsAt: string, endsAt: string, saleBadge?: string | null }>,
) {
  return sales.map(sale => ({
    uuid: sale.uuid?.trim() || crypto.randomUUID(),
    product_id: productId,
    sale_daily_price: sale.saleDailyPrice,
    starts_at: sale.startsAt,
    ends_at: sale.endsAt,
    sale_badge: sale.saleBadge ?? null,
  }))
}

async function listProductDailySaleRows(client: Client, productId: number) {
  const first = await client
    .from('product_daily_sales')
    .select('uuid, sale_daily_price, starts_at, ends_at, sale_badge')
    .eq('product_id', productId)
  let error = first.error
  let rows = (first.data ?? []) as Array<Pick<DailySaleRecord, 'uuid' | 'sale_daily_price' | 'starts_at' | 'ends_at'> & { sale_badge?: string | null }>

  if (error && isMissingDailySaleBadgeColumn(error)) {
    const fallback = await client
      .from('product_daily_sales')
      .select('uuid, sale_daily_price, starts_at, ends_at')
      .eq('product_id', productId)
    rows = fallback.data ?? []
    error = fallback.error
  }

  if (error) {
    if (isMissingDailySalesTable(error)) {
      return []
    }
    throw new AppError('We could not load daily sales.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return rows.map(sale => ({
    uuid: sale.uuid,
    saleDailyPrice: Number(sale.sale_daily_price),
    startsAt: sale.starts_at,
    endsAt: sale.ends_at,
    saleBadge: sale.sale_badge ?? null,
  }))
}

async function insertProductDailySaleRows(
  client: Client,
  rows: ReturnType<typeof dailySaleInsertRows>,
) {
  let { error } = await client
    .from('product_daily_sales')
    .insert(rows)

  if (error && isMissingDailySaleBadgeColumn(error)) {
    ;({ error } = await client
      .from('product_daily_sales')
      .insert(rows.map(({ sale_badge: _saleBadge, ...sale }) => sale)))
  }

  return error
}

export async function replaceProductDailySales(
  client: Client,
  productId: number,
  sales: Array<{ uuid?: string, saleDailyPrice: number, startsAt: string, endsAt: string, saleBadge?: string | null }>,
) {
  const previous = await listProductDailySaleRows(client, productId)
  const { error: clearError } = await client
    .from('product_daily_sales')
    .delete()
    .eq('product_id', productId)

  if (clearError) {
    if (isMissingDailySalesTable(clearError)) {
      if (sales.length > 1 || sales.some(sale => Date.parse(sale.startsAt) > Date.now() + 60_000)) {
        throw new AppError(PRODUCT_DAILY_SALES_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: clearError })
      }
      return false
    }
    throw new AppError('We could not save those daily sales.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: clearError })
  }

  if (!sales.length) {
    return true
  }

  const error = await insertProductDailySaleRows(client, dailySaleInsertRows(productId, sales))
  if (error) {
    if (previous.length) {
      await insertProductDailySaleRows(client, dailySaleInsertRows(productId, previous))
    }
    throw new AppError('We could not save those daily sales.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return true
}

function saleFlagsNeedColumns(values: {
  sale_keep_long_stay_less?: boolean
  sale_keep_hourly_discount?: boolean
}) {
  return values.sale_keep_long_stay_less === false || values.sale_keep_hourly_discount === false
}

export const PRODUCT_SALE_DISCOUNT_SETUP_MESSAGE = 'Paste the equipment sale discount SQL (20261210150000_product_sale_discount_options.sql) in Supabase to choose whether Less per day and the hourly discount still apply during a sale.'

export const PRODUCT_HOURLY_SALE_SETUP_MESSAGE = 'Paste the equipment hourly sale SQL (20261210160000_product_sale_hourly_price.sql) in Supabase to set an hourly sale price.'

export const PRODUCT_DAILY_SALES_SETUP_MESSAGE = 'Paste the daily sale schedule SQL (20261223190000_product_daily_sales.sql) in Supabase to schedule more daily sales with a start and end.'

export async function listProducts(client: Client, filters: {
  search?: string
  status?: ProductStatus
  statuses?: ProductStatus[]
  categoryId?: number
  featured?: boolean
  availableFirst?: boolean
  from: number
  to: number
}) {
  const run = (select: string) => {
    let query = client
      .from('products')
      .select(productSelectFor(client, select), { count: 'exact' })

    if (filters.availableFirst) {
      query = query.order('status', { ascending: true })
    }

    query = query
      .order('is_featured', { ascending: false })
      .order('name')
      .range(filters.from, filters.to)

    if (filters.statuses?.length) {
      query = query.in('status', filters.statuses)
    }
    else if (filters.status) {
      query = query.eq('status', filters.status)
    }

    if (filters.featured) {
      query = query.eq('is_featured', true)
    }

    if (filters.categoryId) {
      query = query.eq('category_id', filters.categoryId)
    }

    if (filters.search) {
      query = query.or(`name.ilike.%${filters.search}%,sku.ilike.%${filters.search}%,slug.ilike.%${filters.search}%`)
    }

    return query
  }

  const withBadge = await selectProductRows(run, PRODUCT_SELECT)
  const withHourly = isMissingSaleBadgeColumn(withBadge.error) ? await selectProductRows(run, PRODUCT_SELECT_HOURLY) : withBadge
  const withFlags = isMissingHourlySaleColumn(withHourly.error) ? await selectProductRows(run, PRODUCT_SELECT_FLAGS) : withHourly
  const withSale = isMissingSaleFlagColumn(withFlags.error) ? await selectProductRows(run, PRODUCT_SELECT_SALE) : withFlags
  const result = isMissingSaleColumn(withSale.error)
    || isMissingSaleFlagColumn(withSale.error)
    || isMissingHourlySaleColumn(withSale.error)
    || isMissingSaleBadgeColumn(withSale.error)
    ? await run(PRODUCT_SELECT_BASE)
    : withSale
  const { data, error, count } = result

  if (error) {
    throw new AppError('We could not load products.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return { rows: await attachDailySales(client, (data ?? []) as unknown as ProductQueryRow[]), total: count ?? 0 }
}

/** Every public product slug for the sitemap. Pages through the catalog so it is not capped at one request. */
export async function listSitemapProducts(client: Client) {
  const pageSize = 100
  const items: Array<{ slug: string, updated_at: string | null, category_slug: string | null }> = []

  for (let page = 0; page < 20; page += 1) {
    const from = page * pageSize
    const { data, error } = await client
      .from('products')
      .select('slug, updated_at, product_categories ( slug )')
      .in('status', ['active', 'coming_soon'])
      .order('slug')
      .range(from, from + pageSize - 1)

    if (error) {
      throw new AppError('We could not load products.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
    }

    const rows = (data ?? []) as unknown as Array<{
      slug: string
      updated_at: string | null
      product_categories: { slug: string } | Array<{ slug: string }> | null
    }>
    for (const row of rows) {
      const category = Array.isArray(row.product_categories) ? row.product_categories[0] : row.product_categories
      items.push({ slug: row.slug, updated_at: row.updated_at, category_slug: category?.slug ?? null })
    }
    if (!data || data.length < pageSize) {
      break
    }
  }

  return items
}

export async function listPublicProductNames(client: Client) {
  const { data, error } = await client
    .from('products')
    .select('slug, name')
    .in('status', ['active', 'coming_soon'])
    .order('name')
    .limit(50)

  if (error) {
    throw new AppError('We could not load products.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

const BOOKABLE_PRODUCT_SELECT = `
  uuid,
  slug,
  name,
  sku,
  commission_per_day,
  daily_price,
  hourly_enabled,
  hourly_price,
  hourly_discount,
  hourly_less,
  hourly_less_hours,
  hourly_less_min_hours,
  sale_daily_price,
  sale_starts_at,
  sale_ends_at,
  sale_hourly_price,
  sale_hourly_ends_at
`

export async function listBookableProducts(client: Client) {
  const load = (select: string) => client
    .from('products')
    .select(select)
    .eq('status', 'active')
    .order('name', { ascending: true })

  let { data, error } = await load(BOOKABLE_PRODUCT_SELECT)
  if (error) {
    ;({ data, error } = await load('uuid, slug, name, sku, commission_per_day, daily_price, hourly_enabled, hourly_price, hourly_discount, hourly_less, hourly_less_hours, hourly_less_min_hours'))
  }
  if (error) {
    ;({ data, error } = await load('uuid, name, sku, commission_per_day'))
  }

  if (error) {
    throw new AppError('We could not load equipment.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function findProductByUuid(client: Client, uuid: string) {
  const load = (select: string) => client
    .from('products')
    .select(productSelectFor(client, select))
    .eq('uuid', uuid)
    .maybeSingle()

  let { data, error } = await selectProductRows(load, PRODUCT_SELECT)

  if (isMissingSaleBadgeColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_HOURLY))
  }

  if (isMissingHourlySaleColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_FLAGS))
  }

  if (isMissingSaleFlagColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_SALE))
  }

  if (isMissingSaleColumn(error) || isMissingSaleFlagColumn(error) || isMissingHourlySaleColumn(error) || isMissingSaleBadgeColumn(error)) {
    ;({ data, error } = await client
      .from('products')
      .select(productSelectFor(client, PRODUCT_SELECT_BASE))
      .eq('uuid', uuid)
      .maybeSingle())
  }

  if (error) {
    throw new AppError('We could not load that product.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  if (!data) {
    return null
  }
  const [row] = await attachDailySales(client, [data as unknown as ProductQueryRow])
  return row ?? null
}

export async function findProductBySlug(client: Client, slug: string) {
  const load = (select: string) => client
    .from('products')
    .select(productSelectFor(client, select))
    .eq('slug', slug)
    .maybeSingle()

  let { data, error } = await selectProductRows(load, PRODUCT_SELECT)

  if (isMissingSaleBadgeColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_HOURLY))
  }

  if (isMissingHourlySaleColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_FLAGS))
  }

  if (isMissingSaleFlagColumn(error)) {
    ;({ data, error } = await selectProductRows(load, PRODUCT_SELECT_SALE))
  }

  if (isMissingSaleColumn(error) || isMissingSaleFlagColumn(error) || isMissingHourlySaleColumn(error) || isMissingSaleBadgeColumn(error)) {
    ;({ data, error } = await client
      .from('products')
      .select(productSelectFor(client, PRODUCT_SELECT_BASE))
      .eq('slug', slug)
      .maybeSingle())
  }

  if (error) {
    throw new AppError('We could not load that product.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  if (!data) {
    return null
  }
  const [row] = await attachDailySales(client, [data as unknown as ProductQueryRow])
  return row ?? null
}

export async function findProductIdByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('products')
    .select('id, uuid')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that product.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function findCategoryIdBySlug(client: Client, slug: string) {
  const { data, error } = await client
    .from('product_categories')
    .select('id, uuid, slug')
    .eq('slug', slug)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that category.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function findCategoryIdByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('product_categories')
    .select('id, uuid')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that category.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function insertProduct(client: Client, values: Database['public']['Tables']['products']['Insert']) {
  let writeValues: Database['public']['Tables']['products']['Insert'] = values
  let { data, error } = await client
    .from('products')
    .insert(writeValues)
    .select(PRODUCT_SELECT)
    .single()

  if (isMissingSaleStartColumn(error)) {
    writeValues = withoutSaleStartColumn(writeValues)
    ;({ data, error } = await client
      .from('products')
      .insert(writeValues)
      .select(productSelectWithoutStart(PRODUCT_SELECT))
      .single())
  }

  if (isMissingSaleBadgeColumn(error)) {
    if (saleBadgeIsSet(values)) {
      throw new AppError(PRODUCT_SALE_BADGE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutSaleBadgeColumn(writeValues)
    ;({ data, error } = await client
      .from('products')
      .insert(writeValues)
      .select(PRODUCT_SELECT_HOURLY)
      .single())
  }

  if (isMissingHourlySaleColumn(error)) {
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutHourlySaleColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .insert(writeValues)
      .select(PRODUCT_SELECT_FLAGS)
      .single())
  }

  if (isMissingSaleFlagColumn(error)) {
    if (saleFlagsNeedColumns(values)) {
      throw new AppError(PRODUCT_SALE_DISCOUNT_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutSaleFlagColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .insert(writeValues)
      .select(PRODUCT_SELECT_SALE)
      .single())
  }

  if (isMissingHourlySaleColumn(error)) {
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutHourlySaleColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .insert(writeValues)
      .select(PRODUCT_SELECT_SALE)
      .single())
  }

  if (isMissingSaleColumn(error) || isMissingSaleFlagColumn(error) || isMissingHourlySaleColumn(error)) {
    if (saleIsSet(values)) {
      throw new AppError(PRODUCT_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    ;({ data, error } = await client
      .from('products')
      .insert(withoutSaleColumns(values))
      .select(PRODUCT_SELECT_BASE)
      .single())
  }

  if (error || !data) {
    throw new AppError('We could not save that product.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data as unknown as ProductQueryRow
}

export async function updateProductByUuid(
  client: Client,
  uuid: string,
  values: Database['public']['Tables']['products']['Update'],
) {
  let writeValues: Database['public']['Tables']['products']['Update'] = values
  let { data, error } = await client
    .from('products')
    .update(writeValues)
    .eq('uuid', uuid)
    .select(PRODUCT_SELECT)
    .single()

  if (isMissingSaleStartColumn(error)) {
    writeValues = withoutSaleStartColumn(writeValues)
    ;({ data, error } = await client
      .from('products')
      .update(writeValues)
      .eq('uuid', uuid)
      .select(productSelectWithoutStart(PRODUCT_SELECT))
      .single())
  }

  if (isMissingSaleBadgeColumn(error)) {
    if (saleBadgeIsSet(values)) {
      throw new AppError(PRODUCT_SALE_BADGE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutSaleBadgeColumn(writeValues)
    ;({ data, error } = await client
      .from('products')
      .update(writeValues)
      .eq('uuid', uuid)
      .select(PRODUCT_SELECT_HOURLY)
      .single())
  }

  if (isMissingHourlySaleColumn(error)) {
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutHourlySaleColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .update(writeValues)
      .eq('uuid', uuid)
      .select(PRODUCT_SELECT_FLAGS)
      .single())
  }

  if (isMissingSaleFlagColumn(error)) {
    if (saleFlagsNeedColumns(values)) {
      throw new AppError(PRODUCT_SALE_DISCOUNT_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutSaleFlagColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .update(writeValues)
      .eq('uuid', uuid)
      .select(PRODUCT_SELECT_SALE)
      .single())
  }

  if (isMissingHourlySaleColumn(error)) {
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    writeValues = withoutHourlySaleColumns(writeValues)
    ;({ data, error } = await client
      .from('products')
      .update(writeValues)
      .eq('uuid', uuid)
      .select(PRODUCT_SELECT_SALE)
      .single())
  }

  if (isMissingSaleColumn(error) || isMissingSaleFlagColumn(error) || isMissingHourlySaleColumn(error)) {
    if (saleIsSet(values)) {
      throw new AppError(PRODUCT_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    if (hourlySaleIsSet(values)) {
      throw new AppError(PRODUCT_HOURLY_SALE_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    ;({ data, error } = await client
      .from('products')
      .update(withoutSaleColumns(values))
      .eq('uuid', uuid)
      .select(PRODUCT_SELECT_BASE)
      .single())
  }

  if (error || !data) {
    throw new AppError('We could not update that product.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data as unknown as ProductQueryRow
}

export async function listProductImages(client: Client, productId: number) {
  const { data, error } = await client
    .from('product_images')
    .select('uuid, storage_path, alt, sort_order, product_id')
    .eq('product_id', productId)
    .order('sort_order')

  if (error) {
    throw new AppError('We could not load product images.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function listImagesByProductIds(client: Client, productIds: number[]) {
  if (!productIds.length) {
    return []
  }

  const { data, error } = await client
    .from('product_images')
    .select('uuid, storage_path, alt, sort_order, product_id')
    .in('product_id', productIds)
    .order('sort_order')

  if (error) {
    throw new AppError('We could not load product images.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function insertProductImage(client: Client, values: {
  productId: number
  storagePath: string
  alt: string
  sortOrder: number
}) {
  const { data, error } = await client
    .from('product_images')
    .insert({
      product_id: values.productId,
      storage_path: values.storagePath,
      alt: values.alt,
      sort_order: values.sortOrder,
    })
    .select('uuid, storage_path, alt, sort_order')
    .single()

  if (error || !data) {
    throw new AppError('We could not save that image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function findImageByUuid(client: Client, uuid: string) {
  const { data, error } = await client
    .from('product_images')
    .select('uuid, storage_path, product_id, alt, sort_order')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError('We could not load that image.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function updateProductImageByUuid(client: Client, uuid: string, values: {
  sortOrder?: number
  alt?: string
}) {
  const patch: { sort_order?: number, alt?: string } = {}
  if (values.sortOrder !== undefined) {
    patch.sort_order = values.sortOrder
  }
  if (values.alt !== undefined) {
    patch.alt = values.alt
  }

  const { data, error } = await client
    .from('product_images')
    .update(patch)
    .eq('uuid', uuid)
    .select('uuid, storage_path, alt, sort_order')
    .single()

  if (error || !data) {
    throw new AppError('We could not update that image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  return data
}

export async function countRentalItemsForProduct(client: Client, productId: number) {
  const { count, error } = await client
    .from('rental_items')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', productId)

  if (error) {
    throw new AppError('We could not check rental history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}

export async function listAssetIdsForProduct(client: Client, productId: number) {
  const { data, error } = await client
    .from('equipment_assets')
    .select('id')
    .eq('product_id', productId)

  if (error) {
    throw new AppError('We could not load product assets.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return (data ?? []).map(row => row.id)
}

export async function countAssetAssignments(client: Client, assetIds: number[]) {
  if (!assetIds.length) {
    return 0
  }

  const { count, error } = await client
    .from('rental_asset_assignments')
    .select('id', { count: 'exact', head: true })
    .in('equipment_asset_id', assetIds)

  if (error) {
    throw new AppError('We could not check asset history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}

export async function deleteAssetsByProductId(client: Client, productId: number) {
  const { error } = await client
    .from('equipment_assets')
    .delete()
    .eq('product_id', productId)

  if (error) {
    throw new AppError('We could not remove product assets.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function deleteProductByUuid(client: Client, uuid: string) {
  const { error } = await client
    .from('products')
    .delete()
    .eq('uuid', uuid)

  if (error) {
    throw new AppError('We could not delete that product.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function deleteImageByUuid(client: Client, uuid: string) {
  const { error } = await client
    .from('product_images')
    .delete()
    .eq('uuid', uuid)

  if (error) {
    throw new AppError('We could not remove that image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}
