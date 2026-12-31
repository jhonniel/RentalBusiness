import { z } from 'zod'
import { DEFAULT_PICKUP_TIME, MAX_RENTAL_HOURS, MIN_RENTAL_HOURS, isPastBusinessDateTime, isPickupTime } from './rental-window'
import { EQUIPMENT_STATUSES, PRICE_FIELD_KEYS, PRODUCT_STATUSES } from './constants'
import { calendarDateInZone, isPastBusinessDate } from './datetime'
import { dailySaleWindowsOverlap, normalizeSaleBadgeInput, parseSaleEndsAt, snapshotDailySale, type DailySaleWindow } from './product-sale'

const money = z.coerce.number().finite().min(0, 'Amount cannot be negative.')
const optionalMoney = z.preprocess(
  value => value === '' || value === null || value === undefined ? null : value,
  money.nullable(),
)
const quantity = z.coerce.number().int().min(0, 'Quantity cannot be negative.')

export const categoryInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(80),
  slug: z.string().trim().min(1).max(80).optional(),
  description: z.string().trim().max(500).optional().or(z.literal('')),
  sortOrder: z.coerce.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
}).strict()

export const productImageUpdateSchema = z.object({
  sortOrder: z.coerce.number().int().min(0).max(9999),
  alt: z.string().trim().max(200).optional(),
}).strict()

export type ProductImageUpdateInput = z.infer<typeof productImageUpdateSchema>

function legacyDailySaleStart(endsAt: string | null) {
  if (endsAt && Date.parse(endsAt) <= Date.now()) {
    return new Date(Date.parse(endsAt) - 60_000).toISOString()
  }
  return new Date().toISOString()
}

