import { describe, expect, it } from 'vitest'
import {
  chargedHourlyDiscountFromRow,
  chargedHourlyPriceFromRow,
  chargedLongStayLessFromRow,
  DEFAULT_SALE_BADGE,
  effectiveProductDailyPrice,
  effectiveProductHourlyPrice,
  manilaLocalToUtcIso,
  normalizeSaleBadge,
  normalizeSaleBadgeInput,
  dailySaleStartError,
  earliestNewDailySaleStartLocal,
  parseSaleEndsAt,
  pickActiveDailySale,
  productHourlySaleActive,
  productSaleActive,
  saleDatesForWindows,
  saleDatesInWindow,
  utcIsoToManilaLocal,
} from '../../utils/product-sale'
import { toCatalogProduct, toPublicProduct } from '../../utils/catalog'
import { productInputSchema } from '../../utils/product-validation'

describe('equipment sale price', () => {
  const ends = '2026-12-31T10:00:00.000Z'
  const during = Date.parse('2026-12-30T10:00:00.000Z')
  const after = Date.parse('2026-12-31T10:00:00.000Z')

  it('normalizes the storefront sale badge label', () => {
    expect(normalizeSaleBadge(null)).toBe(DEFAULT_SALE_BADGE)
    expect(normalizeSaleBadge('')).toBe(DEFAULT_SALE_BADGE)
    expect(normalizeSaleBadge('  Promo  ')).toBe('Promo')
    expect(normalizeSaleBadgeInput('')).toBeNull()
    expect(normalizeSaleBadgeInput(' Hot ')).toBe('Hot')
    expect(productInputSchema.parse({
      name: 'Kit',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      saleBadge: '20% off',
      weeklyPrice: 17500,
      depositAmount: 0,
      lateFee: 0,
      commissionPerDay: 0,
      quantity: 1,
      status: 'active',
      condition: 'good',
    }).saleBadge).toBe('20% off')
  })

  it('uses the sale price until the end time, then the real daily price', () => {
    expect(productSaleActive(2500, 1999, ends, during)).toBe(true)
    expect(effectiveProductDailyPrice(2500, 1999, ends, during)).toBe(1999)
    expect(productSaleActive(2500, 1999, ends, after)).toBe(false)
    expect(effectiveProductDailyPrice(2500, 1999, ends, after)).toBe(2500)
  })

  it('waits for the daily sale start, then charges that sale until it ends', () => {
    const starts = '2026-12-30T02:00:00.000Z'
    expect(productSaleActive(2500, 1999, ends, Date.parse('2026-12-30T01:00:00.000Z'), starts)).toBe(false)
    expect(productSaleActive(2500, 1999, ends, during, starts)).toBe(true)
    expect(pickActiveDailySale([
      { saleDailyPrice: 1899, startsAt: '2026-12-20T00:00:00.000Z', endsAt: '2026-12-22T00:00:00.000Z' },
      { saleDailyPrice: 1799, startsAt: starts, endsAt: ends },
    ], 2500, during)?.saleDailyPrice).toBe(1799)
  })

  it('lists Asia/Manila days for each scheduled daily sale window', () => {
    expect(saleDatesForWindows({
      from: '2026-12-23',
      to: '2026-12-31',
      windows: [
        { startsAt: '2026-12-24T16:00:00.000Z', endsAt: '2026-12-26T02:00:00.000Z' },
        { startsAt: '2026-12-28T00:00:00.000Z', endsAt: '2026-12-29T16:00:00.000Z' },
      ],
    })).toEqual(['2026-12-25', '2026-12-26', '2026-12-28', '2026-12-29'])
  })

  it('lists Asia/Manila days a sale still covers in a date window', () => {
    expect(saleDatesInWindow({
      from: '2026-12-23',
      to: '2026-12-31',
      saleEndsAt: '2026-12-25T02:00:00.000Z',
      saleActive: true,
    })).toEqual(['2026-12-23', '2026-12-24', '2026-12-25'])
    expect(saleDatesInWindow({
      from: '2026-12-23',
      to: '2026-12-31',
      saleEndsAt: '2026-12-25T16:00:00.000Z',
      saleActive: true,
    })).toEqual(['2026-12-23', '2026-12-24', '2026-12-25'])
    expect(saleDatesInWindow({
      from: '2026-12-23',
      to: '2026-12-31',
      saleEndsAt: '2026-12-25T02:00:00.000Z',
      saleActive: false,
    })).toEqual([])
  })

  it('ignores a sale that is not lower than the real price', () => {
    expect(productSaleActive(2500, 2500, ends, during)).toBe(false)
    expect(productSaleActive(2500, 2600, ends, during)).toBe(false)
    expect(effectiveProductDailyPrice(2500, null, ends, during)).toBe(2500)
  })

  it('reads an Asia/Manila datetime-local value as UTC', () => {
    expect(manilaLocalToUtcIso('2026-12-12T18:00')).toBe('2026-12-12T10:00:00.000Z')
    expect(parseSaleEndsAt('2026-12-12T18:00')).toBe('2026-12-12T10:00:00.000Z')
    expect(utcIsoToManilaLocal('2026-12-12T10:00:00.000Z')).toBe('2026-12-12T18:00')
  })

  it('shows the sale price on the public catalog and keeps the real price for the strike-through', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_daily_price: 1999,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      sale_badge: 'Promo',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.dailyPrice).toBe(1999)
    expect(catalog.originalDailyPrice).toBe(2500)
    expect(catalog.onSale).toBe(true)
    expect(catalog.saleBadge).toBe('Promo')
    expect(catalog.saleEndsAt).toBe('2099-01-01T00:00:00.000Z')
    expect(catalog.weeklyPrice).toBe(13993)
    expect(catalog.originalWeeklyPrice).toBe(17500)

    const admin = toPublicProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_daily_price: 1999,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')
    expect(admin.dailyPrice).toBe(2500)
    expect(admin.saleDailyPrice).toBe(1999)
    expect(admin.effectiveDailyPrice).toBe(1999)
    expect(admin.saleActive).toBe(true)
    expect(admin.weeklyPrice).toBe(17500)
    expect(admin.effectiveWeeklyPrice).toBe(13993)
  })

  it('returns the real daily price on the catalog after the sale ends', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_daily_price: 1999,
      sale_ends_at: '2020-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.dailyPrice).toBe(2500)
    expect(catalog.onSale).toBe(false)
    expect(catalog.originalDailyPrice).toBeNull()
    expect(catalog.weeklyPrice).toBe(17500)
    expect(catalog.originalWeeklyPrice).toBeNull()
  })

  it('keeps sale amounts off the catalog when the daily price is hidden', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      hidden_price_fields: ['daily'],
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_daily_price: 1999,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.dailyPrice).toBeNull()
    expect(catalog.onSale).toBe(false)
    expect(catalog.originalDailyPrice).toBeNull()
    expect(catalog.saleEndsAt).toBeNull()
  })

  it('accepts more than one daily sale with its own start and end', () => {
    const parsed = productInputSchema.parse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      dailySales: [
        { saleDailyPrice: 1999, startsAt: '2026-12-24T08:00', endsAt: '2026-12-26T18:00', saleBadge: 'Promo' },
        { saleDailyPrice: 1899, startsAt: '2026-12-28T08:00', endsAt: '2026-12-30T18:00', saleBadge: 'Hot' },
      ],
    })
    expect(parsed.dailySales).toHaveLength(2)
    expect(parsed.dailySales[0]?.startsAt).toBe('2026-12-24T00:00:00.000Z')
    expect(parsed.dailySales[1]?.saleDailyPrice).toBe(1899)
    expect(parsed.dailySales[0]?.saleBadge).toBe('Promo')
    expect(parsed.dailySales[1]?.saleBadge).toBe('Hot')
  })

  it('shows the active daily sale badge on the catalog', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_badge: 'Sale',
      daily_sales: [
        {
          uuid: '33333333-3333-4333-8333-333333333333',
          sale_daily_price: 1999,
          starts_at: '2020-01-01T00:00:00.000Z',
          ends_at: '2099-01-01T00:00:00.000Z',
          sale_badge: 'Hot',
        },
      ],
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.onSale).toBe(true)
    expect(catalog.saleBadge).toBe('Hot')
  })

  it('rejects overlapping daily sales', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      dailySales: [
        { saleDailyPrice: 1999, startsAt: '2026-12-24T08:00', endsAt: '2026-12-26T18:00' },
        { saleDailyPrice: 1899, startsAt: '2026-12-26T12:00', endsAt: '2026-12-28T18:00' },
      ],
    }).success).toBe(false)
  })

  it('rejects a new daily sale start in the past and on a day that already has a sale running', () => {
    const now = Date.parse('2026-12-24T08:00:00.000Z')
    const running = {
      uuid: '11111111-1111-4111-8111-111111111111',
      saleDailyPrice: 1999,
      startsAt: '2026-12-21T10:04:00.000Z',
      endsAt: '2026-12-25T02:00:00.000Z',
    }

    expect(dailySaleStartError([
      running,
      { saleDailyPrice: 1899, startsAt: '2026-12-23T08:00', endsAt: '2026-12-28T18:00' },
    ], [running], now)).toBe('Choose a daily sale start that has not passed.')

    expect(dailySaleStartError([
      running,
      { saleDailyPrice: 1899, startsAt: '2026-12-24T16:00', endsAt: '2026-12-28T18:00' },
    ], [running], now)).toBe('A daily sale cannot start on a day that already has a daily sale running.')

    expect(dailySaleStartError([
      running,
      { saleDailyPrice: 1899, startsAt: '2026-12-25T10:01', endsAt: '2026-12-28T18:00' },
    ], [running], now)).toBe('A daily sale cannot start on a day that already has a daily sale running.')

    expect(dailySaleStartError([
      running,
      { saleDailyPrice: 1899, startsAt: '2026-12-26T00:00', endsAt: '2026-12-28T18:00' },
    ], [running], now)).toBeNull()

    expect(dailySaleStartError([running], [running], now)).toBeNull()
    expect(dailySaleStartError(
      [{ saleDailyPrice: 1999, startsAt: '2026-12-21T18:04', endsAt: '2026-12-25T10:00' }],
      [{ startsAt: '2026-12-21T10:04:00+00:00' }],
      now,
    )).toBeNull()
    expect(earliestNewDailySaleStartLocal([running], now)).toBe('2026-12-26T00:00')
  })

  it('rejects a daily sale that starts when another daily sale ends', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      dailySales: [
        { saleDailyPrice: 1999, startsAt: '2026-12-24T08:00', endsAt: '2026-12-26T18:00' },
        { saleDailyPrice: 1899, startsAt: '2026-12-26T18:00', endsAt: '2026-12-28T18:00' },
      ],
    }).success).toBe(false)
  })

  it('accepts a lower sale price with an end time and stores that time in UTC', () => {
    const parsed = productInputSchema.parse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      saleDailyPrice: '1999',
      saleEndsAt: '2026-12-12T18:00',
    })
    expect(parsed.saleDailyPrice).toBe(1999)
    expect(parsed.saleEndsAt).toBe('2026-12-12T10:00:00.000Z')
  })

  it('rejects a sale price that is not lower than the daily price', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      saleDailyPrice: 2500,
      saleEndsAt: '2026-12-12T18:00',
    }).success).toBe(false)
  })

  it('keeps Less per day during a daily sale unless the admin turns it off', () => {
    const onSale = {
      daily_price: 2500,
      sale_daily_price: 1999,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      long_stay_less: 100,
      hourly_discount: 'per_hour',
      sale_keep_long_stay_less: true,
      sale_keep_hourly_discount: false,
    }
    expect(chargedLongStayLessFromRow(onSale)).toBe(100)
    expect(chargedHourlyDiscountFromRow(onSale)).toBe('per_hour')
    expect(chargedLongStayLessFromRow({ ...onSale, sale_keep_long_stay_less: false })).toBe(0)
    expect(chargedLongStayLessFromRow({
      ...onSale,
      sale_ends_at: '2020-01-01T00:00:00.000Z',
      sale_keep_long_stay_less: false,
    })).toBe(100)
  })

  it('keeps the hourly discount during an hourly sale unless the admin turns it off', () => {
    const onHourlySale = {
      daily_price: 2500,
      hourly_price: 400,
      sale_hourly_price: 300,
      sale_hourly_ends_at: '2099-01-01T00:00:00.000Z',
      hourly_discount: 'per_hour',
      sale_keep_hourly_discount: true,
    }
    expect(chargedHourlyDiscountFromRow(onHourlySale)).toBe('per_hour')
    expect(chargedHourlyDiscountFromRow({ ...onHourlySale, sale_keep_hourly_discount: false })).toBe('none')
    expect(chargedHourlyDiscountFromRow({
      ...onHourlySale,
      sale_hourly_ends_at: '2020-01-01T00:00:00.000Z',
      sale_keep_hourly_discount: false,
    })).toBe('per_hour')
  })

  it('uses the hourly sale price until its own end time, then the real hourly price', () => {
    expect(productHourlySaleActive(400, 300, ends, during)).toBe(true)
    expect(effectiveProductHourlyPrice(400, 300, ends, during)).toBe(300)
    expect(chargedHourlyPriceFromRow({
      hourly_price: 400,
      sale_hourly_price: 300,
      sale_hourly_ends_at: ends,
    }, during)).toBe(300)
    expect(productHourlySaleActive(400, 300, ends, after)).toBe(false)
    expect(effectiveProductHourlyPrice(400, 300, ends, after)).toBe(400)
    expect(productSaleActive(2500, 1999, ends, during)).toBe(true)
    expect(productHourlySaleActive(400, null, ends, during)).toBe(false)
  })

  it('hides the hourly discount on the catalog when the hourly sale skips it', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      hourly_enabled: true,
      hourly_price: 400,
      hourly_discount: 'per_hour',
      hourly_less: 20,
      long_stay_less: 100,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_daily_price: 1999,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      sale_hourly_price: 300,
      sale_hourly_ends_at: '2099-01-01T00:00:00.000Z',
      sale_keep_long_stay_less: false,
      sale_keep_hourly_discount: false,
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.hourlyDiscount).toBe('none')
    expect(catalog.longStayLess).toBe(0)
    expect(catalog.hourlyPrice).toBe(300)
    expect(catalog.originalHourlyPrice).toBe(400)
    expect(catalog.onHourlySale).toBe(true)
    expect(catalog.dailyPrice).toBe(1999)
    expect(catalog.onSale).toBe(true)
  })

  it('shows the hourly sale price without changing the daily sale', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      hourly_enabled: true,
      hourly_price: 400,
      hourly_discount: 'per_hour',
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_hourly_price: 300,
      sale_hourly_ends_at: '2099-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.hourlyPrice).toBe(300)
    expect(catalog.originalHourlyPrice).toBe(400)
    expect(catalog.onHourlySale).toBe(true)
    expect(catalog.saleHourlyEndsAt).toBe('2099-01-01T00:00:00.000Z')
    expect(catalog.dailyPrice).toBe(2500)
    expect(catalog.onSale).toBe(false)
    expect(catalog.hourlyDiscount).toBe('per_hour')

    const admin = toPublicProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      hourly_enabled: true,
      hourly_price: 400,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_hourly_price: 300,
      sale_hourly_ends_at: '2099-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')
    expect(admin.hourlyPrice).toBe(400)
    expect(admin.saleHourlyPrice).toBe(300)
    expect(admin.effectiveHourlyPrice).toBe(300)
    expect(admin.hourlySaleActive).toBe(true)
    expect(admin.saleActive).toBe(false)
  })

  it('returns the real hourly price on the catalog after the hourly sale ends', () => {
    const catalog = toCatalogProduct({
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 2500,
      weekly_price: 14000,
      monthly_price: null,
      hourly_enabled: true,
      hourly_price: 400,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active',
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      sale_hourly_price: 300,
      sale_hourly_ends_at: '2020-01-01T00:00:00.000Z',
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }, [], '')

    expect(catalog.hourlyPrice).toBe(400)
    expect(catalog.onHourlySale).toBe(false)
    expect(catalog.originalHourlyPrice).toBeNull()
  })

  it('accepts a lower hourly sale price with its own end time', () => {
    const parsed = productInputSchema.parse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      hourlyEnabled: true,
      hourlyPrice: 400,
      saleHourlyPrice: '300',
      saleHourlyEndsAt: '2026-12-12T18:00',
    })
    expect(parsed.saleHourlyPrice).toBe(300)
    expect(parsed.saleHourlyEndsAt).toBe('2026-12-12T10:00:00.000Z')
    expect(parsed.saleDailyPrice).toBeNull()
  })

  it('rejects an hourly sale price that is not lower than the hourly rate', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      hourlyEnabled: true,
      hourlyPrice: 400,
      saleHourlyPrice: 400,
      saleHourlyEndsAt: '2026-12-12T18:00',
    }).success).toBe(false)
  })

  it('rejects an hourly sale price without an end time', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      hourlyEnabled: true,
      hourlyPrice: 400,
      saleHourlyPrice: 300,
    }).success).toBe(false)
  })

  it('includes Less per day in the regular weekly price and in the sale weekly price while that discount still applies', () => {
    const row = {
      uuid: '22222222-2222-4222-8222-222222222222',
      slug: 'sony-a7-iv',
      sku: 'CAM-A7IV',
      name: 'Sony A7 IV',
      description: 'Full-frame body',
      short_description: 'Hybrid stills and video',
      daily_price: 1000,
      weekly_price: 14000,
      monthly_price: null,
      long_stay_less: 100,
      long_stay_min_days: 3,
      deposit_amount: 10000,
      late_fee: 500,
      replacement_value: 180000,
      quantity: 3,
      reserved_quantity: 0,
      rented_quantity: 1,
      damaged_quantity: 0,
      maintenance_quantity: 0,
      lost_quantity: 0,
      available_quantity: 2,
      status: 'active' as const,
      condition: 'excellent',
      specifications: {},
      included_accessories: [],
      rental_rules: null,
      model_path: null,
      is_featured: true,
      product_categories: {
        uuid: '11111111-1111-4111-8111-111111111111',
        slug: 'cameras',
        name: 'Cameras',
        description: null,
        sort_order: 1,
        is_active: true,
      },
    }

    const regular = toCatalogProduct(row, [], '')
    expect(regular.weeklyPrice).toBe(6300)
    expect(regular.originalWeeklyPrice).toBeNull()
    expect(toPublicProduct(row, [], '').weeklyPrice).toBe(6300)

    const onSale = toCatalogProduct({
      ...row,
      sale_daily_price: 500,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      sale_keep_long_stay_less: true,
    }, [], '')
    expect(onSale.weeklyPrice).toBe(2800)
    expect(onSale.originalWeeklyPrice).toBe(6300)

    const skipped = toCatalogProduct({
      ...row,
      sale_daily_price: 500,
      sale_ends_at: '2099-01-01T00:00:00.000Z',
      sale_keep_long_stay_less: false,
    }, [], '')
    expect(skipped.weeklyPrice).toBe(3500)
    expect(skipped.originalWeeklyPrice).toBe(6300)

    const later = toCatalogProduct({
      ...row,
      long_stay_min_days: 8,
    }, [], '')
    expect(later.weeklyPrice).toBe(7000)

    const ended = toCatalogProduct({
      ...row,
      sale_daily_price: 500,
      sale_ends_at: '2020-01-01T00:00:00.000Z',
      sale_keep_long_stay_less: false,
    }, [], '')
    expect(ended.weeklyPrice).toBe(6300)
    expect(ended.originalWeeklyPrice).toBeNull()
  })

  it('rejects a sale price without an end time', () => {
    expect(productInputSchema.safeParse({
      name: 'Sony A7 IV',
      categoryUuid: '11111111-1111-4111-8111-111111111111',
      dailyPrice: 2500,
      saleDailyPrice: 1999,
    }).success).toBe(false)
  })
})
