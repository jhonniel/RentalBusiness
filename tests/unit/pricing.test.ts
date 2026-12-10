import { describe, expect, it } from 'vitest'
import { addMoney, inclusiveRentalDays, quoteExtensionLine, quoteHourlyExtensionLine, quoteHourlyRentalLine, quoteRentalLine, weeklyPriceFromDaily } from '../../utils/pricing'

describe('hourly rental quotes', () => {
  it('multiplies the hourly rate by the hours and the quantity', () => {
    expect(quoteHourlyRentalLine({
      hourlyPrice: 250,
      depositAmount: 500,
      quantity: 2,
      hours: 3,
    })).toMatchObject({
      hours: 3,
      rentAmount: 1500,
      lessAmount: 0,
      lineTotal: 1500,
      depositAmount: 1000,
    })
  })

  it('takes a less per hour once the booking reaches the minimum hours', () => {
    const below = quoteHourlyRentalLine({
      hourlyPrice: 55,
      depositAmount: 500,
      quantity: 2,
      hours: 2,
      hourlyDiscount: 'per_hour',
      hourlyLess: 10,
      hourlyLessMinHours: 3,
    })
    expect(below).toMatchObject({ rentAmount: 220, lessAmount: 0, lineTotal: 220, depositAmount: 1000 })

    expect(quoteHourlyRentalLine({
      hourlyPrice: 55,
      depositAmount: 0,
      quantity: 2,
      hours: 4,
      hourlyDiscount: 'per_hour',
      hourlyLess: 10,
      hourlyLessMinHours: 3,
    })).toMatchObject({ rentAmount: 440, lessAmount: 80, lineTotal: 360 })
  })

  it('takes a number of hours off once the booking reaches the minimum hours', () => {
    expect(quoteHourlyRentalLine({
      hourlyPrice: 55,
      depositAmount: 0,
      quantity: 1,
      hours: 3,
      hourlyDiscount: 'hours',
      hourlyLessHours: 1,
      hourlyLessMinHours: 4,
    }).lessAmount).toBe(0)

    expect(quoteHourlyRentalLine({
      hourlyPrice: 55,
      depositAmount: 0,
      quantity: 2,
      hours: 4,
      hourlyDiscount: 'hours',
      hourlyLessHours: 1,
      hourlyLessMinHours: 4,
    })).toMatchObject({ rentAmount: 440, lessAmount: 110, lineTotal: 330 })
  })

  it('does not discount more than the hourly rent', () => {
    expect(quoteHourlyRentalLine({
      hourlyPrice: 55,
      depositAmount: 0,
      quantity: 1,
      hours: 1,
      hourlyDiscount: 'per_hour',
      hourlyLess: 100,
      hourlyLessMinHours: 1,
    })).toMatchObject({ rentAmount: 55, lessAmount: 55, lineTotal: 0 })
  })
})

describe('inclusive rental days', () => {
  it('counts same-day as one day and Sept 11-13 as three', () => {
    expect(inclusiveRentalDays('2026-09-11', '2026-09-11')).toBe(1)
    expect(inclusiveRentalDays('2026-09-11', '2026-09-13')).toBe(3)
  })
})

