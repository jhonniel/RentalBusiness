import { calendarDateInZone } from './datetime'
import { addCalendarDays } from './expense'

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

export interface DailySaleWindow {
  uuid?: string
  saleDailyPrice: number
  startsAt: string
  endsAt: string
  saleBadge?: string | null
}

export function productSaleActive(
  dailyPrice: number,
  saleDailyPrice: number | null | undefined,
  saleEndsAt: string | null | undefined,
  now = Date.now(),
  saleStartsAt?: string | null,
) {
  if (saleDailyPrice === null || saleDailyPrice === undefined || !saleEndsAt) {
    return false
  }
  const sale = Number(saleDailyPrice)
  const ends = Date.parse(saleEndsAt)
  const starts = saleStartsAt ? Date.parse(saleStartsAt) : Number.NEGATIVE_INFINITY
  return Number.isFinite(sale)
    && Number.isFinite(ends)
    && (saleStartsAt ? Number.isFinite(starts) : true)
    && starts <= now
    && ends > now
    && sale >= 0
    && sale < Number(dailyPrice)
}

export function pickActiveDailySale(
  sales: DailySaleWindow[] | null | undefined,
  dailyPrice: number,
  now = Date.now(),
) {
  const active = (sales ?? []).filter(sale => productSaleActive(
    dailyPrice,
    sale.saleDailyPrice,
    sale.endsAt,
    now,
    sale.startsAt,
  ))
  if (!active.length) {
    return null
  }
  return active.reduce((best, sale) => (
    sale.saleDailyPrice < best.saleDailyPrice ? sale : best
  ))
}

/** True when two daily sales overlap or one starts at the same time the other ends. */
export function dailySaleWindowsOverlap(left: DailySaleWindow, right: DailySaleWindow) {
  const leftStart = Date.parse(left.startsAt)
  const leftEnd = Date.parse(left.endsAt)
  const rightStart = Date.parse(right.startsAt)
  const rightEnd = Date.parse(right.endsAt)
  if (![leftStart, leftEnd, rightStart, rightEnd].every(Number.isFinite)) {
    return false
  }
  return leftStart <= rightEnd && rightStart <= leftEnd
}

function dailySaleInstant(value: string) {
  return parseSaleEndsAt(value)
}

function sameDailySaleMinute(left: string, right: string) {
  const leftIso = dailySaleInstant(left)
  const rightIso = dailySaleInstant(right)
  return Boolean(leftIso && rightIso && utcIsoToManilaLocal(leftIso) === utcIsoToManilaLocal(rightIso))
}

function dailySaleMinutePassed(startsAt: string, now: number) {
  const start = dailySaleInstant(startsAt)
  return Boolean(start && utcIsoToManilaLocal(start) < utcIsoToManilaLocal(new Date(now).toISOString()))
}

function dailySaleWindowRunning(sale: Pick<DailySaleWindow, 'startsAt' | 'endsAt'>, now: number) {
  const starts = Date.parse(dailySaleInstant(sale.startsAt) || '')
  const ends = Date.parse(dailySaleInstant(sale.endsAt) || '')
  return Number.isFinite(starts) && Number.isFinite(ends) && starts <= now && ends > now
}

function dailySaleCoversDay(sale: Pick<DailySaleWindow, 'startsAt' | 'endsAt'>, day: string) {
  const startsAt = dailySaleInstant(sale.startsAt)
  const endsAt = dailySaleInstant(sale.endsAt)
  if (!startsAt || !endsAt) {
    return false
  }
  return saleDatesForWindows({
    from: day,
    to: day,
    windows: [{ startsAt, endsAt }],
  }).includes(day)
}

function keptDailySaleStart(
  sale: Pick<DailySaleWindow, 'uuid' | 'startsAt'>,
  existing: Array<Pick<DailySaleWindow, 'uuid' | 'startsAt'>>,
) {
  return existing.some(row => (
    sameDailySaleMinute(sale.startsAt, row.startsAt)
    && (!sale.uuid || !row.uuid || row.uuid === sale.uuid)
  ))
}

/**
 * New or changed daily sale starts must be now or later, and cannot fall on a day
 * that already has another daily sale running. An unchanged saved start may stay.
 */
export function dailySaleStartError(
  sales: Array<Pick<DailySaleWindow, 'uuid' | 'startsAt' | 'endsAt'>>,
  existing: Array<Pick<DailySaleWindow, 'uuid' | 'startsAt'>> = [],
  now = Date.now(),
) {
  for (const sale of sales) {
    if (keptDailySaleStart(sale, existing)) {
      continue
    }
    if (dailySaleMinutePassed(sale.startsAt, now)) {
      return 'Choose a daily sale start that has not passed.'
    }
    const start = dailySaleInstant(sale.startsAt)
    if (!start) {
      continue
    }
    const day = calendarDateInZone(start)
    const blocked = sales.some(other => (
      other !== sale
      && dailySaleWindowRunning(other, now)
      && dailySaleCoversDay(other, day)
    ))
    if (blocked) {
      return 'A daily sale cannot start on a day that already has a daily sale running.'
    }
  }
  return null
}

/** Earliest Asia/Manila `datetime-local` a new daily sale may start. */
export function earliestNewDailySaleStartLocal(
  sales: Array<Pick<DailySaleWindow, 'startsAt' | 'endsAt'>>,
  now = Date.now(),
) {
  let min = utcIsoToManilaLocal(new Date(now).toISOString())
  const today = calendarDateInZone(new Date(now))
  const running = sales.filter(sale => dailySaleWindowRunning(sale, now)).flatMap((sale) => {
    const startsAt = dailySaleInstant(sale.startsAt)
    const endsAt = dailySaleInstant(sale.endsAt)
    return startsAt && endsAt ? [{ startsAt, endsAt }] : []
  })
  const last = saleDatesForWindows({
    from: today,
    to: '9999-12-31',
    windows: running,
  }).at(-1)
  if (last) {
    const next = `${addCalendarDays(last, 1)}T00:00`
    if (next > min) {
      min = next
    }
  }
  return min
}

