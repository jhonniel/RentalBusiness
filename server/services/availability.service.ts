import type { SupabaseClient } from '@supabase/supabase-js'
import type { AvailabilityCalendar, AvailabilityResponse, OwnAvailabilityHolds } from '../../types/availability'
import type { Database } from '../../types/database.types'
import {
  blockedDatesFromRanges,
  datesCoveredByWindows,
  datesWithBookings,
  evaluateAvailability,
  mergeUnavailableDates,
  rentableCapacity,
  toCalendarDate,
  unavailableDates,
} from '../../utils/availability'
import { addCalendarDays } from '../../utils/expense'
import { calendarDateInZone, inclusiveDayCount, isPastBusinessDate } from '../../utils/datetime'
import { DEFAULT_PICKUP_TIME, businessDateTimeToUtc, resolveHourlyRentalWindow, resolveRentalWindow } from '../../utils/rental-window'
import { isBookableProductStatus } from '../../utils/constants'
import { isPriceFieldHidden, parseHiddenPriceFields } from '../../utils/price-visibility'
import { productHourlySaleActive, saleDatesForWindows, saleDatesInWindow } from '../../utils/product-sale'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { getBookedQuantity, listBlockedRanges, listOccupyingRanges } from '../repositories/availability.repository'
import { findProductBySlug, findProductByUuid } from '../repositories/product.repository'
import { listOwnDraftPendingRanges } from '../repositories/rental.repository'

type Client = SupabaseClient<Database>

