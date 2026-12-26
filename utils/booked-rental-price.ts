import type { PublicRental, RentalQuote } from '~/types/rental'
import { fromMinorUnits, toMinorUnits } from './currency'
import { addMoney, quoteExtensionLine, quoteHourlyExtensionLine, quoteHourlyRentalLine, quoteRentalLine } from './pricing'
import { rentalPeriodDays } from './rental-window'

export interface BookedRentalPriceSource {
  startsOn: string
  endsOn: string
  billingUnit?: 'day' | 'hour' | null
  billedHours?: number | null
  items: Array<{
    quantity: number
    dailyPrice: number
    lineTotal: number
    billingUnit?: 'day' | 'hour' | null
    billedHours?: number | null
    hourlyPrice?: number | null
    bookedOnSale?: boolean
  }>
}

export interface CurrentExtensionRates {
  dailyPrice: number
  hourlyPrice?: number | null
  longStayLess?: number
  longStayMinDays?: number
  hourlyDiscount?: 'none' | 'per_hour' | 'hours' | null
  hourlyLess?: number
  hourlyLessHours?: number
  hourlyLessMinHours?: number
}

function money(value: number) {
  return fromMinorUnits(toMinorUnits(Math.max(0, value)))
}

function bookedDailyLessPerDay(item: BookedRentalPriceSource['items'][number], days: number) {
  const quantity = Math.max(1, Math.trunc(item.quantity))
  const rent = money(item.dailyPrice * days * quantity)
  const less = money(Math.max(0, rent - item.lineTotal))
  if (less <= 0 || days <= 0 || quantity <= 0) {
    return 0
  }
  return money(less / (days * quantity))
}

function withKitTotals(quote: RentalQuote, kit: {
  dailyPrice: number
  hourlyPrice?: number | null
  rentAmount: number
  lessAmount: number
  lineTotal: number
  bookedOnSale?: boolean
}): RentalQuote {
  const addonTotal = money(quote.addonTotal ?? 0)
  const lineTotal = money(kit.lineTotal)
  const subtotal = addMoney(lineTotal, addonTotal)
  return {
    ...quote,
    dailyPrice: kit.dailyPrice,
    hourlyPrice: kit.hourlyPrice ?? quote.hourlyPrice,
    bookedOnSale: kit.bookedOnSale ?? quote.bookedOnSale,
    rentAmount: money(kit.rentAmount),
    lessAmount: money(kit.lessAmount),
    lineTotal,
    subtotal,
    totalAmount: subtotal,
  }
}

/**
 * Keep the kit price saved on an existing booking.
 * A pickup-time or date edit uses that saved rate. Extra days or hours past the
 * current return use the current catalog rate, the same rule as Extend.
 * Hour → day conversion stays on the live daily quote.
 */
export function applyBookedRentalPrices(
  quote: RentalQuote,
  rental: BookedRentalPriceSource | PublicRental,
  current: CurrentExtensionRates,
): RentalQuote {
  const item = rental.items[0]
  if (!item) {
    return quote
  }

  const bookedUnit = item.billingUnit || rental.billingUnit || 'day'
  const quoteUnit = quote.billingUnit || 'day'
  if (bookedUnit !== quoteUnit) {
    return quote
  }

  if (quoteUnit === 'hour') {
    return applyBookedHourlyPrices(quote, rental, item, current)
  }

  return applyBookedDailyPrices(quote, rental, item, current)
}

