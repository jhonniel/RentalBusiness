import { describe, expect, it } from 'vitest'
import { addCalendarDays } from '../../utils/expense'
import {
  advanceReturnByHours,
  businessDateTimeToUtc,
  calendarDayOverlapsWindow,
  defaultRentalReturnOn,
  formatPickupClock,
  formatRentalReturnLabel,
  isPastBusinessDateTime,
  normalizePickupTime,
  rentalPeriodDays,
  rentalScheduleChange,
  resolveHourlyRentalWindow,
  resolveRentalWindow,
} from '../../utils/rental-window'

describe('empty booking dates', () => {
  it('does not throw while a date picker is cleared', () => {
    expect(addCalendarDays('', 1)).toBe('')
    expect(defaultRentalReturnOn('')).toBe('')
    expect(resolveRentalWindow({ startsOn: '', endsOn: '2026-10-29', pickupTime: '10:00' })).toMatchObject({
      days: 0,
      pickupAt: '',
      returnAt: '',
    })
    expect(resolveRentalWindow({ startsOn: '2026-10-28', endsOn: '', pickupTime: '10:00' })).toMatchObject({
      endsOn: '2026-10-29',
      days: 1,
    })
    expect(formatRentalReturnLabel('', '10:00')).toBe('after you choose the dates')
    expect(addCalendarDays('2026-10-31', 1)).toBe('2026-11-01')
  })
})

describe('hourly rental window', () => {
  it('returns the kit that many hours after pickup, including after midnight', () => {
    expect(resolveHourlyRentalWindow({
      startsOn: '2026-11-20',
      pickupTime: '09:00',
      hours: 3,
    })).toMatchObject({
      endsOn: '2026-11-20',
      hours: 3,
      returnAt: '2026-11-20T04:00:00.000Z',
    })
    expect(resolveHourlyRentalWindow({
      startsOn: '2026-11-20',
      pickupTime: '20:00',
      hours: 5,
    })).toMatchObject({
      endsOn: '2026-11-21',
      hours: 5,
      returnAt: '2026-11-20T17:00:00.000Z',
    })
  })

  it('advances an existing return by hours for extensions, including overnight', () => {
    expect(advanceReturnByHours('2026-11-20T04:00:00.000Z', 2)).toMatchObject({
      hours: 2,
      returnAt: '2026-11-20T06:00:00.000Z',
      endsOn: '2026-11-20',
    })
    expect(advanceReturnByHours('2026-11-20T15:00:00.000Z', 4)).toMatchObject({
      hours: 4,
      returnAt: '2026-11-20T19:00:00.000Z',
      endsOn: '2026-11-21',
    })
  })
})

describe('rental pickup and return window', () => {
  it('returns the kit at the same clock time on the last day', () => {
    const window = resolveRentalWindow({
      startsOn: '2026-10-05',
      endsOn: '2026-10-10',
      pickupTime: '13:00',
    })

    expect(window.days).toBe(5)
    expect(window.pickupAt).toBe('2026-10-05T05:00:00.000Z')
    expect(window.returnAt).toBe('2026-10-10T05:00:00.000Z')
    expect(formatRentalReturnLabel(window.endsOn, window.pickupTime)).toBe('10 Oct 2026 at 1:00 PM')
    expect(formatPickupClock('13:00')).toBe('1:00 PM')
  })

  it('treats a same-day booking as one 24-hour rental', () => {
    const window = resolveRentalWindow({
      startsOn: '2026-10-05',
      endsOn: '2026-10-05',
      pickupTime: '13:00',
    })

    expect(window.endsOn).toBe('2026-10-06')
    expect(window.days).toBe(1)
    expect(rentalPeriodDays('2026-10-05', '2026-10-06')).toBe(1)
    expect(businessDateTimeToUtc('2026-10-05', '13:00')).toBe('2026-10-05T05:00:00.000Z')
    expect(calendarDayOverlapsWindow('2026-10-05', window.pickupAt, window.returnAt)).toBe(true)
    expect(calendarDayOverlapsWindow('2026-10-06', window.pickupAt, window.returnAt)).toBe(true)
    expect(calendarDayOverlapsWindow('2026-10-07', window.pickupAt, window.returnAt)).toBe(false)
  })

  it('rejects a pickup time that has already passed today', () => {
    expect(isPastBusinessDateTime('2026-10-05', '13:00', new Date('2026-10-05T06:00:00.000Z'))).toBe(true)
    expect(isPastBusinessDateTime('2026-10-05', '13:00', new Date('2026-10-05T04:00:00.000Z'))).toBe(false)
    expect(isPastBusinessDateTime('2026-10-06', '09:00', new Date('2026-10-05T20:00:00.000Z'))).toBe(false)
  })

  it('maps midnight backfills to the default shop pickup slot', () => {
    expect(normalizePickupTime('00:00')).toBe('09:00')
    expect(normalizePickupTime('13:00')).toBe('13:00')
  })

  it('describes a pickup or return change and stays quiet when the schedule is the same', () => {
    const booked = { startsOn: '2026-11-15', endsOn: '2026-11-16', pickupTime: '09:00' }

    expect(rentalScheduleChange(booked, { ...booked })).toBeNull()
    expect(rentalScheduleChange(booked, { startsOn: '2026-11-28', endsOn: '2026-11-29', pickupTime: '09:00' }))
      .toBe('pickup 15 Nov 2026 at 9:00 AM → 28 Nov 2026 at 9:00 AM; return 16 Nov 2026 at 9:00 AM → 29 Nov 2026 at 9:00 AM')
    expect(rentalScheduleChange(booked, { ...booked, endsOn: '2026-11-18' }))
      .toBe('return 16 Nov 2026 at 9:00 AM → 18 Nov 2026 at 9:00 AM')
    expect(rentalScheduleChange(booked, { ...booked, pickupTime: '13:30' }))
      .toBe('pickup 15 Nov 2026 at 9:00 AM → 15 Nov 2026 at 1:30 PM; return 16 Nov 2026 at 9:00 AM → 16 Nov 2026 at 1:30 PM')
  })
})
