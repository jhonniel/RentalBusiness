import { describe, expect, it } from 'vitest'
import { hostedListedPrice, hostedPriceError, quoteHostedRentalLine } from '../../utils/commissioner-hosting'

describe('commissioner hosted pricing', () => {
  it('lets the commissioner list above the admin floor and keeps the markup', () => {
    expect(hostedListedPrice(1000, 700)).toBe(1000)
    expect(hostedPriceError(1000, 700)).toBeNull()
    expect(quoteHostedRentalLine({
      listedDailyPrice: 1000,
      floorDailyPrice: 700,
      quantity: 1,
      days: 2,
      depositAmount: 0,
    })).toMatchObject({
      dailyPrice: 1000,
      lineTotal: 2000,
      adminAmount: 1400,
      commissionAmount: 600,
    })
  })

  it('rejects a list price below the admin commissioner price', () => {
    expect(hostedPriceError(699, 700)).toContain('cannot go below')
    expect(hostedListedPrice(650, 700)).toBe(700)
  })

  it('still applies Less per day and keeps the admin floor up to what the customer paid', () => {
    expect(quoteHostedRentalLine({
      listedDailyPrice: 1000,
      floorDailyPrice: 700,
      longStayLess: 50,
      longStayMinDays: 3,
      quantity: 1,
      days: 3,
      depositAmount: 500,
    })).toMatchObject({
      lessAmount: 150,
      lineTotal: 2850,
      adminAmount: 2100,
      commissionAmount: 750,
      depositAmount: 500,
    })
  })

  it('does not let the shop keep more than the customer paid after the less', () => {
    expect(quoteHostedRentalLine({
      listedDailyPrice: 700,
      floorDailyPrice: 700,
      longStayLess: 50,
      longStayMinDays: 3,
      quantity: 1,
      days: 3,
      depositAmount: 0,
    })).toMatchObject({
      lineTotal: 1950,
      adminAmount: 1950,
      commissionAmount: 0,
    })
  })
})
