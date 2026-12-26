import { describe, expect, it } from 'vitest'
import { amountDue, amountToPay, rentalSalesBreakdown } from '../../utils/rental'
import { rentalPaymentBalance } from '../../utils/rental-balance'

describe('partial mark-paid balance', () => {
  it('shows rent-only unpaid remainder after a partial booking payment', () => {
    const deposit = 5000
    const rent = 10000
    const paid = 3000
    const balance = rentalPaymentBalance({
      status: 'paid',
      totalAmount: rent,
      depositAmount: deposit,
      payments: [{
        amount: paid,
        status: 'paid',
        paid_at: '2026-11-24T00:00:00.000Z',
        created_at: '2026-11-24T00:00:00.000Z',
        metadata: {
          recordedBy: 'admin',
          includesDeposit: false,
          depositAmount: 0,
          rentAmount: paid,
          partial: true,
          amountDue: rent,
        },
      }],
      extensions: [],
    })

    expect(amountDue({ totalAmount: rent, depositAmount: deposit })).toBe(15000)
    expect(amountToPay({ totalAmount: rent })).toBe(10000)
    // Remaining of Total stays unpaid. Rent remainder is balanceDue; the deposit portion is not a sale.
    expect(balance).toEqual({
      paidAmount: 3000,
      newAmount: 10000,
      balanceDue: 7000,
      depositDue: 5000,
      refundDue: 0,
    })

    const sales = rentalSalesBreakdown({
      items: [{
        uuid: 'i',
        quantity: 1,
        dailyPrice: 10000,
        lineTotal: 10000,
        product: { uuid: 'p', slug: 's', name: 'Kit', sku: 'K' },
      }],
      startsOn: '2026-11-24',
      endsOn: '2026-11-24',
      discountAmount: 0,
      totalAmount: rent,
      commissionAmount: 0,
      commissionPerDay: 0,
      commissioner: null,
      paymentBalance: balance,
    } as Parameters<typeof rentalSalesBreakdown>[0])

    expect(sales.pendingBalance).toBe(7000)
    expect(sales.confirmedRent).toBe(3000)
  })

  it('covers rent first when a partial payment is against Total (rent + deposit)', () => {
    const balance = rentalPaymentBalance({
      status: 'paid',
      totalAmount: 10000,
      depositAmount: 5000,
      payments: [{
        amount: 12000,
        status: 'paid',
        paid_at: '2026-11-24T00:00:00.000Z',
        created_at: '2026-11-24T00:00:00.000Z',
        metadata: {
          recordedBy: 'admin',
          includesDeposit: true,
          depositAmount: 2000,
          rentAmount: 10000,
          partial: true,
          amountDue: 15000,
        },
      }],
      extensions: [],
    })

    expect(balance).toEqual({
      paidAmount: 10000,
      newAmount: 10000,
      balanceDue: 0,
      depositDue: 3000,
      refundDue: 0,
    })
  })
})