export const productInputSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(120),
  categoryUuid: z.string().uuid('Choose a category.'),
  description: z.string().trim().max(8000).default(''),
  shortDescription: z.string().trim().max(280).default(''),
  dailyPrice: money,
  saleDailyPrice: optionalMoney.default(null),
  saleStartsAt: z.preprocess(
    value => value === '' || value === null || value === undefined ? null : value,
    z.string().trim().max(40).nullable(),
  ).default(null),
  saleEndsAt: z.preprocess(
    value => value === '' || value === null || value === undefined ? null : value,
    z.string().trim().max(40).nullable(),
  ).default(null),
  dailySales: z.array(z.object({
    uuid: z.string().uuid().optional(),
    saleDailyPrice: money,
    startsAt: z.string().trim().min(1, 'Choose when the daily sale starts.').max(40),
    endsAt: z.string().trim().min(1, 'Choose when the daily sale ends.').max(40),
    saleBadge: z.preprocess(
      value => value === '' || value === null || value === undefined ? null : value,
      z.string().trim().max(24, 'Keep the badge under 24 characters.').nullable(),
    ).optional(),
  }).strict()).max(12, 'Schedule at most 12 daily sales.').optional(),
  saleBadge: z.preprocess(
    value => value === '' || value === null || value === undefined ? null : value,
    z.string().trim().max(24, 'Keep the badge under 24 characters.').nullable(),
  ).default(null),
  saleKeepLongStayLess: z.boolean().default(true),
  saleKeepHourlyDiscount: z.boolean().default(true),
  saleHourlyPrice: optionalMoney.default(null),
  saleHourlyEndsAt: z.preprocess(
    value => value === '' || value === null || value === undefined ? null : value,
    z.string().trim().max(40).nullable(),
  ).default(null),
  weeklyPrice: optionalMoney,
  hourlyEnabled: z.boolean().default(false),
  hourlyPrice: optionalMoney,
  hourlyLateFee: money.default(0),
  hourlyDiscount: z.enum(['none', 'per_hour', 'hours']).default('none'),
  hourlyLess: money.default(0),
  hourlyLessHours: z.coerce.number().int().min(0).max(24).default(0),
  hourlyLessMinHours: z.coerce.number().int().min(1, 'Use at least 1 hour.').max(24, 'Use 24 hours or fewer.').default(1),
  monthlyPrice: optionalMoney,
  longStayLess: money.default(0),
  longStayMinDays: z.coerce.number().int().min(1, 'Use at least 1 day.').default(3),
  depositAmount: money.default(0),
  lateFee: money.default(0),
  commissionPerDay: money.default(0),
  commissionerDailyPrice: money.default(0),
  replacementValue: optionalMoney,
  hiddenPriceFields: z.array(z.enum(PRICE_FIELD_KEYS)).default([]).transform(fields => (
    PRICE_FIELD_KEYS.filter(key => fields.includes(key))
  )),
  quantity: quantity.default(0),
  reservedQuantity: quantity.default(0),
  rentedQuantity: quantity.default(0),
  damagedQuantity: quantity.default(0),
  maintenanceQuantity: quantity.default(0),
  lostQuantity: quantity.default(0),
  status: z.enum(PRODUCT_STATUSES).default('draft'),
  condition: z.string().trim().min(1).max(40).default('good'),
  specifications: z.record(z.string(), z.string()).default({}),
  includedAccessories: z.array(z.string().trim().min(1)).default([]),
  rentalRules: z.string().trim().max(4000).optional().or(z.literal('')),
  modelPath: z.string().trim().max(240).optional().or(z.literal('')),
  isFeatured: z.boolean().default(false),
}).strict().refine(data => (
  data.reservedQuantity
  + data.rentedQuantity
  + data.damagedQuantity
  + data.maintenanceQuantity
  + data.lostQuantity
) <= data.quantity, {
  message: 'Reserved, rented, damaged, maintenance, and lost units cannot exceed total quantity.',
  path: ['quantity'],
}).refine(data => !data.hourlyEnabled || (typeof data.hourlyPrice === 'number' && data.hourlyPrice > 0), {
  message: 'Enter an hourly rate above 0.',
  path: ['hourlyPrice'],
}).refine(data => data.hourlyDiscount !== 'per_hour' || data.hourlyLess > 0, {
  message: 'Enter a less per hour above 0.',
  path: ['hourlyLess'],
}).refine(data => data.hourlyDiscount !== 'hours' || data.hourlyLessHours >= 1, {
  message: 'Enter how many hours to take off.',
  path: ['hourlyLessHours'],
}).refine(data => Boolean(data.dailySales) || data.saleDailyPrice === null || Boolean(data.saleEndsAt), {
  message: 'Choose when the sale ends.',
  path: ['saleEndsAt'],
}).refine(data => Boolean(data.dailySales) || data.saleDailyPrice !== null || data.saleEndsAt === null, {
  message: 'Enter a sale price lower than the daily price.',
  path: ['saleDailyPrice'],
}).refine(data => Boolean(data.dailySales) || data.saleDailyPrice === null || data.saleDailyPrice < data.dailyPrice, {
  message: 'Sale price must be lower than the daily price.',
  path: ['saleDailyPrice'],
}).refine(data => Boolean(data.dailySales) || data.saleEndsAt === null || parseSaleEndsAt(data.saleEndsAt) !== null, {
  message: 'Choose a valid sale end date and time.',
  path: ['saleEndsAt'],
}).refine(data => Boolean(data.dailySales) || data.saleStartsAt === null || parseSaleEndsAt(data.saleStartsAt) !== null, {
  message: 'Choose a valid sale start date and time.',
  path: ['saleStartsAt'],
}).refine((data) => {
  if (!data.dailySales) {
    return true
  }
  return data.dailySales.every(sale => sale.saleDailyPrice < data.dailyPrice)
}, {
  message: 'Sale price must be lower than the daily price.',
  path: ['dailySales'],
}).refine((data) => {
  if (!data.dailySales) {
    return true
  }
  return data.dailySales.every(sale => parseSaleEndsAt(sale.startsAt) && parseSaleEndsAt(sale.endsAt))
}, {
  message: 'Choose a valid daily sale start and end.',
  path: ['dailySales'],
}).refine((data) => {
  if (!data.dailySales) {
    return true
  }
  return data.dailySales.every((sale) => {
    const starts = parseSaleEndsAt(sale.startsAt)
    const ends = parseSaleEndsAt(sale.endsAt)
    return Boolean(starts && ends && Date.parse(ends) > Date.parse(starts))
  })
}, {
  message: 'Daily sale end must be after the start.',
  path: ['dailySales'],
}).refine((data) => {
  if (!data.dailySales || data.dailySales.length < 2) {
    return true
  }
  const windows = data.dailySales.map(sale => ({
    saleDailyPrice: sale.saleDailyPrice,
    startsAt: parseSaleEndsAt(sale.startsAt) || '',
    endsAt: parseSaleEndsAt(sale.endsAt) || '',
  }))
  return windows.every((sale, index) => windows.every((other, otherIndex) => (
    index >= otherIndex || !dailySaleWindowsOverlap(sale, other)
  )))
}, {
  message: 'Daily sales cannot overlap, and a sale cannot start at the end of another sale. Leave a gap between them.',
  path: ['dailySales'],
}).refine(data => data.saleHourlyPrice === null || Boolean(data.saleHourlyEndsAt), {
  message: 'Choose when the hourly sale ends.',
  path: ['saleHourlyEndsAt'],
}).refine(data => data.saleHourlyPrice !== null || data.saleHourlyEndsAt === null, {
  message: 'Enter an hourly sale price lower than the hourly rate.',
  path: ['saleHourlyPrice'],
}).refine(data => data.saleHourlyPrice === null || data.hourlyEnabled, {
  message: 'Turn on hourly rental before setting an hourly sale price.',
  path: ['saleHourlyPrice'],
}).refine(data => data.saleHourlyPrice === null || (typeof data.hourlyPrice === 'number' && data.saleHourlyPrice < data.hourlyPrice), {
  message: 'Hourly sale price must be lower than the hourly rate.',
  path: ['saleHourlyPrice'],
}).refine(data => data.saleHourlyEndsAt === null || parseSaleEndsAt(data.saleHourlyEndsAt) !== null, {
  message: 'Choose a valid hourly sale end date and time.',
  path: ['saleHourlyEndsAt'],
}).transform((data) => {
  const dailySales: Array<DailySaleWindow & { uuid?: string }> = data.dailySales
    ? data.dailySales.map(sale => ({
        uuid: sale.uuid,
        saleDailyPrice: sale.saleDailyPrice,
        startsAt: parseSaleEndsAt(sale.startsAt) || '',
        endsAt: parseSaleEndsAt(sale.endsAt) || '',
        saleBadge: normalizeSaleBadgeInput(sale.saleBadge),
      }))
    : data.saleDailyPrice === null
      ? []
      : [{
          saleDailyPrice: data.saleDailyPrice,
          startsAt: parseSaleEndsAt(data.saleStartsAt) || legacyDailySaleStart(parseSaleEndsAt(data.saleEndsAt)),
          endsAt: parseSaleEndsAt(data.saleEndsAt) || '',
          saleBadge: normalizeSaleBadgeInput(data.saleBadge),
        }]
  const snapshot = snapshotDailySale(dailySales, data.dailyPrice)
  return {
    ...data,
    dailySales,
    saleDailyPrice: snapshot?.saleDailyPrice ?? null,
    saleStartsAt: snapshot?.startsAt ?? null,
    saleEndsAt: snapshot?.endsAt ?? null,
    saleBadge: data.saleBadge ? data.saleBadge.trim() || null : null,
    saleHourlyPrice: data.saleHourlyPrice,
    saleHourlyEndsAt: data.saleHourlyPrice === null ? null : parseSaleEndsAt(data.saleHourlyEndsAt),
  }
})

