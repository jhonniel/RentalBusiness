import { BUSINESS_TIMEZONE } from './constants'
import { calendarDateInZone, inclusiveDayCount, isPastBusinessDate, toDate } from './datetime'
import { addCalendarDays } from './expense'

export const DEFAULT_PICKUP_TIME = '09:00'
export const MIN_RENTAL_HOURS = 1
export const MAX_RENTAL_HOURS = 24
export const PICKUP_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

export function isPickupTime(value: string): boolean {
  return PICKUP_TIME_RE.test(value)
}

export function isShopPickupTime(value: string) {
  return pickupTimeSlots().includes(value)
}

export function normalizePickupTime(value?: string | null) {
  return value && isShopPickupTime(value) ? value : DEFAULT_PICKUP_TIME
}

export function pickupTimeSlots(fromHour = 8, toHour = 20, stepMinutes = 30): string[] {
  const slots: string[] = []
  for (let minutes = fromHour * 60; minutes <= toHour * 60; minutes += stepMinutes) {
    const hour = Math.floor(minutes / 60)
    const minute = minutes % 60
    slots.push(`${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`)
  }
  return slots
}

export function formatPickupClock(time: string): string {
  const [hourRaw, minute = '00'] = time.split(':')
  const hour = Number(hourRaw)
  if (Number.isNaN(hour)) {
    return time
  }

  const suffix = hour >= 12 ? 'PM' : 'AM'
  return `${hour % 12 || 12}:${minute} ${suffix}`
}

export function businessDateTimeToUtc(date: string, time: string): string {
  if (!isPickupTime(time)) {
    throw new TypeError('Choose a pickup time.')
  }

  return new Date(`${date}T${time}:00+08:00`).toISOString()
}

export function pickupTimeFromInstant(value: string | Date, timeZone: string = BUSINESS_TIMEZONE): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(toDate(value))
  const hour = parts.find(part => part.type === 'hour')?.value || '00'
  const minute = parts.find(part => part.type === 'minute')?.value || '00'
  return `${hour}:${minute}`
}

export function isPastBusinessDateTime(
  date: string,
  time: string,
  now: Date = new Date(),
): boolean {
  if (isPastBusinessDate(date, calendarDateInZone(now))) {
    return true
  }

  if (date > calendarDateInZone(now)) {
    return false
  }

  return businessDateTimeToUtc(date, time) <= now.toISOString()
}

export function rentalPeriodDays(startsOn: string, returnOn: string): number {
  const inclusive = inclusiveDayCount(startsOn, returnOn)
  return startsOn === returnOn ? Math.max(1, inclusive) : Math.max(1, inclusive - 1)
}

const CALENDAR_DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function isCalendarDate(value: unknown): value is string {
  return typeof value === 'string' && CALENDAR_DATE_RE.test(value) && addCalendarDays(value, 0) === value
}

export function resolveRentalWindow(input: {
  startsOn: string
  endsOn: string
  pickupTime: string
}) {
  const pickupTime = isPickupTime(input.pickupTime) ? input.pickupTime : DEFAULT_PICKUP_TIME
  if (!isCalendarDate(input.startsOn)) {
    return {
      startsOn: input.startsOn || '',
      endsOn: isCalendarDate(input.endsOn) ? input.endsOn : '',
      days: 0,
      pickupTime,
      pickupAt: '',
      returnAt: '',
    }
  }
  const endsOn = !isCalendarDate(input.endsOn) || input.endsOn <= input.startsOn
    ? addCalendarDays(input.startsOn, 1)
    : input.endsOn

  return {
    startsOn: input.startsOn,
    endsOn,
    days: rentalPeriodDays(input.startsOn, endsOn),
    pickupTime,
    pickupAt: businessDateTimeToUtc(input.startsOn, pickupTime),
    returnAt: businessDateTimeToUtc(endsOn, pickupTime),
  }
}

export function resolveHourlyRentalWindow(input: {
  startsOn: string
  pickupTime: string
  hours: number
}) {
  const pickupTime = isPickupTime(input.pickupTime) ? input.pickupTime : DEFAULT_PICKUP_TIME
  const hours = Math.min(MAX_RENTAL_HOURS, Math.max(MIN_RENTAL_HOURS, Math.trunc(input.hours) || MIN_RENTAL_HOURS))
  if (!isCalendarDate(input.startsOn)) {
    return {
      startsOn: input.startsOn || '',
      endsOn: '',
      days: 0,
      hours,
      pickupTime,
      pickupAt: '',
      returnAt: '',
      billingUnit: 'hour' as const,
    }
  }

  const pickupAt = businessDateTimeToUtc(input.startsOn, pickupTime)
  const returnAtDate = new Date(Date.parse(pickupAt) + hours * 3_600_000)
  const returnAt = returnAtDate.toISOString()

  return {
    startsOn: input.startsOn,
    endsOn: calendarDateInZone(returnAtDate),
    days: 0,
    hours,
    pickupTime,
    pickupAt,
    returnAt,
    billingUnit: 'hour' as const,
  }
}

/** Advance an existing return instant by whole hours (1–24). Used for hourly booking extensions. */
export function advanceReturnByHours(returnAt: string, hours: number) {
  const added = Math.min(MAX_RENTAL_HOURS, Math.max(MIN_RENTAL_HOURS, Math.trunc(hours) || MIN_RENTAL_HOURS))
  const next = new Date(Date.parse(returnAt) + added * 3_600_000)
  if (Number.isNaN(next.getTime())) {
    throw new TypeError('Choose a valid return time.')
  }
  return {
    hours: added,
    returnAt: next.toISOString(),
    endsOn: calendarDateInZone(next),
  }
}

export function defaultRentalReturnOn(startsOn: string, days = 1): string {
  return addCalendarDays(startsOn, Math.max(1, days))
}

export function calendarDayOverlapsWindow(date: string, pickupAt: string, returnAt: string) {
  const dayStart = businessDateTimeToUtc(date, '00:00')
  const dayEnd = businessDateTimeToUtc(addCalendarDays(date, 1), '00:00')
  return pickupAt < dayEnd && returnAt > dayStart
}

export interface RentalScheduleSnapshot {
  startsOn: string
  endsOn: string
  pickupTime: string
}

/** Says how the pickup and return moved, for the rental history. Null when the schedule stayed the same. */
export function rentalScheduleChange(previous: RentalScheduleSnapshot, next: RentalScheduleSnapshot): string | null {
  const timeChanged = previous.pickupTime !== next.pickupTime
  const parts: string[] = []
  if (timeChanged || previous.startsOn !== next.startsOn) {
    parts.push(`pickup ${formatRentalReturnLabel(previous.startsOn, previous.pickupTime)} → ${formatRentalReturnLabel(next.startsOn, next.pickupTime)}`)
  }
  if (timeChanged || previous.endsOn !== next.endsOn) {
    parts.push(`return ${formatRentalReturnLabel(previous.endsOn, previous.pickupTime)} → ${formatRentalReturnLabel(next.endsOn, next.pickupTime)}`)
  }
  return parts.length ? parts.join('; ') : null
}

export function formatRentalReturnLabel(endsOn: string, pickupTime: string): string {
  const [year, month, day] = String(endsOn || '').split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  if (!year || !month || !day) {
    return endsOn ? `${endsOn} at ${formatPickupClock(pickupTime)}` : 'after you choose the dates'
  }

  return `${day} ${months[month - 1]} ${year} at ${formatPickupClock(pickupTime)}`
}
