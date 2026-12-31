import { describe, expect, it } from 'vitest'
import { actualSalesOn, type AnalyticsPaymentRow } from '../../utils/analytics'
import {
  applyCommissionerShopSales,
  commissionerShopSale,
  withoutCommissionerPriceCommissions,
} from '../../utils/commissioner-sales'
import { rentalSalesBreakdown } from '../../utils/rental'
import { rentalActualSale } from '../../utils/rental-extension'

const commissionerBooking = {
  commissionerId: 4,
  startsOn: '2026-12-28',
  endsOn: '2026-12-31',
  totalAmount: 2250,
  items: [{
    quantity: 1,
    dailyPrice: 750,
    lineTotal: 2250,
    commissionerDailyPrice: 700,
  }],
}

describe('commissioner shop sales', () => {
  it('counts the commissioner price and deducts less and a voucher', () => {
    expect(commissionerShopSale(commissionerBooking)).toBe(2100)
    expect(commissionerShopSale({
      ...commissionerBooking,
      totalAmount: 1950,
      items: [{
        quantity: 1,
        dailyPrice: 1000,
        lineTotal: 2700,
        commissionerDailyPrice: 700,
      }],
      startsOn: '2026-12-01',
      endsOn: '2026-12-04',
    })).toBe(1800)
    expect(commissionerShopSale({
      ...commissionerBooking,
      totalAmount: 1795,
      discountAmount: 455,
    })).toBe(1645)
    expect(commissionerShopSale({
      ...commissionerBooking,
      totalAmount: 599,
      items: [{
        quantity: 1,
        dailyPrice: 599,
        lineTotal: 599,
        commissionerDailyPrice: 700,
      }],
      startsOn: '2026-12-30',
      endsOn: '2026-12-31',
    })).toBe(599)
  })

  it('leaves a shop booking without a commissioner price on the old sale rule', () => {
    expect(commissionerShopSale({
      commissionerId: 4,
      startsOn: '2026-12-30',
      endsOn: '2026-12-31',
      totalAmount: 1000,
      items: [{ quantity: 1, dailyPrice: 1000, lineTotal: 1000, commissionerDailyPrice: 0 }],
    })).toBeNull()
  })

  it('caps collected rent at the commissioner-price sale and does not take commission off again', () => {
    const payments = applyCommissionerShopSales([
      {
        amount: 2250,
        status: 'paid' as const,
        paid_at: '2026-12-28T02:00:00.000Z',
        metadata: { kind: 'booking' },
        rental_id: 9,
      },
    ], new Map([[9, 2100]]))

    expect(payments[0]?.shopSaleEffect).toBe(2100)
    expect(actualSalesOn(
      payments as AnalyticsPaymentRow[],
      withoutCommissionerPriceCommissions([{
        amount: 300,
        status: 'recorded',
        category: 'commission',
        rental_id: 9,
        rentalStatus: 'approved',
        fullyPaid: true,
        confirmedOn: '2026-12-28',
        fullyPaidOn: '2026-12-28',
      }], new Set([9])),
      '2026-12-28',
      '2026-12-28',
    )).toBe(2100)
  })

  it('shows the commissioner-price sale on the booking after less and voucher', () => {
    expect(rentalSalesBreakdown({
      startsOn: '2026-12-28',
      endsOn: '2026-12-31',
      items: [{
        dailyPrice: 750,
        quantity: 1,
        lineTotal: 2250,
        product: { commissionerDailyPrice: 700 },
      }] as never,
      discountAmount: 455,
      totalAmount: 1795,
      commissionAmount: 300,
      commissioner: { uuid: 'c', firstName: 'Kanna', lastName: 'Latayada' },
      status: 'approved',
    })).toMatchObject({
      usesCommissionerPrice: true,
      commissionOnSale: 0,
      shopKeeps: 1645,
    })

    expect(rentalActualSale({
      totalAmount: 1795,
      commissionAmount: 300,
      payments: [{ status: 'paid', created_at: '2026-12-28T02:00:00.000Z', metadata: { kind: 'booking' } }],
      extensions: [],
      status: 'approved',
      fullyPaid: true,
      shopSale: 1645,
    })).toBe(1645)
  })
})