async function loadActiveProduct(client: Client, productUuid?: string, productSlug?: string) {
  const identifier = productUuid || productSlug || ''
  const row = productUuid || isUuid(identifier)
    ? await findProductByUuid(client, productUuid || identifier)
    : await findProductBySlug(client, identifier)

  if (!row || !row.id) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (row.status === 'coming_soon') {
    throw new AppError('That kit is available soon and cannot be booked yet.', 409, ERROR_CODES.CONFLICT)
  }

  if (!isBookableProductStatus(row.status)) {
    throw new AppError('Product not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return row
}

export async function getProductAvailability(client: Client, query: {
  productUuid?: string
  productSlug?: string
  startsOn: string
  endsOn: string
  pickupTime?: string
  quantity: number
  hours?: number
}): Promise<AvailabilityResponse> {
  const row = await loadActiveProduct(client, query.productUuid, query.productSlug)
  const hourly = typeof query.hours === 'number'
  if (hourly && (!row.hourly_enabled || !(Number(row.hourly_price) > 0))) {
    throw new AppError('Hourly rental is not available for this equipment.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  const window = hourly
    ? resolveHourlyRentalWindow({
        startsOn: query.startsOn,
        pickupTime: query.pickupTime || DEFAULT_PICKUP_TIME,
        hours: query.hours,
      })
    : resolveRentalWindow({
        startsOn: query.startsOn,
        endsOn: query.endsOn,
        pickupTime: query.pickupTime || DEFAULT_PICKUP_TIME,
      })
  if (isPastBusinessDate(window.startsOn)) {
    throw new AppError('Those dates are in the past.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const booked = await getBookedQuantity(client, row.id, window.startsOn, window.endsOn, {
    pickupAt: window.pickupAt,
    returnAt: window.returnAt,
  })
  const blockedRanges = await listBlockedRanges(client, row.id, window.startsOn, window.endsOn)
  const result = evaluateAvailability({
    quantity: row.quantity,
    damagedQuantity: row.damaged_quantity,
    maintenanceQuantity: row.maintenance_quantity,
    lostQuantity: row.lost_quantity,
    bookedQuantity: booked,
    requestedQuantity: query.quantity,
    hasBlockedDates: blockedRanges.length > 0,
  })

  return {
    product: {
      uuid: row.uuid,
      slug: row.slug,
      name: row.name,
      sku: row.sku,
    },
    startsOn: window.startsOn,
    endsOn: window.endsOn,
    pickupTime: window.pickupTime,
    pickupAt: window.pickupAt,
    returnAt: window.returnAt,
    ...result,
  }
}

export async function getProductAvailabilityCalendar(client: Client, query: {
  productUuid?: string
  productSlug?: string
  quantity: number
  from?: string
  to?: string
  exceptRentalUuid?: string
  confirmedOnly?: boolean
}): Promise<AvailabilityCalendar> {
  const row = await loadActiveProduct(client, query.productUuid, query.productSlug)
  const from = query.from || calendarDateInZone()
  const to = query.to || addCalendarDays(from, 180)

  if (inclusiveDayCount(from, to) > 366) {
    throw new AppError('Choose a date window of 366 days or less.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const ranges = await listOccupyingRanges(client, row.id, from, to, query.exceptRentalUuid, query.confirmedOnly)
  const blockedRanges = await listBlockedRanges(client, row.id, from, to)
  const occupyingWindows = ranges.map((range) => {
    const startsOn = toCalendarDate(range.starts_on)
    const endsOn = toCalendarDate(range.ends_on)
    return {
      pickupAt: range.pickup_at || businessDateTimeToUtc(startsOn, '00:00'),
      returnAt: range.return_at || businessDateTimeToUtc(addCalendarDays(endsOn, 1), '00:00'),
      quantity: range.quantity,
    }
  })
  const bookings = ranges.map((range, index) => ({
    productUuid: row.uuid,
    quantity: range.quantity,
    startsOn: toCalendarDate(range.starts_on),
    endsOn: toCalendarDate(range.ends_on),
    pickupAt: occupyingWindows[index]?.pickupAt,
    returnAt: occupyingWindows[index]?.returnAt,
    status: 'approved' as const,
  }))
  const closedDates = unavailableDates({
    stock: {
      quantity: row.quantity,
      damagedQuantity: row.damaged_quantity,
      maintenanceQuantity: row.maintenance_quantity,
      lostQuantity: row.lost_quantity,
    },
    bookings,
    productUuid: row.uuid,
    requestedQuantity: query.quantity,
    from,
    to,
  })
  const dates = mergeUnavailableDates(
    closedDates,
    blockedDatesFromRanges(
      blockedRanges.map(range => ({
        startsOn: toCalendarDate(range.starts_on),
        endsOn: toCalendarDate(range.ends_on),
      })),
      from,
      to,
    ),
  )
  const bookingsOnDates = datesWithBookings({
    bookings,
    productUuid: row.uuid,
    from,
    to,
  })

  return {
    product: {
      uuid: row.uuid,
      slug: row.slug,
      name: row.name,
      sku: row.sku,
    },
    from,
    to,
    quantity: query.quantity,
    capacity: rentableCapacity({
      quantity: row.quantity,
      damagedQuantity: row.damaged_quantity,
      maintenanceQuantity: row.maintenance_quantity,
      lostQuantity: row.lost_quantity,
    }),
    unavailableDates: dates,
    bookedDates: bookingsOnDates,
    dailySaleDates: isPriceFieldHidden(parseHiddenPriceFields(row.hidden_price_fields), 'daily')
      ? []
      : (row.daily_sales?.length
          ? saleDatesForWindows({
              from,
              to,
              windows: row.daily_sales
                .filter(sale => Number(sale.sale_daily_price) < Number(row.daily_price))
                .map(sale => ({ startsAt: sale.starts_at, endsAt: sale.ends_at })),
            })
          : saleDatesInWindow({
              from,
              to,
              saleEndsAt: row.sale_ends_at ?? null,
              saleStartsAt: row.sale_starts_at ?? null,
              saleActive: Boolean(row.sale_ends_at) && (row.sale_starts_at ? Date.parse(row.sale_starts_at) <= Date.now() : true) && Date.parse(row.sale_ends_at || '') > Date.now(),
            })),
    hourlySaleDates: saleDatesInWindow({
      from,
      to,
      saleEndsAt: row.sale_hourly_ends_at ?? null,
      saleActive: Boolean(row.hourly_enabled) && productHourlySaleActive(
        row.hourly_price === null || row.hourly_price === undefined ? null : Number(row.hourly_price),
        row.sale_hourly_price === null || row.sale_hourly_price === undefined
          ? null
          : Number(row.sale_hourly_price),
        row.sale_hourly_ends_at ?? null,
      ),
    }),
    occupyingWindows,
  }
}

export async function getOwnAvailabilityHolds(
  client: Client,
  customerId: number,
  query: {
    productUuid?: string
    productSlug?: string
    from?: string
    to?: string
  },
): Promise<OwnAvailabilityHolds> {
  const row = await loadActiveProduct(client, query.productUuid, query.productSlug)
  const from = query.from || calendarDateInZone()
  const to = query.to || addCalendarDays(from, 180)

  if (inclusiveDayCount(from, to) > 366) {
    throw new AppError('Choose a date window of 366 days or less.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const ranges = await listOwnDraftPendingRanges(client, customerId, row.id)
  return {
    product: {
      uuid: row.uuid,
      slug: row.slug,
      name: row.name,
    },
    from,
    to,
    dates: datesCoveredByWindows({
      bookings: ranges.map(range => ({
        startsOn: toCalendarDate(range.startsOn),
        endsOn: toCalendarDate(range.endsOn),
        pickupAt: range.pickupAt || undefined,
        returnAt: range.returnAt || undefined,
      })),
      from,
      to,
    }),
  }
}
