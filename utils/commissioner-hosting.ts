import { fromMinorUnits, toMinorUnits } from './currency'
import { quoteRentalLine } from './pricing'

export const COMMISSIONER_HOSTING_SETUP_MESSAGE
  = 'Paste supabase/migrations/20261230040000_commissioner_hosted_devices.sql in Supabase to assign equipment to a commissioner.'

export function hostedListedPrice(listedDailyPrice: number, floorDailyPrice: number) {
  const listed = Math.max(0, Number(listedDailyPrice) || 0)
  const floor = Math.max(0, Number(floorDailyPrice) || 0)
  return Math.max(listed, floor)
}

export function hostedPriceError(listedDailyPrice: number, floorDailyPrice: number) {
  const floor = Math.max(0, Number(floorDailyPrice) || 0)
  if (!(floor > 0)) {
    return 'Set the commissioner price on this equipment before assigning a device.'
  }
  if (!Number.isFinite(listedDailyPrice) || listedDailyPrice < floor) {
    return `The commissioner price cannot go below ${floor.toFixed(2)}.`
  }
  return null
}

/**
 * Customer pays the commissioner list price, less Less per day when the stay qualifies.
 * The shop keeps the admin commissioner price, reduced by that same less and never above
 * what the customer paid. The commissioner keeps whatever is left. That markup replaces
 * commission per day on a hosted booking.
 */
export function quoteHostedRentalLine(input: {
  listedDailyPrice: number
  floorDailyPrice: number
  longStayLess?: number
  longStayMinDays?: number
  quantity: number
  days: number
  depositAmount: number
}) {
  const dailyPrice = hostedListedPrice(input.listedDailyPrice, input.floorDailyPrice)
  const line = quoteRentalLine({
    dailyPrice,
    weeklyPrice: null,
    monthlyPrice: null,
    depositAmount: input.depositAmount,
    quantity: input.quantity,
    days: input.days,
    longStayLess: input.longStayLess,
    longStayMinDays: input.longStayMinDays,
  })
  const lessPerDay = line.days >= Math.max(1, Math.trunc(input.longStayMinDays ?? 3))
    ? Math.max(0, input.longStayLess ?? 0)
    : 0
  const floor = Math.max(0, Number(input.floorDailyPrice) || 0)
  const adminDaily = Math.min(floor, Math.max(0, dailyPrice - lessPerDay))
  const adminAmount = fromMinorUnits(toMinorUnits(adminDaily * line.days * line.quantity))
  const commissionAmount = fromMinorUnits(toMinorUnits(Math.max(0, line.lineTotal - adminAmount)))

  return {
    ...line,
    dailyPrice,
    floorDailyPrice: floor,
    adminAmount,
    commissionAmount,
  }
}
