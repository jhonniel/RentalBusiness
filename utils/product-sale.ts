/** Equipment sale: a lower daily or hourly price that ends at its own set time, then the real price returns. */

/** Default storefront badge when the product has no custom sale_badge. */
export const DEFAULT_SALE_BADGE = 'Sale'

/** Display label for the catalog badge (never empty). */
export function normalizeSaleBadge(value: string | null | undefined) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed || DEFAULT_SALE_BADGE
}

/** Value stored in the database: trimmed text, or null for the default. */
export function normalizeSaleBadgeInput(value: string | null | undefined) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed || null
}

export function productSaleActive(
  dailyPrice: number,
  saleDailyPrice: number | null | undefined,
  saleEndsAt: string | null | undefined,
  now = Date.now(),
) {
  if (saleDailyPrice === null || saleDailyPrice === undefined || !saleEndsAt) {
    return false
  }
  const sale = Number(saleDailyPrice)
  const ends = Date.parse(saleEndsAt)
  return Number.isFinite(sale)
    && Number.isFinite(ends)
    && ends > now
    && sale >= 0
    && sale < Number(dailyPrice)
}

export function chargedDailyPriceFromRow(product: {
  daily_price: number | string
  sale_daily_price?: number | string | null
  sale_ends_at?: string | null
}, now = Date.now()) {
  return effectiveProductDailyPrice(
    Number(product.daily_price),
    product.sale_daily_price === null || product.sale_daily_price === undefined
      ? null
      : Number(product.sale_daily_price),
    product.sale_ends_at ?? null,
    now,
  )
}

type SaleDiscountRow = {
  daily_price: number | string
  sale_daily_price?: number | string | null
  sale_ends_at?: string | null
  sale_keep_long_stay_less?: boolean | null
  sale_keep_hourly_discount?: boolean | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
  hourly_price?: number | string | null
  long_stay_less?: number | string | null
  hourly_discount?: string | null
}

function saleIsOn(product: SaleDiscountRow, now = Date.now()) {
  return productSaleActive(
    Number(product.daily_price),
    product.sale_daily_price === null || product.sale_daily_price === undefined
      ? null
      : Number(product.sale_daily_price),
    product.sale_ends_at ?? null,
    now,
  )
}

/** While a sale is on, Less per day applies only when the admin left that option on. */
export function chargedLongStayLessFromRow(product: SaleDiscountRow, now = Date.now()) {
  if (saleIsOn(product, now) && product.sale_keep_long_stay_less === false) {
    return 0
  }
  return Number(product.long_stay_less ?? 0)
}

function hourlySaleIsOn(product: SaleDiscountRow, now = Date.now()) {
  return productHourlySaleActive(
    product.hourly_price === null || product.hourly_price === undefined ? null : Number(product.hourly_price),
    product.sale_hourly_price === null || product.sale_hourly_price === undefined
      ? null
      : Number(product.sale_hourly_price),
    product.sale_hourly_ends_at ?? null,
    now,
  )
}

/** While an hourly sale is on, the hourly discount applies only when the admin left that option on. */
export function chargedHourlyDiscountFromRow(product: SaleDiscountRow, now = Date.now()) {
  if (hourlySaleIsOn(product, now) && product.sale_keep_hourly_discount === false) {
    return 'none' as const
  }
  return product.hourly_discount === 'per_hour' || product.hourly_discount === 'hours'
    ? product.hourly_discount
    : 'none' as const
}

export function productHourlySaleActive(
  hourlyPrice: number | null | undefined,
  saleHourlyPrice: number | null | undefined,
  saleHourlyEndsAt: string | null | undefined,
  now = Date.now(),
) {
  if (hourlyPrice === null || hourlyPrice === undefined) {
    return false
  }
  return productSaleActive(Number(hourlyPrice), saleHourlyPrice, saleHourlyEndsAt, now)
}

export function effectiveProductHourlyPrice(
  hourlyPrice: number | null | undefined,
  saleHourlyPrice: number | null | undefined,
  saleHourlyEndsAt: string | null | undefined,
  now = Date.now(),
) {
  if (hourlyPrice === null || hourlyPrice === undefined) {
    return null
  }
  return productHourlySaleActive(hourlyPrice, saleHourlyPrice, saleHourlyEndsAt, now)
    ? Number(saleHourlyPrice)
    : Number(hourlyPrice)
}

export function chargedHourlyPriceFromRow(product: {
  hourly_price?: number | string | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
}, now = Date.now()) {
  const hourly = product.hourly_price === null || product.hourly_price === undefined
    ? 0
    : Number(product.hourly_price)
  return effectiveProductHourlyPrice(
    hourly,
    product.sale_hourly_price === null || product.sale_hourly_price === undefined
      ? null
      : Number(product.sale_hourly_price),
    product.sale_hourly_ends_at ?? null,
    now,
  ) ?? hourly
}

export function effectiveProductDailyPrice(
  dailyPrice: number,
  saleDailyPrice: number | null | undefined,
  saleEndsAt: string | null | undefined,
  now = Date.now(),
) {
  return productSaleActive(dailyPrice, saleDailyPrice, saleEndsAt, now)
    ? Number(saleDailyPrice)
    : Number(dailyPrice)
}

/** `datetime-local` value read as Asia/Manila, stored as UTC ISO. */
export function manilaLocalToUtcIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2})?$/.exec(value.trim())
  if (!match) {
    return null
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4])
  const minute = Number(match[5])
  const utc = Date.UTC(year, month - 1, day, hour - 8, minute)
  const date = new Date(utc)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** UTC ISO shown back in the admin form as an Asia/Manila `datetime-local` value. */
export function utcIsoToManilaLocal(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

export function parseSaleEndsAt(value: string | null | undefined) {
  const trimmed = String(value ?? '').trim()
  if (!trimmed) {
    return null
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(trimmed) && !/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return manilaLocalToUtcIso(trimmed)
  }
  const parsed = Date.parse(trimmed)
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null
}
