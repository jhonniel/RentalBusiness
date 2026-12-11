import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { ProductPriceHistoryChange } from '../../utils/product-price-history'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export const PRODUCT_PRICE_HISTORY_SETUP_MESSAGE
  = 'Paste the product price history SQL (20261212010000_product_price_history.sql) in Supabase to turn on Price history.'

const HISTORY_SELECT = `
  uuid,
  product_id,
  field,
  previous_amount,
  next_amount,
  previous_ends_at,
  next_ends_at,
  actor_id,
  source,
  created_at
`

/** Enough rows to group a full shop catalog by product on one admin list load. */
const HISTORY_FETCH_LIMIT = 5000

export function isMissingProductPriceHistoryTable(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return error.code === '42P01'
    || error.code === 'PGRST205'
    || /product_price_history|schema cache|does not exist/i.test(text)
}

export async function insertProductPriceHistory(
  client: Client,
  rows: Array<{
    product_id: number
    field: ProductPriceHistoryChange['field']
    previous_amount: number | null
    next_amount: number | null
    previous_ends_at: string | null
    next_ends_at: string | null
    actor_id: number | null
    source: 'create' | 'update' | 'baseline'
  }>,
) {
  if (!rows.length) {
    return
  }

  const { error } = await client
    .from('product_price_history')
    .insert(rows)

  if (isMissingProductPriceHistoryTable(error)) {
    return { missing: true as const }
  }

  if (error) {
    throw new AppError('We could not save that price history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return { missing: false as const }
}

export async function listProductPriceHistoryRows(client: Client, filters: {
  search?: string
  productUuid?: string
}) {
  let productIds: number[] | null = null

  if (filters.productUuid || filters.search) {
    let productQuery = client
      .from('products')
      .select('id')

    if (filters.productUuid) {
      productQuery = productQuery.eq('uuid', filters.productUuid)
    }

    if (filters.search) {
      productQuery = productQuery.or(
        `name.ilike.%${filters.search}%,sku.ilike.%${filters.search}%,slug.ilike.%${filters.search}%`,
      )
    }

    const products = await productQuery
    if (isMissingProductPriceHistoryTable(products.error)) {
      return { missing: true as const, rows: [] }
    }
    if (products.error) {
      throw new AppError('We could not load price history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: products.error })
    }
    productIds = (products.data ?? []).map(row => row.id)
    if (!productIds.length) {
      return { missing: false as const, rows: [] }
    }
  }

  let query = client
    .from('product_price_history')
    .select(HISTORY_SELECT)
    .order('created_at', { ascending: false })
    .limit(HISTORY_FETCH_LIMIT)

  if (productIds) {
    query = query.in('product_id', productIds)
  }

  const { data, error } = await query

  if (isMissingProductPriceHistoryTable(error)) {
    return { missing: true as const, rows: [] }
  }

  if (error) {
    throw new AppError('We could not load price history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return {
    missing: false as const,
    rows: data ?? [],
  }
}

export async function listProductsByIds(client: Client, ids: number[]) {
  if (!ids.length) {
    return []
  }

  const { data, error } = await client
    .from('products')
    .select('id, uuid, name, sku, slug')
    .in('id', ids)

  if (error) {
    throw new AppError('We could not load products for price history.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}
