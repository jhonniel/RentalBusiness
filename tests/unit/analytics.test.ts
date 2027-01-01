import { describe, expect, it } from 'vitest'
import { adminRentalListQuerySchema, adminSalesChartQuerySchema } from '../../utils/admin-validation'
import { actualSalesOn, addonUtilizationSnapshot, adminRentalGroupOf, buildKpis, calendarDaysInMonth, calendarMonthsInYear, commissionerRanks, dashboardOpenMoney, dashboardTodayOps, isOngoingRental, isOverdueAnalyticsRental, kitUtilizationSnapshot, lastCalendarDays, netRevenueShare, paidSalesOn, previousMonthRange, promoSaleComparison, rentalSaleDates, salesDelta, salesByDay, salesByMonth, salesPeriodsWithData, topBookedAddons, topRentedProducts } from '../../utils/analytics'
import { paymentSaleAmount } from '../../utils/rental'
import { canTransitionRentalStatus } from '../../utils/rental-status'

describe('analytics dates and sales', () => {
  it('builds a 14-day calendar range ending on the business date', () => {
    expect(lastCalendarDays(3, '2026-09-13')).toEqual([
      '2026-09-11',
      '2026-09-12',
      '2026-09-13',
    ])
  })

  it('lists a past month in full and stops the current month at today', () => {
    expect(calendarDaysInMonth('2026-11', '2026-12-26')).toHaveLength(30)
    expect(calendarDaysInMonth('2026-11', '2026-12-26')[0]).toBe('2026-11-01')
    expect(calendarDaysInMonth('2026-11', '2026-12-26').at(-1)).toBe('2026-11-30')
    expect(calendarDaysInMonth('2026-12', '2026-12-26')).toEqual(
      Array.from({ length: 26 }, (_, index) => `2026-12-${String(index + 1).padStart(2, '0')}`),
    )
    expect(calendarDaysInMonth('2026-13', '2026-12-26')).toEqual([])
    expect(adminSalesChartQuerySchema.parse({ month: '2026-12' })).toEqual({ month: '2026-12' })
    expect(adminSalesChartQuerySchema.parse({ year: '2026' })).toEqual({ year: '2026' })
    expect(adminSalesChartQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false)
    expect(adminSalesChartQuerySchema.safeParse({ month: '2026-12', year: '2026' }).success).toBe(false)
  })

  it('lists only months and years that have sales activity', () => {
    const payments = [
      { amount: 1500, status: 'paid' as const, paid_at: '2026-12-13T02:00:00.000Z' },
      { amount: 900, status: 'failed' as const, paid_at: '2026-10-02T02:00:00.000Z' },
      { amount: 2000, status: 'paid' as const, paid_at: '2025-11-04T02:00:00.000Z' },
    ]
    const expenses = [
      { amount: 100, status: 'pending', category: 'commission', incurred_on: '2026-08-20' },
      { amount: 50, status: 'void', category: 'commission', incurred_on: '2026-07-01' },
    ]

    expect(salesPeriodsWithData(payments, expenses, '2026-12-26')).toEqual({
      months: ['2026-12', '2026-08', '2025-11'],
      years: ['2026', '2025'],
    })
    expect(calendarMonthsInYear('2026', '2026-12-26')).toEqual([
      '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
      '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ])
    expect(calendarMonthsInYear('2025', '2026-12-26')).toHaveLength(12)
    expect(salesByMonth(payments, ['2025-11', '2026-12'], expenses, '2026-12-26')).toEqual([
      { label: '2025-11', value: 2000 },
      { label: '2026-12', value: 1500 },
    ])
  })

  it('compares this month sales with the whole previous month', () => {
    expect(previousMonthRange('2026-12-28')).toEqual({ startsOn: '2026-11-01', endsOn: '2026-11-30' })
    expect(previousMonthRange('2027-01-05')).toEqual({ startsOn: '2026-12-01', endsOn: '2026-12-31' })
    expect(salesDelta(112, 100)).toEqual({ direction: 'up', percent: 12 })
    expect(salesDelta(80, 100)).toEqual({ direction: 'down', percent: 20 })
    expect(salesDelta(100, 100)).toEqual({ direction: 'flat', percent: 0 })
    expect(salesDelta(50, 0)).toEqual({ direction: 'up', percent: null })
    expect(salesDelta(0, 0)).toEqual({ direction: 'flat', percent: 0 })
  })

  it('shows net revenue as a share of total sales', () => {
    expect(netRevenueShare(250, 1000)).toEqual({ direction: 'up', percent: 25 })
    expect(netRevenueShare(-1500, 1000)).toEqual({ direction: 'down', percent: 150 })
    expect(netRevenueShare(0, 1000)).toEqual({ direction: 'flat', percent: 0 })
    expect(netRevenueShare(-100, 0)).toBeNull()
  })

  it('counts only paid amounts inside the selected Manila dates', () => {
    const payments = [
      { amount: 10500, status: 'paid' as const, paid_at: '2026-09-13T02:00:00.000Z' },
      { amount: 2000, status: 'failed' as const, paid_at: '2026-09-13T02:00:00.000Z' },
      { amount: 3500, status: 'paid' as const, paid_at: '2026-08-01T02:00:00.000Z' },
    ]

    expect(paidSalesOn(payments, '2026-09-13', '2026-09-13')).toBe(10500)
    expect(buildKpis({
      payments,
      rentals: [
        { status: 'pending', starts_on: '2026-09-20' },
        { status: 'paid', starts_on: '2026-09-20', ends_on: '2026-09-21', pickup_at: '2026-09-20T02:00:00.000Z', return_at: '2026-09-21T02:00:00.000Z' },
        { status: 'overdue', starts_on: '2026-09-01', ends_on: '2026-09-02', return_at: '2026-09-02T02:00:00.000Z' },
        { status: 'completed', starts_on: '2026-08-01' },
        { status: 'returned', starts_on: '2026-08-02' },
        { status: 'cancelled', starts_on: '2026-08-03' },
        { status: 'rejected', starts_on: '2026-08-04' },
        { status: 'draft', starts_on: '2026-09-25' },
      ],
      expenses: [
        { amount: 500, status: 'paid' },
        { amount: 300, status: 'pending', category: 'commission', incurred_on: '2026-08-02' },
        { amount: 900, status: 'void', category: 'commission', incurred_on: '2026-08-02' },
      ],
      products: [{ quantity: 2, replacement_value: 1000 }],
      customerCount: 4,
      today: '2026-09-13',
      now: new Date('2026-09-13T04:00:00.000Z'),
    })).toMatchObject({
      todaySales: 10500,
      monthSales: 10500,
      lastMonthSales: 3200,
      monthSalesDelta: { direction: 'up', percent: 228 },
      totalSales: 13700,
      pendingRentals: 1,
      upcomingRentals: 1,
      activeRentals: 1,
      overdueRentals: 1,
      doneRentals: 2,
      cancelledRentals: 2,
      totalExpenses: 500,
      totalCommissions: 300,
      totalSpent: 800,
      netRevenue: 13200,
      totalCustomers: 4,
      inventoryValue: 2000,
    })
  })
})

describe('ongoing rentals', () => {
  it('counts an approved rental while its pickup window is still open', () => {
    const rental = {
      status: 'approved' as const,
      starts_on: '2026-10-05',
      ends_on: '2026-10-06',
      pickup_at: '2026-10-05T06:00:00.000Z',
      return_at: '2026-10-06T06:00:00.000Z',
    }

    expect(isOngoingRental(rental, new Date('2026-10-06T00:00:00.000Z'))).toBe(true)
    expect(isOngoingRental(rental, new Date('2026-10-06T06:00:00.000Z'))).toBe(false)
    expect(buildKpis({
      payments: [],
      rentals: [rental],
      expenses: [],
      products: [],
      customerCount: 0,
      today: '2026-10-06',
      now: new Date('2026-10-06T00:00:00.000Z'),
    }).activeRentals).toBe(1)
  })

  it('counts overdue from return time, not only the overdue status', () => {
    const lateApproved = {
      status: 'approved' as const,
      starts_on: '2026-10-05',
      ends_on: '2026-10-06',
      pickup_at: '2026-10-05T06:00:00.000Z',
      return_at: '2026-10-06T06:00:00.000Z',
    }
    const after = new Date('2026-10-06T08:00:00.000Z')
    expect(isOverdueAnalyticsRental(lateApproved, after)).toBe(true)
    expect(buildKpis({
      payments: [],
      rentals: [lateApproved, { status: 'active', starts_on: '2026-10-05', ends_on: '2026-10-07', return_at: '2026-10-07T06:00:00.000Z' }],
      expenses: [],
      products: [],
      customerCount: 0,
      today: '2026-10-06',
      now: after,
    }).overdueRentals).toBe(1)
  })
})

describe('commissioner ranks', () => {
  it('ranks commissioners from the highest commission to the lowest and counts only completed bookings', () => {
    const ranks = commissionerRanks([
      {
        commissionAmount: 300,
        status: 'completed',
        commissioner: { uuid: '11111111-1111-4111-8111-111111111111', firstName: 'Ana', lastName: 'Reyes' },
      },
      {
        commissionAmount: 900,
        status: 'completed',
        commissioner: { uuid: '22222222-2222-4222-8222-222222222222', firstName: 'Ben', lastName: 'Cruz' },
      },
      {
        commissionAmount: 150,
        status: 'approved',
        commissioner: { uuid: '11111111-1111-4111-8111-111111111111', firstName: 'Ana', lastName: 'Reyes' },
      },
      {
        commissionAmount: 5000,
        status: 'pending',
        commissioner: { uuid: '11111111-1111-4111-8111-111111111111', firstName: 'Ana', lastName: 'Reyes' },
      },
      {
        commissionAmount: 2000,
        status: 'cancelled',
        commissioner: { uuid: '22222222-2222-4222-8222-222222222222', firstName: 'Ben', lastName: 'Cruz' },
      },
    ])

    expect(ranks.map(rank => rank.firstName)).toEqual(['Ben', 'Ana'])
    expect(ranks[0]?.commissionAmount).toBe(900)
    expect(ranks[1]).toMatchObject({ commissionAmount: 450, bookings: 2 })
    expect(ranks[0]).not.toHaveProperty('id')
  })
})

describe('dashboard today ops', () => {
  it('counts pickups and returns on the Manila day and awaiting payment separately', () => {
    expect(dashboardTodayOps([
      {
        status: 'approved',
        starts_on: '2026-12-12',
        ends_on: '2026-12-13',
        pickup_at: '2026-12-12T12:00:00.000Z',
        return_at: '2026-12-13T12:00:00.000Z',
      },
      {
        status: 'active',
        starts_on: '2026-12-11',
        ends_on: '2026-12-12',
        pickup_at: '2026-12-11T01:00:00.000Z',
        return_at: '2026-12-12T01:00:00.000Z',
      },
      {
        status: 'awaiting_payment',
        starts_on: '2026-12-20',
        ends_on: '2026-12-21',
        pickup_at: '2026-12-20T01:00:00.000Z',
        return_at: '2026-12-21T01:00:00.000Z',
      },
      {
        status: 'pending',
        starts_on: '2026-12-12',
        ends_on: '2026-12-13',
        pickup_at: '2026-12-12T12:00:00.000Z',
        return_at: '2026-12-13T12:00:00.000Z',
      },
    ], '2026-12-12')).toEqual({
      pickupsToday: 1,
      returnsToday: 1,
      awaitingPayment: 1,
    })
  })
})

describe('dashboard open money', () => {
  it('sums unpaid rent balances and held deposits', () => {
    const result = dashboardOpenMoney(
      [
        {
          status: 'paid',
          totalAmount: 2000,
          depositAmount: 500,
          payments: [{
            amount: 1500,
            status: 'paid',
            paid_at: '2026-12-01T02:00:00.000Z',
            created_at: '2026-12-01T02:00:00.000Z',
            metadata: { includesDeposit: true, depositAmount: 500 },
          }],
        },
        {
          status: 'cancelled',
          totalAmount: 900,
          depositAmount: 0,
          payments: [{
            amount: 400,
            status: 'paid',
            paid_at: '2026-12-01T02:00:00.000Z',
            created_at: '2026-12-01T02:00:00.000Z',
            metadata: {},
          }],
        },
      ],
    )

    expect(result).toMatchObject({
      unpaidRentBalance: 1000,
      unpaidRentBookings: 1,
      depositsHeld: 0,
      depositsHeldCount: 0,
    })
  })

  it('counts a held deposit only after the booking rent is fully paid', () => {
    const result = dashboardOpenMoney(
      [{
        status: 'paid',
        totalAmount: 2000,
        depositAmount: 500,
        payments: [
          {
            amount: 1500,
            status: 'paid',
            paid_at: '2026-12-01T02:00:00.000Z',
            created_at: '2026-12-01T02:00:00.000Z',
            metadata: { includesDeposit: true, depositAmount: 500 },
          },
          {
            amount: 1000,
            status: 'paid',
            paid_at: '2026-12-02T02:00:00.000Z',
            created_at: '2026-12-02T02:00:00.000Z',
            metadata: { kind: 'balance' },
          },
        ],
      }],
    )

    expect(result).toMatchObject({
      unpaidRentBalance: 0,
      unpaidRentBookings: 0,
      depositsHeld: 500,
      depositsHeldCount: 1,
    })
  })

  it('counts rent due on awaiting_payment bookings with no paid payment yet', () => {
    const result = dashboardOpenMoney(
      [{
        status: 'awaiting_payment',
        totalAmount: 599,
        depositAmount: 500,
        payments: [],
      }],
    )

    expect(result).toMatchObject({
      unpaidRentBalance: 599,
      unpaidRentBookings: 1,
      depositsHeld: 0,
      depositsHeldCount: 0,
    })
  })

  it('counts unpaid extensions and leaves bookings still waiting for approval out of unpaid rent', () => {
    const result = dashboardOpenMoney(
      [
        {
          status: 'pending',
          totalAmount: 1198,
          depositAmount: 500,
          payments: [],
        },
        {
          status: 'approved',
          totalAmount: 7188,
          depositAmount: 500,
          payments: [{
            amount: 4193,
            status: 'paid',
            paid_at: '2026-12-16T02:00:00.000Z',
            created_at: '2026-12-16T02:00:00.000Z',
            metadata: { includesDeposit: false },
          }],
          extensions: [{
            uuid: '33333333-3333-4333-8333-333333333333',
            added_amount: 2995,
            created_at: '2026-12-20T02:00:00.000Z',
            cancelled_at: null,
          }],
        },
      ],
    )

    expect(result).toMatchObject({
      unpaidRentBalance: 2995,
      unpaidRentBookings: 1,
      depositsHeld: 0,
      depositsHeldCount: 0,
    })
  })

  it('holds the kit deposit on a fully paid rent-only booking until the rental is finished', () => {
    const result = dashboardOpenMoney(
      [{
        status: 'approved',
        totalAmount: 1198,
        depositAmount: 500,
        payments: [{
          amount: 1198,
          status: 'paid',
          paid_at: '2026-12-25T02:00:00.000Z',
          created_at: '2026-12-25T02:00:00.000Z',
          metadata: { includesDeposit: false, depositAmount: 0, rentAmount: 1198 },
        }],
      }],
    )

    expect(result).toMatchObject({
      unpaidRentBalance: 0,
      unpaidRentBookings: 0,
      depositsHeld: 500,
      depositsHeldCount: 1,
    })
  })

  it('holds a deposit only after that deposit was collected', () => {
    const result = dashboardOpenMoney(
      [
        {
          status: 'approved',
          totalAmount: 2965.05,
          depositAmount: 500,
          payments: [{
            amount: 569.05,
            status: 'paid',
            paid_at: '2026-12-20T02:00:00.000Z',
            created_at: '2026-12-20T02:00:00.000Z',
            metadata: { includesDeposit: false, depositAmount: 0 },
          }],
        },
        {
          status: 'completed',
          totalAmount: 1500,
          depositAmount: 500,
          payments: [{
            amount: 1500,
            status: 'paid',
            paid_at: '2026-12-10T02:00:00.000Z',
            created_at: '2026-12-10T02:00:00.000Z',
            metadata: { includesDeposit: false, depositAmount: 0 },
          }],
        },
        {
          status: 'returned',
          totalAmount: 1800,
          depositAmount: 500,
          payments: [{
            amount: 2300,
            status: 'paid',
            paid_at: '2026-12-11T02:00:00.000Z',
            created_at: '2026-12-11T02:00:00.000Z',
            metadata: { includesDeposit: true, depositAmount: 500 },
          }],
        },
      ],
    )

    expect(result).toMatchObject({
      depositsHeld: 500,
      depositsHeldCount: 1,
    })
    expect(dashboardOpenMoney([{
      status: 'approved',
      totalAmount: 2965.05,
      depositAmount: 500,
      payments: [{
        amount: 569.05,
        status: 'paid',
        paid_at: '2026-12-20T02:00:00.000Z',
        created_at: '2026-12-20T02:00:00.000Z',
        metadata: { includesDeposit: false, depositAmount: 0 },
      }],
    }])).toMatchObject({
      depositsHeld: 0,
      depositsHeldCount: 0,
    })
  })

  it('leaves draft, pending, cancelled, and archived bookings out of unpaid rent', () => {
    const result = dashboardOpenMoney([
      {
        status: 'draft',
        totalAmount: 1198,
        depositAmount: 500,
        payments: [],
      },
      {
        status: 'cancelled',
        totalAmount: 749,
        depositAmount: 500,
        payments: [],
        archivedAt: '2026-12-21T02:00:00.000Z',
      },
      {
        status: 'pending',
        totalAmount: 1198,
        depositAmount: 500,
        payments: [],
        archivedAt: '2026-12-22T02:00:00.000Z',
      },
      {
        status: 'pending',
        totalAmount: 599,
        depositAmount: 500,
        payments: [],
      },
      {
        status: 'completed',
        totalAmount: 1797,
        depositAmount: 500,
        payments: [{
          amount: 569.05,
          status: 'paid',
          paid_at: '2026-12-20T02:00:00.000Z',
          created_at: '2026-12-20T02:00:00.000Z',
          metadata: { includesDeposit: false, depositAmount: 0 },
        }],
        extensions: [{
          uuid: '44444444-4444-4444-8444-444444444444',
          added_amount: 1227.95,
          created_at: '2026-12-22T02:00:00.000Z',
          cancelled_at: null,
        }],
      },
    ])

    expect(result).toMatchObject({
      unpaidRentBalance: 0,
      unpaidRentBookings: 0,
      depositsHeld: 0,
      depositsHeldCount: 0,
    })
  })
})

describe('kit utilization snapshot', () => {
  it('counts active and upcoming units against sellable capacity', () => {
    const product = { uuid: '22222222-2222-4222-8222-222222222222', name: 'Starlink Mini', sku: 'SL' }
    const result = kitUtilizationSnapshot(
      [
        {
          uuid: product.uuid,
          name: product.name,
          quantity: 5,
          replacement_value: 1000,
          damaged_quantity: 1,
          maintenance_quantity: 0,
          lost_quantity: 0,
        },
      ],
      [
        {
          quantity: 2,
          rentalStatus: 'active',
          product,
          startsOn: '2026-12-10',
          endsOn: '2026-12-14',
          pickupAt: '2026-12-10T01:00:00.000Z',
          returnAt: '2026-12-14T01:00:00.000Z',
        },
        {
          quantity: 1,
          rentalStatus: 'approved',
          product,
          startsOn: '2026-12-20',
          endsOn: '2026-12-21',
          pickupAt: '2026-12-20T01:00:00.000Z',
          returnAt: '2026-12-21T01:00:00.000Z',
        },
        {
          quantity: 1,
          rentalStatus: 'completed',
          product,
          startsOn: '2026-11-01',
          endsOn: '2026-11-02',
        },
      ],
      new Date('2026-12-12T04:00:00.000Z'),
      '2026-12-12',
    )

    expect(result).toMatchObject({
      capacityUnits: 4,
      unitsOut: 3,
      unitsAvailable: 1,
      utilizationPercent: 75,
      top: [{ uuid: product.uuid, name: 'Starlink Mini', quantity: 4, availableQuantity: 1 }],
    })
  })
})

describe('addon utilization snapshot', () => {
  it('counts active and upcoming add-on units against catalog stock and ranks top bookings', () => {
    const result = addonUtilizationSnapshot(
      [
        { uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tripod', quantity: 10 },
        { uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Mic', quantity: 4 },
      ],
      [
        {
          quantity: 3,
          rentalStatus: 'active',
          startsOn: '2026-12-10',
          endsOn: '2026-12-14',
          pickupAt: '2026-12-10T01:00:00.000Z',
          returnAt: '2026-12-14T01:00:00.000Z',
          addon: { uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tripod' },
        },
        {
          quantity: 2,
          rentalStatus: 'approved',
          startsOn: '2026-12-20',
          endsOn: '2026-12-21',
          pickupAt: '2026-12-20T01:00:00.000Z',
          returnAt: '2026-12-21T01:00:00.000Z',
          addon: { uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Mic' },
        },
        {
          quantity: 5,
          rentalStatus: 'completed',
          startsOn: '2026-11-01',
          endsOn: '2026-11-02',
          addon: { uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tripod' },
        },
      ],
      new Date('2026-12-12T04:00:00.000Z'),
      '2026-12-12',
    )

    expect(result).toMatchObject({
      capacityUnits: 14,
      unitsOut: 5,
      unitsAvailable: 9,
      utilizationPercent: 35.7,
      top: [
        { uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Tripod', quantity: 8, availableQuantity: 7 },
        { uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Mic', quantity: 2, availableQuantity: 2 },
      ],
    })
    const availableByUuid = new Map(result.top.map(item => [item.uuid, item.availableQuantity]))
    expect(topBookedAddons(
      result.top.map(item => ({
        quantity: item.quantity,
        rentalStatus: 'paid' as const,
        addon: { uuid: item.uuid, name: item.name },
      })),
      7,
      availableByUuid,
    )).toEqual(result.top)
  })
})

describe('promo sale comparison', () => {
  const paid = (amount: number, deposit = 0) => [{
    amount: amount + deposit,
    status: 'paid',
    paid_at: '2026-12-01T02:00:00.000Z',
    created_at: '2026-12-01T02:00:00.000Z',
    metadata: deposit > 0 ? { includesDeposit: true, depositAmount: deposit } : {},
  }]

  it('counts sale vs regular bookings using actual sales after discounts and commission', () => {
    const result = promoSaleComparison([
      {
        uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        status: 'paid',
        startsOn: '2026-12-05',
        bookedOnSale: true,
        totalAmount: 900,
        depositAmount: 0,
        commissionAmount: 100,
        payments: paid(900),
      },
      {
        uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        status: 'approved',
        startsOn: '2026-12-08',
        bookedOnSale: true,
        totalAmount: 900,
        depositAmount: 0,
        commissionAmount: 0,
        payments: paid(900),
      },
      {
        uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        status: 'completed',
        startsOn: '2026-12-10',
        bookedOnSale: false,
        totalAmount: 1200,
        depositAmount: 0,
        commissionAmount: 200,
        payments: paid(1200),
      },
      {
        uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        status: 'cancelled',
        startsOn: '2026-12-11',
        bookedOnSale: true,
        totalAmount: 900,
        depositAmount: 0,
        commissionAmount: 0,
        payments: paid(900),
      },
      {
        uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        status: 'paid',
        startsOn: '2026-11-30',
        bookedOnSale: true,
        totalAmount: 900,
        depositAmount: 0,
        commissionAmount: 0,
        payments: paid(900),
      },
    ], '2026-12-01', '2026-12-12')

    expect(result).toMatchObject({
      startsOn: '2026-12-01',
      endsOn: '2026-12-12',
      saleBookings: 2,
      regularBookings: 1,
      saleRentAmount: 1800,
      regularRentAmount: 1000,
      leader: 'sale',
    })
  })

  it('uses the discounted total and subtracts unpaid balance from actual sales', () => {
    const result = promoSaleComparison([
      {
        uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        status: 'paid',
        startsOn: '2026-12-03',
        bookedOnSale: true,
        totalAmount: 800,
        depositAmount: 0,
        commissionAmount: 50,
        payments: paid(400),
      },
    ], '2026-12-01', '2026-12-31')

    // rent 800 - unpaid balance 400 = 400. Commission waits until the booking is fully paid.
    expect(result).toMatchObject({
      saleBookings: 1,
      regularBookings: 0,
      saleRentAmount: 400,
      leader: 'sale',
    })
  })
})

describe('most-rented products', () => {
  it('ignores cancelled rentals and never includes internal ids', () => {
    const products = topRentedProducts([
      {
        quantity: 2,
        rentalStatus: 'paid',
        product: { uuid: '22222222-2222-4222-8222-222222222222', name: 'Sony A7 IV', sku: 'CAM-A7IV-001' },
      },
      {
        quantity: 5,
        rentalStatus: 'cancelled',
        product: { uuid: '22222222-2222-4222-8222-222222222222', name: 'Sony A7 IV', sku: 'CAM-A7IV-001' },
      },
    ])

    expect(products[0]?.quantity).toBe(2)
    expect(products[0]).not.toHaveProperty('id')
    expect(canTransitionRentalStatus('paid', 'approved')).toBe(true)
    expect(canTransitionRentalStatus('pending', 'approved')).toBe(true)
  })

  it('rejects admin list queries that include internal ids', () => {
    expect(adminRentalListQuerySchema.safeParse({
      search: 'LUM-20260913-00001',
      id: 9,
    }).success).toBe(false)
  })
})

describe('actual sales', () => {
  it('leaves out a deposit the shop still holds', () => {
    expect(paymentSaleAmount({ amount: 3200, metadata: { includesDeposit: true, depositAmount: 500 } })).toBe(2700)
    expect(paymentSaleAmount({ amount: 2700, metadata: { includesDeposit: true, depositAmount: 500, depositReturnedAt: '2026-10-26T00:00:00Z' } })).toBe(2700)
    expect(paymentSaleAmount({ amount: 3200, metadata: { includesDeposit: true, depositAmount: 500, nonRefundable: true } })).toBe(3200)
    expect(paymentSaleAmount({ amount: 1000, metadata: { kind: 'extension' } })).toBe(1000)
  })

  it('takes a commission with no linked booking off on the day it was recorded', () => {
    const payments = [
      { amount: 3200, status: 'paid' as const, paid_at: '2026-10-20T05:00:00.000Z', metadata: { includesDeposit: true, depositAmount: 500 } },
      { amount: 1000, status: 'paid' as const, paid_at: '2026-10-24T05:00:00.000Z', metadata: { kind: 'extension' } },
    ]
    const expenses = [
      { amount: 400, status: 'pending', category: 'commission', incurred_on: '2026-10-20' },
      { amount: 999, status: 'void', category: 'commission', incurred_on: '2026-10-20' },
      { amount: 1500, status: 'paid', category: 'internet', incurred_on: '2026-10-20' },
    ]
    expect(actualSalesOn(payments, expenses, '2026-10-01', '2026-10-31')).toBe(3300)
    expect(actualSalesOn(payments, expenses, '2026-10-20', '2026-10-20')).toBe(2300)
  })

  it('takes each booking commission off once that booking is fully paid and confirmed, even before it is done', () => {
    const payments = [
      { rental_id: 51, amount: 1500, status: 'paid' as const, paid_at: '2026-11-12T05:29:00.000Z', metadata: { includesDeposit: true, depositAmount: 500 } },
      { rental_id: 49, amount: 2500, status: 'paid' as const, paid_at: '2026-11-17T01:40:00.000Z', metadata: { includesDeposit: true, depositAmount: 500 } },
      { rental_id: 24, amount: 3600, status: 'paid' as const, paid_at: '2026-10-20T07:06:00.000Z' },
      { rental_id: 24, amount: 1000, status: 'paid' as const, paid_at: '2026-10-25T06:10:00.000Z', metadata: { kind: 'extension' } },
    ]
    const open = [
      { rental_id: 51, amount: 100, status: 'pending', category: 'commission', incurred_on: '2026-11-12', rentalStatus: 'active', fullyPaid: true, fullyPaidOn: '2026-11-12', confirmedOn: '2026-11-12' },
      { rental_id: 49, amount: 200, status: 'pending', category: 'commission', incurred_on: '2026-11-17', rentalStatus: 'approved', fullyPaid: true, fullyPaidOn: '2026-11-17', confirmedOn: '2026-11-17' },
      { rental_id: 24, amount: 500, status: 'pending', category: 'commission', incurred_on: '2026-10-23', rentalStatus: 'returned', fullyPaid: true, fullyPaidOn: '2026-10-25', confirmedOn: '2026-10-23' },
      { rental_id: 99, amount: 300, status: 'void', category: 'commission', incurred_on: '2026-11-17', rentalStatus: 'completed', completedOn: '2026-11-20' },
    ]
    const done = [
      { ...open[0], rentalStatus: 'completed', completedOn: '2026-11-20', fullyPaid: true, fullyPaidOn: '2026-11-12' },
      { ...open[1], rentalStatus: 'completed', completedOn: '2026-11-22', fullyPaid: true, fullyPaidOn: '2026-11-17' },
      { ...open[2], rentalStatus: 'completed', completedOn: '2026-10-28', fullyPaid: true, fullyPaidOn: '2026-10-25' },
      open[3],
    ]
    const doneUnpaid = [
      { ...open[0], rentalStatus: 'completed', completedOn: '2026-11-20', fullyPaid: false },
      { ...open[1], rentalStatus: 'completed', completedOn: '2026-11-22', fullyPaid: false },
      { ...open[2], rentalStatus: 'completed', completedOn: '2026-10-28', fullyPaid: false },
      open[3],
    ]

    expect([...rentalSaleDates(payments)]).toEqual([[51, '2026-11-12'], [49, '2026-11-17'], [24, '2026-10-20']])
    expect(salesByDay(payments, ['2026-11-12', '2026-11-17', '2026-11-20', '2026-10-20', '2026-10-23', '2026-10-25'], open)).toEqual([
      { label: '2026-11-12', value: 900 },
      { label: '2026-11-17', value: 1800 },
      { label: '2026-11-20', value: 0 },
      { label: '2026-10-20', value: 3600 },
      { label: '2026-10-23', value: 0 },
      { label: '2026-10-25', value: 500 },
    ])
    expect(salesByDay(payments, ['2026-11-12', '2026-11-17', '2026-11-20', '2026-10-25'], done)).toEqual([
      { label: '2026-11-12', value: 900 },
      { label: '2026-11-17', value: 1800 },
      { label: '2026-11-20', value: 0 },
      { label: '2026-10-25', value: 500 },
    ])
    expect(actualSalesOn(payments, open, '2026-11-01', '2026-11-30')).toBe(2700)
    expect(actualSalesOn(payments, doneUnpaid, '2026-11-01', '2026-11-30')).toBe(3000)
    expect(actualSalesOn(payments, done, '2026-11-01', '2026-11-30')).toBe(2700)
    expect(actualSalesOn(payments, done, '1970-01-01', '2026-11-30')).toBe(6800)
    expect(actualSalesOn(payments, [{ ...done[0], fullyPaidOn: '2026-11-25' }], '2026-11-20', '2026-11-20')).toBe(0)
    expect(actualSalesOn(payments, [{ ...done[0], fullyPaidOn: '2026-11-25' }], '2026-11-25', '2026-11-25')).toBe(-100)
    expect(actualSalesOn(payments, [{ ...open[0], rentalStatus: 'paid' }], '2026-11-12', '2026-11-12')).toBe(1000)
    expect(actualSalesOn(payments, [{ ...open[0], confirmedOn: '2026-11-18' }], '2026-11-12', '2026-11-12')).toBe(1000)
    expect(actualSalesOn(payments, [{ ...open[0], confirmedOn: '2026-11-18' }], '2026-11-18', '2026-11-18')).toBe(-100)
  })

  it('counts a booking on its rental days, including the days that fall in the next month', () => {
    const payments = [
      {
        rental_id: 71,
        amount: 2295,
        status: 'paid' as const,
        paid_at: '2026-12-26T02:00:00.000Z',
        metadata: { includesDeposit: true, depositAmount: 500 },
        rentalStartsOn: '2027-01-01',
        rentalEndsOn: '2027-01-04',
        rentalStatus: 'approved',
      },
      {
        rental_id: 72,
        amount: 2750,
        status: 'paid' as const,
        paid_at: '2026-12-31T02:00:00.000Z',
        metadata: { includesDeposit: true, depositAmount: 500 },
        rentalStartsOn: '2026-12-31',
        rentalEndsOn: '2027-01-03',
        rentalStatus: 'approved',
      },
    ]
    const expenses = [
      { rental_id: 71, amount: 300, status: 'pending', category: 'commission', incurred_on: '2026-12-27', rentalStatus: 'approved', fullyPaid: true, fullyPaidOn: '2027-01-01', confirmedOn: '2026-12-27', rentalStartsOn: '2027-01-01', rentalEndsOn: '2027-01-04' },
      { rental_id: 72, amount: 300, status: 'pending', category: 'commission', incurred_on: '2026-12-31', rentalStatus: 'approved', fullyPaid: true, fullyPaidOn: '2026-12-31', confirmedOn: '2026-12-31', rentalStartsOn: '2026-12-31', rentalEndsOn: '2027-01-03' },
    ]

    expect(actualSalesOn(payments, expenses, '2026-12-01', '2026-12-31')).toBe(650)
    expect(actualSalesOn(payments, expenses, '2027-01-01', '2027-01-31')).toBe(2795)
    expect(actualSalesOn(payments, expenses, '2027-01-01', '2027-01-02')).toBe(2296.67)
    expect(salesByDay(payments, ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'], expenses)).toEqual([
      { label: '2026-12-31', value: 650 },
      { label: '2027-01-01', value: 1148.34 },
      { label: '2027-01-02', value: 1148.33 },
      { label: '2027-01-03', value: 498.33 },
    ])
  })

  it('accepts the rental list groups and rejects unknown ones', () => {
    expect(adminRentalListQuerySchema.parse({ group: 'upcoming' })).toMatchObject({ group: 'upcoming', page: 1, pageSize: 10 })
    for (const group of ['active', 'done', 'cancelled']) {
      expect(adminRentalListQuerySchema.safeParse({ group }).success).toBe(true)
    }
    expect(adminRentalListQuerySchema.safeParse({ group: 'pending' }).success).toBe(false)
    expect(adminRentalListQuerySchema.safeParse({ group: 'active', status: 'approved' }).success).toBe(true)
  })

  it('counts a booked rental as upcoming before pickup and active once the pickup time passes', () => {
    const rental = {
      status: 'approved' as const,
      starts_on: '2026-11-17',
      ends_on: '2026-11-19',
      pickup_at: '2026-11-17T01:30:00.000Z',
      return_at: '2026-11-19T01:30:00.000Z',
    }
    const kpisAt = (now: string) => buildKpis({ payments: [], rentals: [rental], expenses: [], products: [], customerCount: 0, today: now.slice(0, 10), now: new Date(now) })

    expect(kpisAt('2026-11-17T01:29:00.000Z')).toMatchObject({ upcomingRentals: 1, activeRentals: 0 })
    expect(kpisAt('2026-11-17T01:30:00.000Z')).toMatchObject({ upcomingRentals: 0, activeRentals: 1 })
    expect(kpisAt('2026-11-19T01:30:00.000Z')).toMatchObject({ upcomingRentals: 0, activeRentals: 0 })
  })

  it('names the group a booking is in right now', () => {
    const window = { starts_on: '2026-11-17', ends_on: '2026-11-19', pickup_at: '2026-11-17T01:30:00.000Z', return_at: '2026-11-19T01:30:00.000Z' }
    const before = new Date('2026-11-16T00:00:00.000Z')
    const during = new Date('2026-11-18T02:00:00.000Z')
    const after = new Date('2026-11-20T00:00:00.000Z')

    expect(adminRentalGroupOf({ ...window, status: 'approved' }, before)).toBe('upcoming')
    expect(adminRentalGroupOf({ ...window, status: 'approved' }, during)).toBe('active')
    expect(adminRentalGroupOf({ ...window, status: 'approved' }, after)).toBeNull()
    expect(adminRentalGroupOf({ ...window, status: 'overdue' }, after)).toBe('active')
    expect(adminRentalGroupOf({ ...window, status: 'completed' }, during)).toBe('done')
    expect(adminRentalGroupOf({ ...window, status: 'returned' }, during)).toBe('done')
    expect(adminRentalGroupOf({ ...window, status: 'cancelled' }, during)).toBe('cancelled')
    expect(adminRentalGroupOf({ ...window, status: 'rejected' }, before)).toBe('cancelled')
    expect(adminRentalGroupOf({ ...window, status: 'pending' }, before)).toBeNull()
    expect(adminRentalGroupOf({ ...window, status: 'draft' }, during)).toBeNull()
  })
})
