import { CANCELLED_RENTAL_STATUSES } from './constants'
import { calendarDateInZone } from './datetime'
import { addCalendarDays } from './expense'
import { rentalPeriodDays } from './rental-window'

export interface RentalSaleWindow {
  startsOn?: string | null
  endsOn?: string | null
  status?: string | null
  kind?: string | null
  paidAt?: string | null
}

/** Billed rental days: pickup through the day before return. Same-day and hourly stays count as 1 day. */
export function rentalSaleDays(startsOn: string, endsOn: string): string[] {
  const count = rentalPeriodDays(startsOn, endsOn)
  return Array.from({ length: count }, (_, index) => addCalendarDays(startsOn, index))
}

/** Split an amount across days in cents so the parts add back to the original amount. */
export function allocateSaleAcrossDays(amount: number, days: string[]): Array<{ date: string, amount: number }> {
  if (!days.length) {
    return []
  }

  const cents = Math.round(amount * 100)
  const sign = cents < 0 ? -1 : 1
  const absolute = Math.abs(cents)
  const base = Math.floor(absolute / days.length)
  let remainder = absolute - base * days.length

  return days.map((date) => {
    const extra = remainder > 0 ? 1 : 0
    if (extra) {
      remainder -= 1
    }
    return { date, amount: sign * (base + extra) / 100 }
  })
}

export function saleAmountInRange(amount: number, days: string[], startsOn: string, endsOn: string): number {
  return allocateSaleAcrossDays(amount, days)
    .filter(part => part.date >= startsOn && part.date <= endsOn)
    .reduce((sum, part) => sum + Math.round(part.amount * 100), 0) / 100
}

function cancelledRental(status?: string | null) {
  return Boolean(status && (CANCELLED_RENTAL_STATUSES as readonly string[]).includes(status))
}

/** Rent, balance, extension, and refund sales follow the rental days. Late fees and cancelled retained payments stay on the paid date. */
export function paymentSaleDays(window: RentalSaleWindow): string[] {
  const kind = window.kind || 'booking'
  if (
    window.startsOn
    && window.endsOn
    && kind !== 'late_fee'
    && kind !== 'deposit'
    && !cancelledRental(window.status)
  ) {
    return rentalSaleDays(window.startsOn, window.endsOn)
  }

  return window.paidAt ? [calendarDateInZone(window.paidAt)] : []
}

export function commissionSaleDays(window: {
  startsOn?: string | null
  endsOn?: string | null
  status?: string | null
  fallbackOn?: string | null
}): string[] {
  if (window.startsOn && window.endsOn && !cancelledRental(window.status)) {
    return rentalSaleDays(window.startsOn, window.endsOn)
  }
  return window.fallbackOn ? [window.fallbackOn] : []
}