export const productListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(PRODUCT_STATUSES).optional(),
  categoryUuid: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

export const equipmentInputSchema = z.object({
  assetCode: z.string().trim().min(1, 'Asset code is required.').max(40),
  serialNumber: z.string().trim().max(80).optional().or(z.literal('')),
  condition: z.string().trim().min(1).max(40).default('good'),
  status: z.enum(EQUIPMENT_STATUSES).default('available'),
  purchaseCost: optionalMoney,
  purchaseDate: z.string().date().optional().or(z.literal('')),
  replacementValue: optionalMoney,
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
}).strict()

export const inventoryListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  status: z.enum(EQUIPMENT_STATUSES).optional(),
  productUuid: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
}).strict()

const booleanQuery = z.preprocess((value) => {
  if (value === true || value === 'true' || value === '1') {
    return true
  }
  if (value === false || value === 'false' || value === '0' || value === undefined || value === '') {
    return undefined
  }
  return value
}, z.boolean().optional())

export const publicProductListQuerySchema = z.object({
  search: z.string().trim().max(80).optional(),
  categorySlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid category.').optional(),
  categoryUuid: z.string().uuid().optional(),
  featured: booleanQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(24).default(12),
}).strict()

export const productIdentifierSchema = z.string().trim().min(1).max(80)

