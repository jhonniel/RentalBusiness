import { describe, expect, it } from 'vitest'
import {
  diffProductPriceHistory,
  productPriceHistoryDirection,
  toPublicProductPriceHistoryEntry,
} from '../../utils/product-price-history'

describe('product price history', () => {
  it('logs the first prices when a product is created', () => {
    expect(diffProductPriceHistory(null, {
      daily_price: 1000,
      weekly_price: 6300,
      monthly_price: 20000,
      hourly_price: 80,
      sale_daily_price: null,
      sale_ends_at: null,
      sale_hourly_price: null,
      sale_hourly_ends_at: null,
    })).toEqual([
      {
        field: 'daily_price',
        previousAmount: null,
        nextAmount: 1000,
        previousEndsAt: null,
        nextEndsAt: null,
      },
      {
        field: 'weekly_price',
        previousAmount: null,
        nextAmount: 6300,
        previousEndsAt: null,
        nextEndsAt: null,
      },
      {
        field: 'monthly_price',
        previousAmount: null,
        nextAmount: 20000,
        previousEndsAt: null,
        nextEndsAt: null,
      },
      {
        field: 'hourly_price',
        previousAmount: null,
        nextAmount: 80,
        previousEndsAt: null,
        nextEndsAt: null,
      },
    ])
  })

  it('logs a sale price, a later increase, and a cleared sale', () => {
    const toSale = diffProductPriceHistory({
      daily_price: 1000,
      weekly_price: 6300,
      monthly_price: null,
      hourly_price: 80,
      sale_daily_price: null,
      sale_ends_at: null,
    }, {
      daily_price: 1000,
      weekly_price: 6300,
      monthly_price: null,
      hourly_price: 80,
      sale_daily_price: 599,
      sale_ends_at: '2027-01-01T14:36:00.000Z',
    })
    expect(toSale).toEqual([
      {
        field: 'sale_daily_price',
        previousAmount: null,
        nextAmount: 599,
        previousEndsAt: null,
        nextEndsAt: null,
      },
      {
        field: 'sale_ends_at',
        previousAmount: null,
        nextAmount: null,
        previousEndsAt: null,
        nextEndsAt: '2027-01-01T14:36:00.000Z',
      },
    ])
    expect(productPriceHistoryDirection(toSale[0]!)).toBe('set')
    expect(productPriceHistoryDirection(toSale[1]!)).toBe('set')

    const raised = diffProductPriceHistory({
      daily_price: 1000,
      weekly_price: 6300,
    }, {
      daily_price: 1200,
      weekly_price: 7700,
    })
    expect(raised).toEqual([
      {
        field: 'daily_price',
        previousAmount: 1000,
        nextAmount: 1200,
        previousEndsAt: null,
        nextEndsAt: null,
      },
      {
        field: 'weekly_price',
        previousAmount: 6300,
        nextAmount: 7700,
        previousEndsAt: null,
        nextEndsAt: null,
      },
    ])
    expect(productPriceHistoryDirection(raised[0]!)).toBe('up')

    const cleared = diffProductPriceHistory({
      daily_price: 1000,
      sale_daily_price: 599,
      sale_ends_at: '2027-01-01T14:36:00.000Z',
    }, {
      daily_price: 1000,
      sale_daily_price: null,
      sale_ends_at: null,
    })
    expect(cleared.map(change => [change.field, productPriceHistoryDirection(change)])).toEqual([
      ['sale_daily_price', 'clear'],
      ['sale_ends_at', 'clear'],
    ])
  })

  it('maps a public history entry without exposing internal ids', () => {
    const entry = toPublicProductPriceHistoryEntry({
      uuid: '11111111-1111-4111-8111-111111111111',
      field: 'daily_price',
      previous_amount: '1000.00',
      next_amount: '599.00',
      previous_ends_at: null,
      next_ends_at: null,
      source: 'update',
      created_at: '2026-12-12T00:00:00.000Z',
      profiles: {
        uuid: '22222222-2222-4222-8222-222222222222',
        first_name: 'Jhonniel',
        last_name: 'Ygay',
      },
    })

    expect(entry).toMatchObject({
      field: 'daily_price',
      fieldLabel: 'Daily price',
      previousAmount: 1000,
      nextAmount: 599,
      direction: 'down',
      actor: { uuid: '22222222-2222-4222-8222-222222222222', name: 'Jhonniel Ygay' },
    })
    expect(entry).not.toHaveProperty('id')
    expect(entry).not.toHaveProperty('product_id')
    expect(entry).not.toHaveProperty('actor_id')
  })
})
