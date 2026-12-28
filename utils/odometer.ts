export const ODOMETER_MIN_DIGITS = 4

export function odometerValue(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0
}

export function odometerDigitCount(value: number, minDigits = ODOMETER_MIN_DIGITS) {
  return Math.max(minDigits, String(odometerValue(value)).length)
}

/**
 * Wheel positions from left to right for a rolling count.
 * Each wheel turns only while the wheel to its right rolls from 9 to 0.
 */
export function odometerWheels(count: number, digits: number) {
  const safe = Math.max(0, count)
  const wheels: number[] = []
  for (let place = digits - 1; place >= 0; place -= 1) {
    const unit = 10 ** place
    const whole = Math.floor(safe / unit)
    const digit = whole % 10
    const below = safe - whole * unit
    const carry = place === 0 ? safe - Math.floor(safe) : Math.max(0, below - (unit - 1))
    wheels.push(digit + carry)
  }
  return wheels
}
