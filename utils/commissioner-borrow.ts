import { CANCELLED_RENTAL_STATUSES, DONE_RENTAL_STATUSES } from './constants'
import { isDeviceAssignmentHolding } from './registered-device'

export const COMMISSIONER_BORROW_SETUP_MESSAGE
  = 'Paste supabase/migrations/20261230140000_commissioner_device_borrows.sql in Supabase to request a device from another commissioner.'

export const COMMISSIONER_BORROW_STATUSES = ['pending', 'approved', 'declined', 'cancelled'] as const
export type CommissionerBorrowStatus = (typeof COMMISSIONER_BORROW_STATUSES)[number]

const CLOSED = new Set<string>([...CANCELLED_RENTAL_STATUSES, ...DONE_RENTAL_STATUSES])

export function canRequestCommissionerBorrow(status: string) {
  return !CLOSED.has(status) && status !== 'draft'
}

export function borrowWindowsOverlap(
  startA?: string | null,
  endA?: string | null,
  startB?: string | null,
  endB?: string | null,
) {
  const aStart = Date.parse(String(startA || ''))
  const aEnd = Date.parse(String(endA || ''))
  const bStart = Date.parse(String(startB || ''))
  const bEnd = Date.parse(String(endB || ''))
  if ([aStart, aEnd, bStart, bEnd].some(Number.isNaN)) {
    return false
  }
  return aStart < bEnd && aEnd > bStart
}

export function borrowHoldIsOpen(rental: {
  status?: string | null
  ends_on?: string | null
  endsOn?: string | null
  return_at?: string | null
  returnAt?: string | null
} | null | undefined) {
  return isDeviceAssignmentHolding(rental)
}

export function peerDeviceAvailability(input: {
  assetStatus?: string | null
  holding?: boolean
  reserved?: boolean
}) {
  if (input.holding) {
    return 'rented' as const
  }
  if (input.reserved) {
    return 'reserved' as const
  }
  if (input.assetStatus === 'available') {
    return 'available' as const
  }
  return 'unavailable' as const
}
