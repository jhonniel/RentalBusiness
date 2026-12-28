import { sanitizeSearchTerm } from '../../utils/request-security'
import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { ProductPriceHistoryListResponse } from '../../types/product-price-history'
import {
  diffProductPriceHistory,
  toPublicProductPriceHistoryEntry,
  type ProductPriceSnapshot,
} from '../../utils/product-price-history'
import { logger } from '../utils/logger'
import {
  PRODUCT_PRICE_HISTORY_SETUP_MESSAGE,
  insertProductPriceHistory,
  listProductPriceHistoryRows,
  listProductsByIds,
} from '../repositories/product-price-history.repository'
import { listProfileActors } from '../repositories/profile.repository'

type Client = SupabaseClient<Database>

function sanitizeSearch(value?: string) {
  return sanitizeSearchTerm(value)
}

export async function recordProductPriceHistory(input: {
  event: H3Event
  client: Client
  productId: number
  previous: ProductPriceSnapshot | null
  next: ProductPriceSnapshot
  actorId: number | null
  source: 'create' | 'update'
}) {
  const changes = diffProductPriceHistory(input.previous, input.next)
  if (!changes.length) {
    return
  }

  try {
    const result = await insertProductPriceHistory(
      input.client,
      changes.map(change => ({
        product_id: input.productId,
        field: change.field,
        previous_amount: change.previousAmount,
        next_amount: change.nextAmount,
        previous_ends_at: change.previousEndsAt,
        next_ends_at: change.nextEndsAt,
        actor_id: input.actorId,
        source: input.source,
      })),
    )
    if (result?.missing) {
      logger.warn('Product price history table is not ready', {
        message: PRODUCT_PRICE_HISTORY_SETUP_MESSAGE,
      })
    }
  }
  catch (error) {
    logger.warn('Product price history was not written', {
      productId: input.productId,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      message: error instanceof Error ? error.message : undefined,
    })
  }
}

export async function listAdminProductPriceHistory(client: Client, query: {
  search?: string
  productUuid?: string
  page: number
  pageSize: number
}): Promise<ProductPriceHistoryListResponse> {
  const listed = await listProductPriceHistoryRows(client, {
    search: sanitizeSearch(query.search),
    productUuid: query.productUuid,
  })

  if (listed.missing) {
    return {
      items: [],
      page: query.page,
      pageSize: query.pageSize,
      total: 0,
      ready: false,
      setupMessage: PRODUCT_PRICE_HISTORY_SETUP_MESSAGE,
    }
  }

  const productIds = [...new Set(listed.rows.map(row => row.product_id))]
  const actorIds = [...new Set(listed.rows.map(row => row.actor_id).filter((id): id is number => typeof id === 'number'))]
  const [products, actors] = await Promise.all([
    listProductsByIds(client, productIds),
    listProfileActors(client, actorIds),
  ])
  const productsById = new Map(products.map(product => [product.id, product]))
  const actorsById = new Map(actors.map(actor => [actor.id, actor]))

  const groups = new Map<number, ProductPriceHistoryListResponse['items'][number]>()
  for (const row of listed.rows) {
    const product = productsById.get(row.product_id)
    if (!product) {
      continue
    }
    const entry = toPublicProductPriceHistoryEntry({
      ...row,
      profiles: row.actor_id ? actorsById.get(row.actor_id) ?? null : null,
    })
    const existing = groups.get(row.product_id)
    if (existing) {
      existing.entries.push(entry)
      if (entry.createdAt > existing.latestAt) {
        existing.latestAt = entry.createdAt
      }
      continue
    }
    groups.set(row.product_id, {
      product: {
        uuid: product.uuid,
        name: product.name,
        sku: product.sku,
        slug: product.slug,
      },
      entries: [entry],
      latestAt: entry.createdAt,
    })
  }

  const allItems = [...groups.values()].sort((left, right) => right.latestAt.localeCompare(left.latestAt))
  const from = (query.page - 1) * query.pageSize
  const items = allItems.slice(from, from + query.pageSize)

  return {
    items,
    page: query.page,
    pageSize: query.pageSize,
    total: allItems.length,
    ready: true,
  }
}
