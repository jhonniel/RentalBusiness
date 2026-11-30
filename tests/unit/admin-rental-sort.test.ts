import { describe, expect, it } from 'vitest'
import {
  adminRentalSortBucket,
  adminRentalSortOldestFirst,
  compareAdminRentalsForList,
} from '../../utils/admin-rental-sort'

describe('admin rental list sort', () => {
  it('buckets pending, ongoing/active, completed, then cancelled', () => {
    expect(adminRentalSortBucket('pending')).toBe(1)
    expect(adminRentalSortBucket('awaiting_payment')).toBe(1)
    expect(adminRentalSortBucket('draft')).toBe(1)
    expect(adminRentalSortBucket('active')).toBe(2)
    expect(adminRentalSortBucket('overdue')).toBe(2)
    expect(adminRentalSortBucket('approved')).toBe(2)
    expect(adminRentalSortBucket('completed')).toBe(3)
    expect(adminRentalSortBucket('returned')).toBe(3)
    expect(adminRentalSortBucket('cancelled')).toBe(4)
    expect(adminRentalSortBucket('rejected')).toBe(4)
  })

  it('uses oldest-first only for pending and ongoing/active', () => {
    expect(adminRentalSortOldestFirst('pending')).toBe(true)
    expect(adminRentalSortOldestFirst('active')).toBe(true)
    expect(adminRentalSortOldestFirst('completed')).toBe(false)
    expect(adminRentalSortOldestFirst('cancelled')).toBe(false)
  })

  it('orders status buckets, then date direction within each bucket', () => {
    const rows = [
      { id: 4, status: 'cancelled', createdAt: '2026-11-20T00:00:00.000Z' },
      { id: 3, status: 'completed', createdAt: '2026-11-10T00:00:00.000Z' },
      { id: 2, status: 'active', createdAt: '2026-11-18T00:00:00.000Z' },
      { id: 1, status: 'pending', createdAt: '2026-11-15T00:00:00.000Z' },
      { id: 5, status: 'pending', createdAt: '2026-11-12T00:00:00.000Z' },
      { id: 6, status: 'active', createdAt: '2026-11-11T00:00:00.000Z' },
      { id: 7, status: 'completed', createdAt: '2026-11-19T00:00:00.000Z' },
      { id: 8, status: 'cancelled', createdAt: '2026-11-21T00:00:00.000Z' },
    ]

    expect([...rows].sort(compareAdminRentalsForList).map(row => row.id)).toEqual([
      5, // oldest pending
      1, // newer pending
      6, // oldest active
      2, // newer active
      7, // newest completed
      3, // older completed
      8, // newest cancelled
      4, // older cancelled
    ])
  })
})
