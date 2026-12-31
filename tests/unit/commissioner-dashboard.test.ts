import { describe, expect, it } from 'vitest'
import { commissionerDashboardCharts, commissionerDashboardCounts } from '../../utils/commissioner-dashboard'

describe('commissioner dashboard counts', () => {
  it('counts pending, awaiting payment, and today pickup without cancelled bookings', () => {
    const now = new Date('2026-12-30T02:00:00.000Z')
    const counts = commissionerDashboardCounts([
      {
        status: 'pending',
        startsOn: '2026-12-31',
        endsOn: '2027-01-01',
        pickupAt: '2026-12-31T01:00:00.000Z',
        returnAt: '2027-01-01T01:00:00.000Z',
      },
      {
        status: 'awaiting_payment',
        startsOn: '2026-12-30',
        endsOn: '2026-12-31',
        pickupAt: '2026-12-30T01:00:00.000Z',
        returnAt: '2026-12-31T01:00:00.000Z',
      },
      {
        status: 'cancelled',
        startsOn: '2026-12-30',
        endsOn: '2026-12-31',
        pickupAt: '2026-12-30T01:00:00.000Z',
        returnAt: '2026-12-31T01:00:00.000Z',
      },
    ], now)

    expect(counts.pending).toBe(1)
    expect(counts.awaitingPayment).toBe(1)
    expect(counts.pickupsToday).toBe(1)
  })
})

describe('commissioner dashboard charts', () => {
  it('builds line, bar, and ring series from that commissioner bookings only', () => {
    const now = new Date('2026-12-30T02:00:00.000Z')
    const charts = commissionerDashboardCharts([
      {
        status: 'pending',
        createdAt: '2026-12-30T01:00:00.000Z',
        commissionAmount: 200,
        productName: 'Starlink Mini',
      },
      {
        status: 'approved',
        createdAt: '2026-12-28T01:00:00.000Z',
        commissionAmount: 350,
        productName: 'Starlink Mini',
      },
      {
        status: 'cancelled',
        createdAt: '2026-12-29T01:00:00.000Z',
        commissionAmount: 150,
        productName: 'Camera',
      },
      {
        status: 'completed',
        createdAt: '2026-11-04T01:00:00.000Z',
        commissionAmount: 100,
        productName: 'Camera',
      },
    ], {
      unclaimedAmount: 350,
      collectedAmount: 100,
      waitingAmount: 200,
    }, now)

    expect(charts.bookingsByDay).toHaveLength(14)
    expect(charts.bookingsByDay.at(-1)?.value).toBe(1)
    expect(charts.commissionByDay.at(-1)?.value).toBe(200)
    expect(charts.bookingsByMonth.at(-1)?.value).toBe(2)
    expect(charts.statusBars.find(point => point.key === 'cancelled')?.value).toBe(1)
    expect(charts.equipmentBars[0]).toEqual({ key: 'Starlink Mini', label: 'Starlink Mini', value: 2 })
    expect(charts.equipmentBars.some(point => point.label === 'Camera' && point.value === 1)).toBe(true)
    expect(charts.statusRing.some(point => point.label === 'Pending' && point.value === 1)).toBe(true)
    expect(charts.commissionRing).toEqual([
      { label: 'Unclaimed', value: 350 },
      { label: 'Collected', value: 100 },
      { label: 'Waiting', value: 200 },
    ])
  })

  it('still returns line, bar, and ring series when there are no bookings', () => {
    const charts = commissionerDashboardCharts([], {
      unclaimedAmount: 0,
      collectedAmount: 0,
      waitingAmount: 0,
    }, new Date('2026-12-30T02:00:00.000Z'))

    expect(charts.bookingsByDay).toHaveLength(14)
    expect(charts.commissionByDay).toHaveLength(14)
    expect(charts.bookingsByMonth).toHaveLength(6)
    expect(charts.statusBars.length).toBeGreaterThan(0)
    expect(charts.equipmentBars).toEqual([{ key: 'none', label: 'No bookings', value: 0 }])
    expect(charts.statusRing.length).toBeGreaterThan(0)
    expect(charts.commissionRing).toEqual([
      { label: 'Unclaimed', value: 0 },
      { label: 'Collected', value: 0 },
      { label: 'Waiting', value: 0 },
    ])
  })

  it('keeps chart series when a booking is missing a created date or product name', () => {
    const charts = commissionerDashboardCharts([
      {
        status: 'pending',
        createdAt: null,
        commissionAmount: 200,
        productName: null,
      },
      {
        status: 'approved',
        createdAt: 'not-a-date',
        commissionAmount: 150,
        productName: '  ',
      },
    ], {
      unclaimedAmount: 0,
      collectedAmount: 0,
      waitingAmount: 350,
    }, new Date('2026-12-30T02:00:00.000Z'))

    expect(charts.bookingsByDay.every(point => point.value === 0)).toBe(true)
    expect(charts.statusBars.find(point => point.key === 'pending')?.value).toBe(1)
    expect(charts.equipmentBars).toEqual([{ key: 'Equipment', label: 'Equipment', value: 2 }])
  })
})
