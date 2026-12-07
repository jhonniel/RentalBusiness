import { describe, expect, it } from 'vitest'
import { customerBadgesFromStatuses, verifiedTierForBookings } from '../../utils/customer-badges'

const NO_BADGES = { returningClient: false, verifiedClient: false, verifiedTier: null, bookingCount: 0 }

describe('customerBadgesFromStatuses', () => {
  it('gives no badge to a customer with no bookings', () => {
    expect(customerBadgesFromStatuses([])).toEqual(NO_BADGES)
    expect(customerBadgesFromStatuses()).toEqual(NO_BADGES)
  })

  it('marks a customer verified once the shop approved a booking', () => {
    expect(customerBadgesFromStatuses(['approved'])).toMatchObject({ verifiedClient: true, returningClient: false })
    expect(customerBadgesFromStatuses(['active'])).toMatchObject({ verifiedClient: true })
    expect(customerBadgesFromStatuses(['completed'])).toMatchObject({ verifiedClient: true })
  })

  it('does not verify bookings the shop has not approved yet', () => {
    expect(customerBadgesFromStatuses(['pending', 'awaiting_payment', 'paid'])).toEqual({
      verifiedClient: false,
      verifiedTier: null,
      returningClient: true,
      bookingCount: 3,
    })
  })

  it('marks a returning client at two real bookings, ongoing ones included', () => {
    expect(customerBadgesFromStatuses(['completed', 'approved'])).toEqual({
      returningClient: true,
      verifiedClient: true,
      verifiedTier: 'green',
      bookingCount: 2,
    })
    expect(customerBadgesFromStatuses(['completed'])).toMatchObject({ returningClient: false, bookingCount: 1 })
  })

  it('ignores drafts and cancelled or rejected bookings', () => {
    expect(customerBadgesFromStatuses(['draft', 'cancelled', 'rejected', 'completed'])).toEqual({
      returningClient: false,
      verifiedClient: true,
      verifiedTier: 'blue',
      bookingCount: 1,
    })
  })

  it('colours the verified badge by how many bookings the customer has', () => {
    const bookings = (count: number) => Array.from({ length: count }, () => 'completed')
    expect(customerBadgesFromStatuses(bookings(1)).verifiedTier).toBe('blue')
    expect(customerBadgesFromStatuses(bookings(2)).verifiedTier).toBe('green')
    expect(customerBadgesFromStatuses(bookings(3)).verifiedTier).toBe('green')
    expect(customerBadgesFromStatuses(bookings(4)).verifiedTier).toBe('green')
    expect(customerBadgesFromStatuses(bookings(5)).verifiedTier).toBe('gold')
    expect(customerBadgesFromStatuses(bookings(12)).verifiedTier).toBe('gold')
  })

  it('counts bookings still waiting on the shop toward the colour', () => {
    expect(customerBadgesFromStatuses(['completed', 'pending']).verifiedTier).toBe('green')
  })
})

describe('verifiedTierForBookings', () => {
  it('is blue at 1, green from 2 to 4, and gold from 5', () => {
    expect([1, 2, 3, 4, 5, 6].map(verifiedTierForBookings)).toEqual(['blue', 'green', 'green', 'green', 'gold', 'gold'])
  })
})
