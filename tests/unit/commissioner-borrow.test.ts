import { describe, expect, it } from 'vitest'
import {
  borrowWindowsOverlap,
  canRequestCommissionerBorrow,
  peerDeviceAvailability,
} from '../../utils/commissioner-borrow'
import { customerNotificationHref } from '../../utils/notification'

describe('commissioner device borrows', () => {
  it('lets a commissioner request a borrow while the booking is still open', () => {
    expect(canRequestCommissionerBorrow('pending')).toBe(true)
    expect(canRequestCommissionerBorrow('approved')).toBe(true)
    expect(canRequestCommissionerBorrow('completed')).toBe(false)
    expect(canRequestCommissionerBorrow('cancelled')).toBe(false)
    expect(canRequestCommissionerBorrow('draft')).toBe(false)
  })

  it('treats overlapping pickup and return windows as busy', () => {
    expect(borrowWindowsOverlap(
      '2026-12-30T01:00:00.000Z',
      '2026-12-31T01:00:00.000Z',
      '2026-12-30T08:00:00.000Z',
      '2027-01-01T01:00:00.000Z',
    )).toBe(true)
    expect(borrowWindowsOverlap(
      '2026-12-30T01:00:00.000Z',
      '2026-12-31T01:00:00.000Z',
      '2026-12-31T01:00:00.000Z',
      '2027-01-01T01:00:00.000Z',
    )).toBe(false)
  })

  it('shows rented, reserved, available, or unavailable for another commissioner’s device', () => {
    expect(peerDeviceAvailability({ assetStatus: 'available', holding: true })).toBe('rented')
    expect(peerDeviceAvailability({ assetStatus: 'available', reserved: true })).toBe('reserved')
    expect(peerDeviceAvailability({ assetStatus: 'available' })).toBe('available')
    expect(peerDeviceAvailability({ assetStatus: 'maintenance' })).toBe('unavailable')
  })

  it('links borrow notices to the commissioner equipment or booking page', () => {
    expect(customerNotificationHref({ page: 'commissioner-equipment' })).toBe('/commissioner/equipment')
    expect(customerNotificationHref({
      page: 'commissioner-booking',
      rentalCode: 'JRY-20261015-00026',
    })).toBe('/commissioner/bookings/JRY-20261015-00026')
  })
})
