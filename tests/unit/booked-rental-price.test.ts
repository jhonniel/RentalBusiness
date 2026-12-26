import { describe, expect, it } from 'vitest'
import { applyBookedRentalPrices } from '../../utils/booked-rental-price'
import type { RentalQuote } from '../../types/rental'

const liveQuote = (overrides: Partial<RentalQuote> = {}): RentalQuote => ({
  product: { uuid: 'kit', slug: 'starlink-mini', name: 'Starlink Mini', sku: 'SL' },
  startsOn: '2026-12-26',
  endsOn: '2026-12-28',
  pickupTime: '11:30',
  pickupAt: '2026-12-26T03:30:00.000Z',
  returnAt: '2026-12-28T03:30:00.000Z',
  days: 2,
  quantity: 1,
  dailyPrice: 750,
  billingUnit: 'day',
  bookedOnSale: true,
  rentAmount: 1500,
  lessAmount: 0,
  lineTotal: 1500,
  depositAmount: 500,
  subtotal: 1500,
  totalAmount: 1500,
  available: 1,
  canFulfill: true,
  addonTotal: 0,
  ...overrides,
})

const booked = {
  startsOn: '2026-12-26',
  endsOn: '2026-12-28',
  billingUnit: 'day' as const,
  items: [{
    quantity: 1,
    dailyPrice: 599,
    lineTotal: 1198,
    billingUnit: 'day' as const,
    bookedOnSale: true,
  }],
}

describe('applyBookedRentalPrices', () => {
  it('keeps the saved sale price when only the pickup time changes', () => {
    const quote = applyBookedRentalPrices(liveQuote(), booked, { dailyPrice: 750 })
    expect(quote).toMatchObject({
      dailyPrice: 599,
      rentAmount: 1198,
      lineTotal: 1198,
      totalAmount: 1198,
      bookedOnSale: true,
    })
  })

  it('charges extra days at the current catalog price', () => {
    const quote = applyBookedRentalPrices(liveQuote({
      endsOn: '2026-12-29',
      days: 3,
      rentAmount: 2250,
      lineTotal: 2250,
      subtotal: 2250,
      totalAmount: 2250,
    }), booked, { dailyPrice: 750 })
    expect(quote).toMatchObject({
      dailyPrice: 599,
      lineTotal: 1948,
      totalAmount: 1948,
    })
  })

  it('keeps add-on totals on top of the saved kit price', () => {
    const quote = applyBookedRentalPrices(liveQuote({
      addonTotal: 100,
      subtotal: 1600,
      totalAmount: 1600,
    }), booked, { dailyPrice: 750 })
    expect(quote.lineTotal).toBe(1198)
    expect(quote.totalAmount).toBe(1298)
  })

  it('reprices an hour-to-day conversion from the live daily quote', () => {
    const quote = applyBookedRentalPrices(liveQuote(), {
      ...booked,
      billingUnit: 'hour',
      billedHours: 4,
      items: [{
        quantity: 1,
        dailyPrice: 1000,
        hourlyPrice: 200,
        lineTotal: 800,
        billingUnit: 'hour',
        billedHours: 4,
      }],
    }, { dailyPrice: 750 })
    expect(quote.dailyPrice).toBe(750)
    expect(quote.lineTotal).toBe(1500)
  })
})