function applyBookedDailyPrices(
  quote: RentalQuote,
  rental: BookedRentalPriceSource | PublicRental,
  item: BookedRentalPriceSource['items'][number],
  current: CurrentExtensionRates,
): RentalQuote {
  const bookedDays = rentalPeriodDays(rental.startsOn, rental.endsOn)
  const nextDays = Math.max(1, quote.days)
  const bookedQty = Math.max(1, Math.trunc(item.quantity))
  const nextQty = Math.max(1, Math.trunc(quote.quantity))
  const savedDaily = money(item.dailyPrice)
  const savedLess = bookedDailyLessPerDay(item, bookedDays)

  if (nextDays === bookedDays && nextQty === bookedQty) {
    const rentAmount = money(savedDaily * nextDays * nextQty)
    const lineTotal = money(item.lineTotal)
    return withKitTotals(quote, {
      dailyPrice: savedDaily,
      hourlyPrice: null,
      rentAmount,
      lessAmount: money(Math.max(0, rentAmount - lineTotal)),
      lineTotal,
      bookedOnSale: item.bookedOnSale,
    })
  }

  if (nextDays > bookedDays && nextQty === bookedQty) {
    const extra = quoteExtensionLine({
      dailyPrice: current.dailyPrice,
      weeklyPrice: null,
      monthlyPrice: null,
      quantity: nextQty,
      extensionDays: nextDays - bookedDays,
      longStayLess: current.longStayLess,
      longStayMinDays: current.longStayMinDays,
    })
    const lineTotal = addMoney(item.lineTotal, extra.lineTotal)
    const rentAmount = addMoney(money(savedDaily * bookedDays * bookedQty), extra.rentAmount)
    return withKitTotals(quote, {
      dailyPrice: savedDaily,
      hourlyPrice: null,
      rentAmount,
      lessAmount: money(Math.max(0, rentAmount - lineTotal)),
      lineTotal,
      bookedOnSale: item.bookedOnSale,
    })
  }

  const keptDays = Math.min(nextDays, bookedDays)
  const kept = quoteRentalLine({
    dailyPrice: savedDaily,
    weeklyPrice: null,
    monthlyPrice: null,
    depositAmount: 0,
    quantity: nextQty,
    days: keptDays,
    longStayLess: savedLess,
    longStayMinDays: savedLess > 0 ? bookedDays : keptDays + 1,
  })
  const extraDays = Math.max(0, nextDays - bookedDays)
  const extra = extraDays
    ? quoteExtensionLine({
        dailyPrice: current.dailyPrice,
        weeklyPrice: null,
        monthlyPrice: null,
        quantity: nextQty,
        extensionDays: extraDays,
        longStayLess: current.longStayLess,
        longStayMinDays: current.longStayMinDays,
      })
    : { rentAmount: 0, lessAmount: 0, lineTotal: 0 }

  return withKitTotals(quote, {
    dailyPrice: savedDaily,
    hourlyPrice: null,
    rentAmount: addMoney(kept.rentAmount, extra.rentAmount),
    lessAmount: addMoney(kept.lessAmount, extra.lessAmount),
    lineTotal: addMoney(kept.lineTotal, extra.lineTotal),
    bookedOnSale: item.bookedOnSale,
  })
}

function applyBookedHourlyPrices(
  quote: RentalQuote,
  rental: BookedRentalPriceSource | PublicRental,
  item: BookedRentalPriceSource['items'][number],
  current: CurrentExtensionRates,
): RentalQuote {
  const bookedHours = Math.max(1, Math.trunc(item.billedHours || rental.billedHours || quote.hours || 1))
  const nextHours = Math.max(1, Math.trunc(quote.hours || bookedHours))
  const bookedQty = Math.max(1, Math.trunc(item.quantity))
  const nextQty = Math.max(1, Math.trunc(quote.quantity))
  const savedHourly = money(item.hourlyPrice ?? quote.hourlyPrice ?? 0)

  if (nextHours === bookedHours && nextQty === bookedQty) {
    const rentAmount = money(savedHourly * nextHours * nextQty)
    const lineTotal = money(item.lineTotal)
    return withKitTotals(quote, {
      dailyPrice: item.dailyPrice,
      hourlyPrice: savedHourly,
      rentAmount,
      lessAmount: money(Math.max(0, rentAmount - lineTotal)),
      lineTotal,
      bookedOnSale: item.bookedOnSale,
    })
  }

  if (nextHours > bookedHours && nextQty === bookedQty) {
    const extra = quoteHourlyExtensionLine({
      hourlyPrice: money(current.hourlyPrice ?? savedHourly),
      quantity: nextQty,
      extensionHours: nextHours - bookedHours,
      hourlyDiscount: current.hourlyDiscount,
      hourlyLess: current.hourlyLess,
      hourlyLessHours: current.hourlyLessHours,
      hourlyLessMinHours: current.hourlyLessMinHours,
    })
    const lineTotal = addMoney(item.lineTotal, extra.lineTotal)
    const rentAmount = addMoney(money(savedHourly * bookedHours * bookedQty), extra.rentAmount)
    return withKitTotals(quote, {
      dailyPrice: item.dailyPrice,
      hourlyPrice: savedHourly,
      rentAmount,
      lessAmount: money(Math.max(0, rentAmount - lineTotal)),
      lineTotal,
      bookedOnSale: item.bookedOnSale,
    })
  }

  const keptHours = Math.min(nextHours, bookedHours)
  const kept = quoteHourlyRentalLine({
    hourlyPrice: savedHourly,
    depositAmount: 0,
    quantity: nextQty,
    hours: keptHours,
  })
  const extraHours = Math.max(0, nextHours - bookedHours)
  const extra = extraHours
    ? quoteHourlyExtensionLine({
        hourlyPrice: money(current.hourlyPrice ?? savedHourly),
        quantity: nextQty,
        extensionHours: extraHours,
        hourlyDiscount: current.hourlyDiscount,
        hourlyLess: current.hourlyLess,
        hourlyLessHours: current.hourlyLessHours,
        hourlyLessMinHours: current.hourlyLessMinHours,
      })
    : { rentAmount: 0, lessAmount: 0, lineTotal: 0 }

  return withKitTotals(quote, {
    dailyPrice: item.dailyPrice,
    hourlyPrice: savedHourly,
    rentAmount: addMoney(kept.rentAmount, extra.rentAmount),
    lessAmount: addMoney(kept.lessAmount, extra.lessAmount),
    lineTotal: addMoney(kept.lineTotal, extra.lineTotal),
    bookedOnSale: item.bookedOnSale,
  })
}
