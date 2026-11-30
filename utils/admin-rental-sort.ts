import type { RentalStatus } from './constants'

/** Waiting for admin/customer action — oldest first on the admin Rentals list. */
export const ADMIN_RENTAL_SORT_PENDING = ['draft', 'pending', 'awaiting_payment'] as const satisfies readonly RentalStatus[]

/** Booked, out, or overdue — oldest first on the admin Rentals list. */
export const ADMIN_RENTAL_SORT_ACTIVE = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue'] as const satisfies readonly RentalStatus[]

/** Returned / completed — newest first on the admin Rentals list. */
export const ADMIN_RENTAL_SORT_DONE = ['returned', 'completed'] as const satisfies readonly RentalStatus[]

/** Cancelled / rejected — newest first on the admin Rentals list. */
export const ADMIN_RENTAL_SORT_CANCELLED = ['cancelled', 'rejected'] as const satisfies readonly RentalStatus[]

export type AdminRentalSortBucket = 1 | 2 | 3 | 4 | 5

/** 1 pending → 2 ongoing/active → 3 completed → 4 cancelled. */
export function adminRentalSortBucket(status: string): AdminRentalSortBucket {
  if ((ADMIN_RENTAL_SORT_PENDING as readonly string[]).includes(status)) {
    return 1
  }
  if ((ADMIN_RENTAL_SORT_ACTIVE as readonly string[]).includes(status)) {
    return 2
  }
  if ((ADMIN_RENTAL_SORT_DONE as readonly string[]).includes(status)) {
    return 3
  }
  if ((ADMIN_RENTAL_SORT_CANCELLED as readonly string[]).includes(status)) {
    return 4
  }
  return 5
}

export function adminRentalSortOldestFirst(status: string): boolean {
  const bucket = adminRentalSortBucket(status)
  return bucket === 1 || bucket === 2
}

/** Stable compare for admin Rentals: status buckets, then date direction, then id. */
export function compareAdminRentalsForList(
  left: { status: string, createdAt: string, id: number },
  right: { status: string, createdAt: string, id: number },
): number {
  const bucketDelta = adminRentalSortBucket(left.status) - adminRentalSortBucket(right.status)
  if (bucketDelta !== 0) {
    return bucketDelta
  }

  const leftTime = Date.parse(left.createdAt)
  const rightTime = Date.parse(right.createdAt)
  const timeDelta = adminRentalSortOldestFirst(left.status)
    ? leftTime - rightTime
    : rightTime - leftTime
  if (timeDelta !== 0) {
    return timeDelta
  }

  return left.id - right.id
}
