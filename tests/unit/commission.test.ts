import { describe, expect, it } from 'vitest'
import { buildCommissionerRankings, canAcceptCommissionerBooking, canCollectCommission, canConfirmCommissionerBooking, canReleaseCommissionerBooking, commissionAmount, commissionDeductedFromSale, commissionerPayoutLabel, commissionPayoutFromStatuses, commissionStillToRecord, isCommissionEarned, isWaitingCommission, sortCommissionerRanksByLinkedCustomers, summarizeCommissions } from '../../utils/commission'

describe('commission', () => {
  it('takes commission off the sale once the booking is fully paid and confirmed, even before it is done', () => {
    expect(commissionDeductedFromSale('paid', true)).toBe(false)
    expect(commissionDeductedFromSale('approved', true)).toBe(true)
    expect(commissionDeductedFromSale('active', true)).toBe(true)
    expect(commissionDeductedFromSale('returned', true)).toBe(true)
    expect(commissionDeductedFromSale('completed', false)).toBe(false)
    expect(commissionDeductedFromSale('completed', true)).toBe(true)
    expect(commissionDeductedFromSale('approved', false)).toBe(false)
    expect(commissionDeductedFromSale('cancelled', true)).toBe(false)
  })

  it('uses the equipment daily rate for each rented day and unit', () => {
    expect(commissionAmount(150, '2026-10-20', '2026-10-21', 1)).toBe(150)
    expect(commissionAmount(150, '2026-10-20', '2026-10-22', 2)).toBe(600)
    expect(commissionAmount(0, '2026-10-20', '2026-10-23', 1)).toBe(0)
  })

  it('lets a commissioner release a hold before it is paid', () => {
    expect(canReleaseCommissionerBooking('pending')).toBe(true)
    expect(canReleaseCommissionerBooking('awaiting_payment')).toBe(true)
    expect(canReleaseCommissionerBooking('paid')).toBe(false)
    expect(canReleaseCommissionerBooking('cancelled')).toBe(false)
  })

  it('earns a commission once the booking is approved', () => {
    expect(isCommissionEarned('approved')).toBe(true)
    expect(isCommissionEarned('active')).toBe(true)
    expect(isCommissionEarned('completed')).toBe(true)
    expect(isCommissionEarned('paid')).toBe(false)
    expect(isCommissionEarned('pending')).toBe(false)
    expect(isCommissionEarned('cancelled')).toBe(false)
    expect(canCollectCommission('pending', 'approved')).toBe(true)
    expect(canCollectCommission('pending', 'pending')).toBe(false)
    expect(canCollectCommission('paid', 'completed')).toBe(false)
  })

  it('records only what is not yet collected', () => {
    expect(commissionStillToRecord(300, 0)).toBe(300)
    expect(commissionStillToRecord(500, 300)).toBe(200)
    expect(commissionStillToRecord(300, 300)).toBe(0)
    expect(commissionStillToRecord(200, 300)).toBe(0)
  })

  it('sums unclaimed and collected commissions per commissioner, unclaimed first', () => {
    const base = {
      earnedOn: '2026-10-18',
      collectedAt: null,
      rental: { uuid: 'r', code: 'JRY-20261015-00026', pickupAt: null, returnAt: null, equipment: 'Starlink Mini' },
    }
    const ana = { uuid: '11111111-1111-4111-8111-111111111111', firstName: 'Ana', lastName: 'Reyes' }
    const ben = { uuid: '22222222-2222-4222-8222-222222222222', firstName: 'Ben', lastName: 'Cruz' }
    const summary = summarizeCommissions([
      { ...base, uuid: 'a', amount: 200, status: 'unclaimed', commissioner: ana },
      { ...base, uuid: 'b', amount: 300, status: 'collected', commissioner: ana },
      { ...base, uuid: 'c', amount: 500, status: 'unclaimed', commissioner: ben },
      { ...base, uuid: 'd', amount: 100, status: 'unclaimed', commissioner: ben },
    ])

    expect(summary.map(person => person.firstName)).toEqual(['Ben', 'Ana'])
    expect(summary[0]).toMatchObject({ unclaimedAmount: 600, collectedAmount: 0, unclaimedCount: 2 })
    expect(summary[1]).toMatchObject({ unclaimedAmount: 200, collectedAmount: 300, unclaimedCount: 1 })
  })

  it('ranks commissioners by commission amount and linked customers', () => {
    const base = {
      earnedOn: '2026-10-15',
      collectedAt: null as string | null,
      rental: { uuid: 'r', code: 'JRY-20261015-00026', pickupAt: null, returnAt: null, equipment: 'Starlink Mini' },
    }
    const ana = { uuid: '11111111-1111-4111-8111-111111111111', firstName: 'Ana', lastName: 'Reyes' }
    const ben = { uuid: '22222222-2222-4222-8222-222222222222', firstName: 'Ben', lastName: 'Cruz' }
    const cam = { uuid: '33333333-3333-4333-8333-333333333333', firstName: 'Cam', lastName: 'Diaz' }
    const ranks = buildCommissionerRankings(
      [ana, ben, cam],
      [
        { ...base, uuid: 'a', amount: 200, status: 'unclaimed', commissioner: ana },
        { ...base, uuid: 'b', amount: 300, status: 'collected', commissioner: ana },
        { ...base, uuid: 'c', amount: 100, status: 'unclaimed', commissioner: ben },
      ],
      new Map([
        [ana.uuid, 1],
        [ben.uuid, 4],
        [cam.uuid, 2],
      ]),
    )

    expect(ranks.map(person => person.firstName)).toEqual(['Ana', 'Ben', 'Cam'])
    expect(ranks[0]).toMatchObject({ commissionAmount: 500, bookings: 2, linkedCustomers: 1 })
    expect(ranks[1]).toMatchObject({ commissionAmount: 100, bookings: 1, linkedCustomers: 4 })
    expect(ranks[2]).toMatchObject({ commissionAmount: 0, bookings: 0, linkedCustomers: 2 })

    expect(sortCommissionerRanksByLinkedCustomers(ranks).map(person => person.firstName))
      .toEqual(['Ben', 'Cam', 'Ana'])
  })

  it('treats a pending commission expense as unclaimed even after part was collected', () => {
    expect(commissionPayoutFromStatuses(['paid', 'pending'])).toBe('unclaimed')
    expect(commissionPayoutFromStatuses(['paid'])).toBe('collected')
    expect(commissionPayoutFromStatuses([])).toBe('not_recorded')
  })

  it('counts a booking as waiting until it is approved', () => {
    expect(isWaitingCommission('pending', 200)).toBe(true)
    expect(isWaitingCommission('paid', 200)).toBe(true)
    expect(isWaitingCommission('approved', 200)).toBe(false)
    expect(isWaitingCommission('cancelled', 200)).toBe(false)
    expect(commissionerPayoutLabel('not_recorded', 'draft')).toBe('After approval')
    expect(commissionerPayoutLabel('unclaimed', 'completed')).toBe('Unclaimed')
    expect(commissionerPayoutLabel('collected', 'completed')).toBe('Collected')
  })

  it('lets a commissioner accept a pending booking and confirm it after payment', () => {
    expect(canAcceptCommissionerBooking('pending')).toBe(true)
    expect(canAcceptCommissionerBooking('awaiting_payment')).toBe(false)
    expect(canConfirmCommissionerBooking({
      status: 'paid',
      totalAmount: 1000,
      depositAmount: 0,
    })).toBe(true)
    expect(canConfirmCommissionerBooking({
      status: 'awaiting_payment',
      totalAmount: 0,
      depositAmount: 0,
      voucher: { code: 'SAVE' },
    })).toBe(true)
    expect(canConfirmCommissionerBooking({
      status: 'awaiting_payment',
      totalAmount: 1000,
      depositAmount: 0,
    })).toBe(false)
    expect(canConfirmCommissionerBooking({
      status: 'pending',
      totalAmount: 1000,
      depositAmount: 0,
    })).toBe(false)
  })
})