export function snapshotDailySale(
  sales: DailySaleWindow[],
  dailyPrice: number,
  now = Date.now(),
) {
  const active = pickActiveDailySale(sales, dailyPrice, now)
  if (active) {
    return active
  }
  const upcoming = sales
    .filter(sale => Date.parse(sale.startsAt) > now && sale.saleDailyPrice < dailyPrice)
    .sort((left, right) => Date.parse(left.startsAt) - Date.parse(right.startsAt))
  if (upcoming[0]) {
    return upcoming[0]
  }
  const ended = sales
    .filter(sale => Date.parse(sale.endsAt) <= now)
    .sort((left, right) => Date.parse(right.endsAt) - Date.parse(left.endsAt))
  return ended[0] ?? null
}

export function chargedDailyPriceFromRow(product: {
  daily_price: number | string
  sale_daily_price?: number | string | null
  sale_starts_at?: string | null
  sale_ends_at?: string | null
  daily_sales?: Array<{
    sale_daily_price?: number | string | null
    starts_at?: string | null
    ends_at?: string | null
    saleDailyPrice?: number
    startsAt?: string
    endsAt?: string
  }> | null
}, now = Date.now()) {
  const scheduled = (product.daily_sales ?? []).map(sale => ({
    saleDailyPrice: Number(sale.saleDailyPrice ?? sale.sale_daily_price),
    startsAt: String(sale.startsAt ?? sale.starts_at ?? ''),
    endsAt: String(sale.endsAt ?? sale.ends_at ?? ''),
  }))
  if (scheduled.length) {
    const active = pickActiveDailySale(scheduled, Number(product.daily_price), now)
    return active ? active.saleDailyPrice : Number(product.daily_price)
  }
  return effectiveProductDailyPrice(
    Number(product.daily_price),
    product.sale_daily_price === null || product.sale_daily_price === undefined
      ? null
      : Number(product.sale_daily_price),
    product.sale_ends_at ?? null,
    now,
    product.sale_starts_at ?? null,
  )
}

type SaleDiscountRow = {
  daily_price: number | string
  sale_daily_price?: number | string | null
  sale_starts_at?: string | null
  sale_ends_at?: string | null
  daily_sales?: Array<{
    sale_daily_price?: number | string | null
    starts_at?: string | null
    ends_at?: string | null
    saleDailyPrice?: number
    startsAt?: string
    endsAt?: string
  }> | null
  sale_keep_long_stay_less?: boolean | null
  sale_keep_hourly_discount?: boolean | null
  sale_hourly_price?: number | string | null
  sale_hourly_ends_at?: string | null
  hourly_price?: number | string | null
  long_stay_less?: number | string | null
  hourly_discount?: string | null
}

function saleIsOn(product: SaleDiscountRow, now = Date.now()) {
  const scheduled = (product.daily_sales ?? []).map(sale => ({
    saleDailyPrice: Number(sale.saleDailyPrice ?? sale.sale_daily_price),
    startsAt: String(sale.startsAt ?? sale.starts_at ?? ''),
    endsAt: String(sale.endsAt ?? sale.ends_at ?? ''),
  }))
  if (scheduled.length) {
    return Boolean(pickActiveDailySale(scheduled, Number(product.daily_price), now))
  }
  return productSaleActive(
    Number(product.daily_price),
    product.sale_daily_price === null || product.sale_daily_price === undefined
      ? null
      : Number(product.sale_daily_price),
    product.sale_ends_at ?? null,
    now,
    product.sale_starts_at ?? null,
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
  saleStartsAt?: string | null,
) {
  return productSaleActive(dailyPrice, saleDailyPrice, saleEndsAt, now, saleStartsAt)
    ? Number(saleDailyPrice)
    : Number(dailyPrice)
}

/** Asia/Manila calendar days in `from`–`to` while a sale is still on for part of that day. */
export function saleDatesInWindow(input: {
  from: string
  to: string
  saleEndsAt: string | null | undefined
  saleActive: boolean
  saleStartsAt?: string | null
}): string[] {
  if (!input.saleActive || !input.saleEndsAt) {
    return []
  }
  return saleDatesForWindows({
    from: input.from,
    to: input.to,
    windows: [{
      saleDailyPrice: 0,
      startsAt: input.saleStartsAt || new Date(0).toISOString(),
      endsAt: input.saleEndsAt,
    }],
  })
}

/** Asia/Manila days covered by any scheduled sale window. */
export function saleDatesForWindows(input: {
  from: string
  to: string
  windows: Array<{ startsAt: string, endsAt: string }>
}): string[] {
  const dates = new Set<string>()
  for (const window of input.windows) {
    const starts = Date.parse(window.startsAt)
    const ends = Date.parse(window.endsAt)
    if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) {
      continue
    }
    const first = calendarDateInZone(new Date(starts))
    const last = calendarDateInZone(new Date(ends - 1))
    let cursor = first < input.from ? input.from : first
    const end = last < input.to ? last : input.to
    while (cursor && cursor <= end) {
      dates.add(cursor)
      cursor = addCalendarDays(cursor, 1)
      if (dates.size > 366) {
        break
      }
    }
  }
  return [...dates].sort()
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