describe('rental quotes', () => {
  it('multiplies daily rate by days and quantity', () => {
    expect(quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: null,
      monthlyPrice: null,
      depositAmount: 500,
      quantity: 2,
      days: 3,
    })).toMatchObject({
      lineTotal: 6000,
      depositAmount: 1000,
    })
  })

  it('charges the daily price per day even when weekly and monthly prices are set', () => {
    const quote = quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: 5000,
      monthlyPrice: 15000,
      depositAmount: 0,
      quantity: 1,
      days: 7,
    })

    expect(quote.lineTotal).toBe(7000)
    expect(quote.lessAmount).toBe(0)

    expect(quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: 5000,
      monthlyPrice: 15000,
      depositAmount: 0,
      quantity: 1,
      days: 30,
      longStayLess: 100,
      longStayMinDays: 3,
    })).toMatchObject({ rentAmount: 30000, lessAmount: 3000, lineTotal: 27000 })
  })

  it('subtracts the daily less times the days for a booking of 3 days or more', () => {
    const shortStay = quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: null,
      monthlyPrice: null,
      depositAmount: 500,
      quantity: 1,
      days: 2,
      longStayLess: 100,
    })
    expect(shortStay.lessAmount).toBe(0)
    expect(shortStay.lineTotal).toBe(2000)
    expect(shortStay.depositAmount).toBe(500)

    const longStay = quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: null,
      monthlyPrice: null,
      depositAmount: 500,
      quantity: 2,
      days: 3,
      longStayLess: 100,
    })
    expect(longStay.rentAmount).toBe(6000)
    expect(longStay.lessAmount).toBe(600)
    expect(longStay.lineTotal).toBe(5400)
    expect(longStay.depositAmount).toBe(1000)

    const laterStart = quoteRentalLine({
      dailyPrice: 1000,
      weeklyPrice: null,
      monthlyPrice: null,
      depositAmount: 0,
      quantity: 1,
      days: 4,
      longStayLess: 50,
      longStayMinDays: 5,
    })
    expect(laterStart.lessAmount).toBe(0)
    expect(laterStart.lineTotal).toBe(4000)
  })

  it('charges an extension for the added days only and applies the less only when the extension reaches the minimum', () => {
    const prices = {
      dailyPrice: 1000,
      weeklyPrice: null,
      monthlyPrice: null,
      quantity: 1,
      longStayLess: 100,
      longStayMinDays: 3,
    }

    const short = quoteExtensionLine({ ...prices, extensionDays: 2 })
    expect(short).toMatchObject({ days: 2, rentAmount: 2000, lessAmount: 0, lineTotal: 2000 })
    expect(addMoney(1000, short.lineTotal)).toBe(3000)

    const long = quoteExtensionLine({ ...prices, extensionDays: 3 })
    expect(long).toMatchObject({ days: 3, rentAmount: 3000, lessAmount: 300, lineTotal: 2700 })
  })

  it('charges an hourly extension for the added hours only at the hourly rate', () => {
    const short = quoteHourlyExtensionLine({
      hourlyPrice: 200,
      quantity: 1,
      extensionHours: 2,
      hourlyDiscount: 'per_hour',
      hourlyLess: 20,
      hourlyLessMinHours: 3,
    })
    expect(short).toMatchObject({ hours: 2, hourlyPrice: 200, rentAmount: 400, lessAmount: 0, lineTotal: 400 })

    const discounted = quoteHourlyExtensionLine({
      hourlyPrice: 200,
      quantity: 1,
      extensionHours: 3,
      hourlyDiscount: 'per_hour',
      hourlyLess: 20,
      hourlyLessMinHours: 3,
    })
    expect(discounted).toMatchObject({ hours: 3, rentAmount: 600, lessAmount: 60, lineTotal: 540 })
  })

  it('calculates the weekly display price as seven days of the daily rate', () => {
    expect(weeklyPriceFromDaily(1000)).toBe(7000)
    expect(weeklyPriceFromDaily(500)).toBe(3500)
    expect(weeklyPriceFromDaily(1999)).toBe(13993)
  })

  it('includes Less per day in the weekly price when a week reaches the minimum days', () => {
    expect(weeklyPriceFromDaily(1000, 100, 3)).toBe(6300)
    expect(weeklyPriceFromDaily(500, 100, 3)).toBe(2800)
    expect(weeklyPriceFromDaily(1000, 100, 7)).toBe(6300)
    expect(weeklyPriceFromDaily(1000, 100, 8)).toBe(7000)
    expect(weeklyPriceFromDaily(1000, 0, 3)).toBe(7000)
    expect(weeklyPriceFromDaily(50, 100, 3)).toBe(0)
  })
})
