import { SHOP_APPROVED_RENTAL_STATUSES } from './constants'

export const RETURNING_CLIENT_MIN_BOOKINGS = 2

/** Colour of the verified badge, from how many bookings the customer has. */
export const VERIFIED_TIERS = ['blue', 'green', 'gold'] as const
export type VerifiedTier = (typeof VERIFIED_TIERS)[number]

export const VERIFIED_GREEN_MIN_BOOKINGS = 2
export const VERIFIED_GOLD_MIN_BOOKINGS = 5

/** Bookings that never became real, so they earn no badge. */
const NOT_A_BOOKING = new Set<string>(['draft', 'cancelled', 'rejected'])
const SHOP_APPROVED = new Set<string>(SHOP_APPROVED_RENTAL_STATUSES)

export interface CustomerBadges {
  /** Two or more real bookings. Shown on the avatar. */
  returningClient: boolean
  /** At least one booking the shop approved. Shown after the name. */
  verifiedClient: boolean
  /** Colour of the verified badge. Null when the customer is not verified. */
  verifiedTier: VerifiedTier | null
  bookingCount: number
}

/** 1 booking is blue, 2 to 4 is green, 5 or more is gold. */
export function verifiedTierForBookings(bookingCount: number): VerifiedTier {
  if (bookingCount >= VERIFIED_GOLD_MIN_BOOKINGS) {
    return 'gold'
  }
  if (bookingCount >= VERIFIED_GREEN_MIN_BOOKINGS) {
    return 'green'
  }
  return 'blue'
}

/** The single rule for customer badges, from the statuses of that customer's bookings. */
export function customerBadgesFromStatuses(statuses: readonly string[] = []): CustomerBadges {
  const bookings = statuses.filter(status => !NOT_A_BOOKING.has(status))
  const verifiedClient = bookings.some(status => SHOP_APPROVED.has(status))
  return {
    returningClient: bookings.length >= RETURNING_CLIENT_MIN_BOOKINGS,
    verifiedClient,
    verifiedTier: verifiedClient ? verifiedTierForBookings(bookings.length) : null,
    bookingCount: bookings.length,
  }
}