export const availabilityQuerySchema = z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  startsOn: z.string().date('Choose a start date.'),
  endsOn: z.string().date('Choose a return date.'),
  pickupTime: z.string().trim().default(DEFAULT_PICKUP_TIME).refine(isPickupTime, {
    message: 'Choose a pickup time.',
  }),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1.').max(99).default(1),
  hours: z.preprocess(
    value => value === '' || value === null || value === undefined ? undefined : value,
    z.coerce.number().int().min(MIN_RENTAL_HOURS, 'Choose at least 1 hour.').max(MAX_RENTAL_HOURS, 'Hourly rental can be at most 24 hours.').optional(),
  ),
  host: z.string().trim().max(40).optional().or(z.literal('')),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}).refine(data => data.startsOn <= data.endsOn, {
  message: 'Return date must be on or after the pickup date.',
  path: ['endsOn'],
}).refine(data => !isPastBusinessDate(data.startsOn, calendarDateInZone()), {
  message: 'Choose today or a future date.',
  path: ['startsOn'],
}).refine(data => !isPastBusinessDateTime(data.startsOn, data.pickupTime), {
  message: 'Choose a later pickup time.',
  path: ['pickupTime'],
})

export const availabilityHoldsQuerySchema = z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}).refine(data => !data.from || !data.to || data.from <= data.to, {
  message: 'End date must be on or after the start date.',
  path: ['to'],
})

export const availabilityCalendarQuerySchema = z.object({
  productUuid: z.string().uuid().optional(),
  productSlug: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, 'Choose a valid product.').optional(),
  quantity: z.coerce.number().int().min(1, 'Quantity must be at least 1.').max(99).default(1),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  host: z.string().trim().max(40).optional().or(z.literal('')),
}).strict().refine(data => Boolean(data.productUuid || data.productSlug), {
  message: 'Choose a product.',
  path: ['productUuid'],
}).refine(data => !data.from || !data.to || data.from <= data.to, {
  message: 'End date must be on or after the start date.',
  path: ['to'],
})

export const blockedDateInputSchema = z.object({
  startsOn: z.string().date('Choose a start date.'),
  endsOn: z.string().date('Choose an end date.'),
  reason: z.string().trim().max(200).optional().or(z.literal('')),
}).strict().refine(data => data.startsOn <= data.endsOn, {
  message: 'End date must be on or after the start date.',
  path: ['endsOn'],
}).refine(data => !isPastBusinessDate(data.startsOn, calendarDateInZone()), {
  message: 'Choose today or a future date.',
  path: ['startsOn'],
})

export type CategoryInput = z.infer<typeof categoryInputSchema>
export type ProductInput = z.infer<typeof productInputSchema>
export type EquipmentInput = z.infer<typeof equipmentInputSchema>
export type BlockedDateInput = z.infer<typeof blockedDateInputSchema>
