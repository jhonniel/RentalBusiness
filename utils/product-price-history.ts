import type {
  ProductPriceHistoryDirection,
  ProductPriceHistoryField,
  ProductPriceHistorySource,
  PublicProductPriceHistoryEntry,
} from '~/types/product-price-history'
import { toMinorUnits } from './currency'

export const PRODUCT_PRICE_HISTORY_FIELDS = [
  'daily_price',
  'weekly_price',
  'monthly_price',
  'hourly_price',
  'sale_daily_price',
  'sale_ends_at',
  'sale_hourly_price',
  'sale_hourly_ends_at',
] as const satisfies readonly ProductPriceHistoryField[]

export const PRODUCT_PRICE_HISTORY_AMOUNT_FIELDS = [
  'daily_price',
  'weekly_price',
  'monthly_price',
  'hourly_price',
  'sale_daily_price',
  'sale_hourly_price',
] as const satisfies readonly ProductPriceHistoryField[]

export const PRODUCT_PRICE_HISTORY_END_FIELDS = [
  'sale_ends_at',
  'sale_hourly_ends_at',
] as const satisfies readonly ProductPriceHistoryField[]

export const PRODUCT_PRICE_HISTORY_FIELD_LABELS: Record<ProductPriceHistoryField, string> = {
  daily_price: 'Daily price',
  weekly_price: 'Weekly price',
  monthly_price: 'Monthly price',
  hourly_price: 'Hourly price',
  sale_daily_price: 'Daily sale price',
  sale_ends_at: 'Daily sale ends',
  sale_hourly_price: 'Hourly sale price',
  sale_hourly_ends_at: 'Hourly sale ends',
}

export type ProductPriceSnapshot = {
  daily_price: number | string
  weekly_price?: number | string | null
  monthly_price?: number | string | null
  hourly_price?: number | string | null
  sale_daily_price?: number | string | null
  sale_ends_at?: string | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
}

export type ProductPriceHistoryChange = {
  field: ProductPriceHistoryField
  previousAmount: number | null
  nextAmount: number | null
  previousEndsAt: string | null
  nextEndsAt: string | null
}

function asAmount(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') {
    return null
  }
  const amount = Number(value)
  return Number.isFinite(amount) ? amount : null
}

function asInstant(value: string | null | undefined): string | null {
  if (!value) {
    return null
  }
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}

function sameAmount(left: number | null, right: number | null) {
  if (left == null && right == null) {
    return true
  }
  if (left == null || right == null) {
    return false
  }
  return toMinorUnits(left) === toMinorUnits(right)
}

function sameInstant(left: string | null, right: string | null) {
  return left === right
}

const END_FIELD_SET = new Set<string>(PRODUCT_PRICE_HISTORY_END_FIELDS)

export function productPriceHistoryDirection(change: {
  field: ProductPriceHistoryField
  previousAmount: number | null
  nextAmount: number | null
  previousEndsAt: string | null
  nextEndsAt: string | null
}): ProductPriceHistoryDirection {
  if (END_FIELD_SET.has(change.field)) {
    if (!change.previousEndsAt && change.nextEndsAt) {
      return 'set'
    }
    if (change.previousEndsAt && !change.nextEndsAt) {
      return 'clear'
    }
    if (change.previousEndsAt && change.nextEndsAt) {
      return Date.parse(change.nextEndsAt) > Date.parse(change.previousEndsAt) ? 'up' : 'down'
    }
    return 'same'
  }

  if (change.previousAmount == null && change.nextAmount != null) {
    return 'set'
  }
  if (change.previousAmount != null && change.nextAmount == null) {
    return 'clear'
  }
  if (change.previousAmount != null && change.nextAmount != null) {
    if (sameAmount(change.previousAmount, change.nextAmount)) {
      return 'same'
    }
    return change.nextAmount > change.previousAmount ? 'up' : 'down'
  }
  return 'same'
}

/** Diff tracked price fields between the previous product row and the values about to be saved. */
export function diffProductPriceHistory(
  previous: ProductPriceSnapshot | null | undefined,
  next: ProductPriceSnapshot,
): ProductPriceHistoryChange[] {
  const changes: ProductPriceHistoryChange[] = []

  for (const field of PRODUCT_PRICE_HISTORY_AMOUNT_FIELDS) {
    const previousAmount = previous ? asAmount(previous[field]) : null
    const nextAmount = asAmount(next[field])
    if (sameAmount(previousAmount, nextAmount)) {
      continue
    }
    if (!previous && nextAmount == null) {
      continue
    }
    changes.push({
      field,
      previousAmount,
      nextAmount,
      previousEndsAt: null,
      nextEndsAt: null,
    })
  }

  for (const field of PRODUCT_PRICE_HISTORY_END_FIELDS) {
    const previousEndsAt = previous ? asInstant(previous[field]) : null
    const nextEndsAt = asInstant(next[field])
    if (sameInstant(previousEndsAt, nextEndsAt)) {
      continue
    }
    if (!previous && nextEndsAt == null) {
      continue
    }
    changes.push({
      field,
      previousAmount: null,
      nextAmount: null,
      previousEndsAt,
      nextEndsAt,
    })
  }

  return changes
}

export function toPublicProductPriceHistoryEntry(row: {
  uuid: string
  field: string
  previous_amount: number | string | null
  next_amount: number | string | null
  previous_ends_at: string | null
  next_ends_at: string | null
  source: string
  created_at: string
  profiles?: {
    uuid: string
    first_name: string
    last_name: string
  } | {
    uuid: string
    first_name: string
    last_name: string
  }[] | null
}): PublicProductPriceHistoryEntry {
  const field = (PRODUCT_PRICE_HISTORY_FIELDS.includes(row.field as ProductPriceHistoryField)
    ? row.field
    : 'daily_price') as ProductPriceHistoryField
  const previousAmount = asAmount(row.previous_amount)
  const nextAmount = asAmount(row.next_amount)
  const previousEndsAt = asInstant(row.previous_ends_at)
  const nextEndsAt = asInstant(row.next_ends_at)
  const actor = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles
  const name = [actor?.first_name, actor?.last_name].filter(Boolean).join(' ').trim()

  return {
    uuid: row.uuid,
    field,
    fieldLabel: PRODUCT_PRICE_HISTORY_FIELD_LABELS[field],
    previousAmount,
    nextAmount,
    previousEndsAt,
    nextEndsAt,
    direction: productPriceHistoryDirection({
      field,
      previousAmount,
      nextAmount,
      previousEndsAt,
      nextEndsAt,
    }),
    source: (['create', 'update', 'baseline'].includes(row.source)
      ? row.source
      : 'update') as ProductPriceHistorySource,
    createdAt: row.created_at,
    actor: actor
      ? { uuid: actor.uuid, name: name || 'Admin' }
      : null,
  }
}
