import { describe, expect, it } from 'vitest'
import { canTransitionRentalStatus } from '../../utils/rental-status'
import { adminRentalBadgeStatus, customerRentalGroup, amountDue, amountToPay, canCancelAdminRental, canCompleteAdminRental, canForceCompleteAdminRental, canCustomerPayRental, canSubmitRentalRequest, rentalSalesBreakdown, canMarkAdminRentalPaid, customerRentalNextLabel, customerRentalNextPath, formatLockedJryBookingCodeBodyInput, formatLockedJryBookingCodeInput, formatRentalBookingCodeInput, isAdminRentalLate, isRentalBookingCodeBodyKeyAllowed, isRentalCode, paidPaymentChange, paymentAmountAfterDepositReturn, paymentChangeNote, paymentCollectedDeposit, rentalBookingCodeBody, rentalBookingCodeDateStamp, rentalBookingCodeTodaySeed, rentalCodeCandidates, toPublicRental, toPublicRentalHistoryEntry } from '../../utils/rental'
import { addCalendarDays } from '../../utils/expense'
import { calendarDateInZone } from '../../utils/datetime'
import { fieldErrorSummary, fieldErrors } from '../../utils/auth-validation'
import { createAdminRentalSchema, createRentalSchema, rentalQuoteQuerySchema, adminRentalQuoteSchema } from '../../utils/rental-validation'
import { isPastBusinessDateTime } from '../../utils/rental-window'

describe('rental validation', () => {
  it('accepts a customer request and rejects priced or privileged fields', () => {
    const startsOn = addCalendarDays(calendarDateInZone(), 1)
    const endsOn = addCalendarDays(startsOn, 2)

    expect(createRentalSchema.parse({
      productSlug: 'sony-a7-iv',
      startsOn,
      endsOn,
      quantity: 1,
      firstName: 'Ana',
      lastName: 'Reyes',
    })).toMatchObject({ status: 'draft' })

    expect(createRentalSchema.safeParse({
      productSlug: 'sony-a7-iv',
      startsOn,
      endsOn,
      firstName: 'Ana',
      lastName: 'Reyes',
      status: 'approved',
    }).success).toBe(false)

    expect(createRentalSchema.safeParse({
      productSlug: 'sony-a7-iv',
      startsOn,
      endsOn,
      firstName: 'Ana',
      lastName: 'Reyes',
      id: 9,
      totalAmount: 1,
    }).success).toBe(false)

    expect(createRentalSchema.safeParse({
      productSlug: 'sony-a7-iv',
      startsOn: addCalendarDays(calendarDateInZone(), -1),
      endsOn: addCalendarDays(calendarDateInZone(), -1),
      firstName: 'Ana',
      lastName: 'Reyes',
    }).success).toBe(false)
  })

  it('names each required field on an incomplete request', () => {
    const result = createRentalSchema.safeParse({
      productSlug: 'sony-a7-iv',
      startsOn: addCalendarDays(calendarDateInZone(), 1),
      endsOn: addCalendarDays(calendarDateInZone(), 2),
      hours: Number.NaN,
    })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(fieldErrors(result.error)).toMatchObject({
        firstName: 'First name is required.',
        lastName: 'Last name is required.',
        hours: 'Hours is required.',
      })
      expect(fieldErrorSummary(result.error)).toContain('Hours is required.')
    }
  })

  it('rejects a quote that includes an internal product id', () => {
    expect(rentalQuoteQuerySchema.safeParse({
      productId: 3,
      startsOn: addCalendarDays(calendarDateInZone(), 1),
      endsOn: addCalendarDays(calendarDateInZone(), 3),
    }).success).toBe(false)
  })

  it('lets an admin quote today even after a shop pickup time has passed', () => {
    const today = calendarDateInZone()
    const body = {
      productSlug: 'starlink-mini',
      startsOn: today,
      endsOn: addCalendarDays(today, 1),
      pickupTime: '08:00',
    }

    expect(adminRentalQuoteSchema.parse(body).pickupTime).toBe('08:00')
    expect(adminRentalQuoteSchema.parse({
      ...body,
      exceptRentalUuid: '11111111-1111-4111-8111-111111111111',
      commissionerUuid: '22222222-2222-4222-8222-222222222222',
    }).commissionerUuid).toBe('22222222-2222-4222-8222-222222222222')
    expect(rentalQuoteQuerySchema.safeParse({
      ...body,
      exceptRentalUuid: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(false)
    expect(rentalQuoteQuerySchema.safeParse(body).success).toBe(!isPastBusinessDateTime(today, '08:00'))

    const pastStart = { ...body, startsOn: addCalendarDays(today, -2), endsOn: addCalendarDays(today, 3) }
    expect(adminRentalQuoteSchema.safeParse(pastStart).success).toBe(false)
    expect(adminRentalQuoteSchema.safeParse({
      ...pastStart,
      exceptRentalUuid: '11111111-1111-4111-8111-111111111111',
    }).success).toBe(true)
  })

  it('lets an admin book a new client by email, including a pickup time that already passed today', () => {
    const today = calendarDateInZone()
    const parsed = createAdminRentalSchema.parse({
      productUuid: '11111111-1111-4111-8111-111111111111',
      startsOn: today,
      endsOn: addCalendarDays(today, 1),
      pickupTime: '08:00',
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
    })

    expect(parsed.email).toBe('ana@example.com')
    expect(parsed.customerUuid).toBeUndefined()
  })

  it('accepts an existing customer without requiring an email', () => {
    const today = calendarDateInZone()
    const parsed = createAdminRentalSchema.parse({
      productUuid: '11111111-1111-4111-8111-111111111111',
      customerUuid: '22222222-2222-4222-8222-222222222222',
      startsOn: today,
      endsOn: addCalendarDays(today, 1),
      firstName: 'Ana',
      lastName: 'Reyes',
    })

    expect(parsed.customerUuid).toBe('22222222-2222-4222-8222-222222222222')
  })

  it('accepts equipment and dates without a client', () => {
    const today = calendarDateInZone()
    expect(createAdminRentalSchema.safeParse({
      productUuid: '11111111-1111-4111-8111-111111111111',
      startsOn: today,
      endsOn: addCalendarDays(today, 1),
    }).success).toBe(true)
  })
})

describe('rental mapper', () => {
  it('never includes internal ids', () => {
    const rental = toPublicRental({
      uuid: '66666666-6666-4666-8666-666666666666',
      code: 'JRY-20260913-00001',
      status: 'pending',
      starts_on: '2026-09-11',
      ends_on: '2026-09-13',
      subtotal: 10500,
      deposit_amount: 20000,
      discount_amount: 0,
      tax_amount: 0,
      total_amount: 10500,
      notes: null,
      created_at: '2026-09-13T00:00:00.000Z',
      rental_items: [{
        uuid: '77777777-7777-4777-8777-777777777777',
        quantity: 1,
        daily_price: 3500,
        line_total: 10500,
        products: {
          uuid: '22222222-2222-4222-8222-222222222222',
          slug: 'sony-a7-iv',
          name: 'Sony A7 IV',
          sku: 'CAM-A7IV-001',
        },
      }],
    })

    expect(rental).not.toHaveProperty('id')
    expect(rental.waiver).toBeNull()
    expect(rental.identity).toBeNull()
    expect(rental.payments).toEqual([])
    expect(rental.receipts).toEqual([])
    expect(rental.customer).toBeNull()
    expect(rental.items[0]).not.toHaveProperty('id')
    expect(rental.items[0]?.product).not.toHaveProperty('id')
    expect(rental.items[0]?.product.depositAmount).toBe(0)
    expect(rental.items[0]?.product.lateFee).toBe(0)
    expect(rental.items[0]?.product.replacementValue).toBeNull()
    expect(rental.voucher).toBeNull()
    expect(rental.addons).toEqual([])
    expect(isRentalCode(rental.code)).toBe(true)
    expect(isRentalCode('JRY-20261005-00011')).toBe(true)
    expect(isRentalCode('LUM-20261005-00011')).toBe(true)
    expect(isRentalCode('ABC-20261005-00011')).toBe(false)
    expect(rentalCodeCandidates('LUM-20261005-00011')).toEqual([
      'LUM-20261005-00011',
      'JRY-20261005-00011',
    ])
    expect(formatRentalBookingCodeInput('')).toBe('JRY-')
    expect(formatRentalBookingCodeInput('20261120')).toBe('JRY-20261120-')
    expect(formatRentalBookingCodeInput('2026112000001')).toBe('JRY-20261120-00001')
    expect(formatRentalBookingCodeInput('jry2026112000001')).toBe('JRY-20261120-00001')
    expect(formatRentalBookingCodeInput('lum-20261120-9')).toBe('LUM-20261120-9')
    expect(formatLockedJryBookingCodeInput('')).toBe('JRY-')
    expect(formatLockedJryBookingCodeInput('lum-20261120-9')).toBe('JRY-20261120-9')
    expect(rentalBookingCodeBody('JRY-20261120-00001')).toBe('20261120-00001')
    expect(rentalBookingCodeBody('JRY-')).toBe('')
    expect(rentalBookingCodeDateStamp(new Date('2026-12-01T08:00:00+08:00'))).toBe('20261201')
    expect(rentalBookingCodeTodaySeed(new Date('2026-12-01T08:00:00+08:00'))).toBe('JRY-20261201-')
    expect(formatLockedJryBookingCodeBodyInput('20261201')).toBe('JRY-20261201-')
    expect(formatLockedJryBookingCodeBodyInput('2026120100001')).toBe('JRY-20261201-00001')
    expect(formatLockedJryBookingCodeBodyInput('2026120100001999')).toBe('JRY-20261201-00001')
    expect(formatLockedJryBookingCodeBodyInput('abc2026!1201')).toBe('JRY-20261201-')
    expect(formatLockedJryBookingCodeBodyInput('20261201', '20261201-')).toBe('JRY-2026120')
    expect(rentalBookingCodeBody(formatLockedJryBookingCodeBodyInput('20261201', '20261201-'))).toBe('2026120')
    expect(rentalBookingCodeBody('JRY-20261201-00001').length).toBe(14)
    expect(isRentalBookingCodeBodyKeyAllowed({ key: '5', ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent)).toBe(true)
    expect(isRentalBookingCodeBodyKeyAllowed({ key: 'a', ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent)).toBe(false)
    expect(isRentalBookingCodeBodyKeyAllowed({ key: 'a', ctrlKey: true, metaKey: false, altKey: false } as KeyboardEvent)).toBe(true)
    expect(isRentalBookingCodeBodyKeyAllowed({ key: 'Backspace', ctrlKey: false, metaKey: false, altKey: false } as KeyboardEvent)).toBe(true)
  })
})

describe('customer rental transitions', () => {
  it('lets customers cancel draft or pending requests only', () => {
    expect(canTransitionRentalStatus('draft', 'cancelled')).toBe(true)
    expect(canTransitionRentalStatus('pending', 'cancelled')).toBe(true)
    expect(canTransitionRentalStatus('awaiting_payment', 'cancelled')).toBe(true)
    expect(canTransitionRentalStatus('active', 'cancelled')).toBe(false)
    expect(canCancelAdminRental({ status: 'approved' })).toBe(true)
    expect(canCancelAdminRental({ status: 'paid' })).toBe(true)
    expect(canCancelAdminRental({ status: 'ready_for_pickup' })).toBe(true)
    expect(canCancelAdminRental({ status: 'active' })).toBe(false)
    expect(canCancelAdminRental({ status: 'completed' })).toBe(false)
    expect(canCancelAdminRental({ status: 'cancelled' })).toBe(false)
  })

  it('lets customers submit a draft only after waiver and identity are on file', () => {
    expect(canTransitionRentalStatus('draft', 'pending')).toBe(true)
    expect(canSubmitRentalRequest({
      status: 'draft',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe(true)
    expect(canSubmitRentalRequest({
      status: 'draft',
      waiver: null,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe(false)
    expect(canSubmitRentalRequest({
      status: 'pending',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe(false)
  })

  it('points customers at the next unfinished rental step', () => {
    expect(customerRentalNextLabel({
      status: 'draft',
      waiver: null,
      identity: null,
    })).toBe('Sign the waiver')
    expect(customerRentalNextPath({
      code: 'JRY-20260913-00001',
      status: 'draft',
      waiver: null,
      identity: null,
    })).toBe('/rentals/JRY-20260913-00001/waiver')
    expect(customerRentalNextLabel({
      status: 'draft',
      waiver: { uuid: 'waiver' } as never,
      identity: null,
    })).toBe('Take ID photos')
    expect(customerRentalNextLabel({
      status: 'pending',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe('Pay now')
    expect(customerRentalNextPath({
      code: 'JRY-20260913-00001',
      status: 'pending',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe('/rentals/JRY-20260913-00001/pay')
    expect(canCustomerPayRental({
      status: 'pending',
      waiver: null,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe(false)
    expect(canCustomerPayRental({
      status: 'paid',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe(false)
    expect(customerRentalNextLabel({
      status: 'awaiting_payment',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
    })).toBe('Pay now')
  })

  it('groups customer rentals into action needed, upcoming, and past', () => {
    const signed = { uuid: 'w' } as never
    const id = { submittedAt: '2026-10-01T00:00:00.000Z' }
    expect(customerRentalGroup({ status: 'draft', waiver: null, identity: null })).toBe('action')
    expect(customerRentalGroup({ status: 'awaiting_payment', waiver: signed, identity: id })).toBe('action')
    expect(customerRentalGroup({ status: 'pending', waiver: signed, identity: id })).toBe('action')
    expect(customerRentalGroup({ status: 'approved', waiver: signed, identity: id })).toBe('upcoming')
    expect(customerRentalGroup({ status: 'completed', waiver: signed, identity: id })).toBe('past')
    expect(customerRentalGroup({ status: 'cancelled', waiver: null, identity: null })).toBe('past')
  })

  it('breaks a booking into rent, discounts, commission, and what the shop keeps', () => {
    const sales = rentalSalesBreakdown({
      startsOn: '2026-10-21',
      endsOn: '2026-10-26',
      items: [{ dailyPrice: 1000, quantity: 1, lineTotal: 4700 }] as never,
      discountAmount: 0,
      totalAmount: 4700,
      commissionAmount: 500,
      commissioner: { uuid: 'c', firstName: 'Kanna', lastName: 'Latayada' },
      status: 'active',
    })

    expect(sales).toMatchObject({
      days: 5,
      baseDays: 5,
      baseListRent: 5000,
      baseRateDiscount: 300,
      voucherDiscount: 0,
      rent: 4700,
      commission: 500,
      commissionOnSale: 500,
      discounts: 300,
      grossRent: 5000,
      shopKeeps: 4200,
    })
    expect(rentalSalesBreakdown({
      startsOn: '2026-10-21',
      endsOn: '2026-10-26',
      items: [{ dailyPrice: 1000, quantity: 1, lineTotal: 4700 }] as never,
      discountAmount: 0,
      totalAmount: 4700,
      commissionAmount: 500,
      commissioner: { uuid: 'c', firstName: 'Kanna', lastName: 'Latayada' },
      status: 'completed',
    })).toMatchObject({ commission: 500, commissionOnSale: 500, shopKeeps: 4200 })
    expect(rentalSalesBreakdown({
      startsOn: '2026-10-21',
      endsOn: '2026-10-26',
      items: [{ dailyPrice: 1000, quantity: 1, lineTotal: 4700 }] as never,
      discountAmount: 0,
      totalAmount: 4700,
      commissionAmount: 300,
      commissioner: { uuid: 'c', firstName: 'Kanna', lastName: 'Latayada' },
      status: 'active',
      pendingExtensionAmount: 2000,
      extensionLines: [{
        uuid: 'e',
        previousEndsOn: '2026-10-24',
        endsOn: '2026-10-26',
        previousReturnAt: null,
        returnAt: '2026-10-26T02:00:00.000Z',
        days: 2,
        addedAmount: 2000,
        paymentStatus: 'unpaid',
      }],
    })).toMatchObject({
      baseEndsOn: '2026-10-24',
      baseDays: 3,
      baseListRent: 3000,
      baseRateDiscount: 300,
      baseRent: 2700,
      rent: 4700,
      pendingExtension: 2000,
      confirmedRent: 2700,
      commission: 300,
      commissionOnSale: 0,
      shopKeeps: 2700,
    })
    expect(rentalSalesBreakdown({
      startsOn: '2026-10-28',
      endsOn: '2026-10-29',
      items: [{ dailyPrice: 1000, quantity: 1, lineTotal: 1000 }] as never,
      discountAmount: 100,
      totalAmount: 900,
      commissionAmount: 300,
      commissioner: null,
    })).toMatchObject({ baseRateDiscount: 0, voucherDiscount: 100, discounts: 100, grossRent: 1000, rent: 900, commission: 0, shopKeeps: 900 })
  })

  it('lets admins mark a signed rental paid so it is recorded as a sale', () => {
    expect(canMarkAdminRentalPaid({
      status: 'awaiting_payment',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
      totalAmount: 1500,
    })).toBe(true)
    expect(canMarkAdminRentalPaid({
      status: 'draft',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
      totalAmount: 1500,
    })).toBe(true)
    expect(canMarkAdminRentalPaid({
      status: 'awaiting_payment',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
      totalAmount: 0,
    })).toBe(false)
    expect(canMarkAdminRentalPaid({
      status: 'paid',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
      totalAmount: 1500,
    })).toBe(false)
    expect(amountDue({ totalAmount: 1000, depositAmount: 500 })).toBe(1500)
    expect(amountToPay({ totalAmount: 1000 })).toBe(1000)
    // Payment Receive collects Total (rent + deposit), including a deposit-only total.
    expect(canMarkAdminRentalPaid({
      status: 'awaiting_payment',
      waiver: { uuid: 'waiver' } as never,
      identity: { submittedAt: '2026-09-13T00:00:00.000Z' },
      totalAmount: 0,
      depositAmount: 500,
    })).toBe(true)
  })

  it('releases a collected deposit from sales after the return time', () => {
    expect(paymentCollectedDeposit({ includesDeposit: true, depositAmount: 500 })).toBe(true)
    expect(paymentCollectedDeposit({ includesDeposit: true, depositReturnedAt: '2026-10-06T06:00:00.000Z' })).toBe(false)
    expect(paymentAmountAfterDepositReturn(1500, 500)).toBe(1000)
    expect(canCompleteAdminRental({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T06:00:00.000Z'))).toBe(true)
    expect(canCompleteAdminRental({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T05:59:00.000Z'))).toBe(false)
    expect(canForceCompleteAdminRental({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T05:59:00.000Z'))).toBe(true)
    expect(canCompleteAdminRental({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T05:59:00.000Z'), { force: true })).toBe(true)
    expect(canCompleteAdminRental({
      status: 'draft',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T05:59:00.000Z'), { force: true })).toBe(false)
    expect(canCompleteAdminRental({
      status: 'completed',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T08:00:00.000Z'))).toBe(false)
    expect(canForceCompleteAdminRental({
      status: 'completed',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, new Date('2026-10-06T05:59:00.000Z'))).toBe(false)
  })

  it('shows Return on open admin bookings due back today or earlier', () => {
    const now = new Date('2026-10-06T02:00:00.000Z')
    const booking = {
      status: 'approved' as const,
      startsOn: '2026-10-04',
      endsOn: '2026-10-06',
      pickupAt: '2026-10-04T06:00:00.000Z',
      returnAt: '2026-10-06T06:00:00.000Z',
    }

    expect(adminRentalBadgeStatus(booking, now)).toBe('return')
    expect(adminRentalBadgeStatus(booking, new Date('2026-10-08T02:00:00.000Z'))).toBe('return')
    expect(adminRentalBadgeStatus(booking, new Date('2026-10-05T02:00:00.000Z'))).toBe('approved')
    expect(adminRentalBadgeStatus({ ...booking, status: 'completed' }, now)).toBe('completed')
    expect(adminRentalBadgeStatus({ ...booking, status: 'overdue' }, now)).toBe('overdue')
    expect(adminRentalBadgeStatus({ ...booking, archivedAt: now.toISOString() }, now)).toBe('archived')

    const hourly = {
      ...booking,
      startsOn: '2026-10-06',
      pickupAt: '2026-10-06T01:00:00.000Z',
      returnAt: '2026-10-06T04:00:00.000Z',
    }
    expect(adminRentalBadgeStatus(hourly, now)).toBe('approved')
    expect(adminRentalBadgeStatus(hourly, new Date('2026-10-06T04:00:00.000Z'))).toBe('return')
  })

  it('flags late admin list bookings that are still out past return', () => {
    const now = new Date('2026-10-06T08:00:00.000Z')
    expect(isAdminRentalLate({
      status: 'overdue',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, now)).toBe(true)
    expect(isAdminRentalLate({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, now)).toBe(true)
    expect(isAdminRentalLate({
      status: 'approved',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T06:00:00.000Z',
    }, now)).toBe(true)
    expect(isAdminRentalLate({
      status: 'active',
      endsOn: '2026-10-06',
      returnAt: '2026-10-06T09:00:00.000Z',
    }, now)).toBe(false)
    expect(isAdminRentalLate({
      status: 'returned',
      endsOn: '2026-10-05',
      returnAt: '2026-10-05T06:00:00.000Z',
    }, now)).toBe(false)
  })

  it('maps a history row to a public entry without internal ids', () => {
    const entry = toPublicRentalHistoryEntry({
      uuid: '0b0f3f5e-7d0c-4c56-9a51-3b8a3a1f8f11',
      from_status: 'paid',
      to_status: 'paid',
      note: ' Admin updated the booking. ',
      created_at: '2026-11-16T03:28:28.338Z',
      changed_by_profile: [{ first_name: 'Shop', last_name: 'Admin' }],
      ...{ id: 7, rental_id: 51, changed_by: 5 },
    })

    expect(entry).toEqual({
      uuid: '0b0f3f5e-7d0c-4c56-9a51-3b8a3a1f8f11',
      fromStatus: 'paid',
      toStatus: 'paid',
      note: 'Admin updated the booking.',
      changedBy: 'Shop Admin',
      createdAt: '2026-11-16T03:28:28.338Z',
    })
    expect(toPublicRentalHistoryEntry({ uuid: 'u', from_status: null, to_status: 'draft', note: null, created_at: '2026-11-12T05:06:03.931Z', changed_by_profile: null }))
      .toMatchObject({ fromStatus: null, note: null, changedBy: null })
  })

  it('works out the balance or refund when a paid booking gets more or fewer days', () => {
    const paid = { paidAmount: 2500, includesDeposit: true, depositAmount: 500 }

    // Deposit is stripped: 2500 collected − 500 deposit = 2000 rent paid. newAmount is rent only.
    expect(paidPaymentChange({ ...paid, totalAmount: 3000 })).toEqual({ paidAmount: 2000, newAmount: 3000, balanceDue: 1000, refundDue: 0 })
    expect(paidPaymentChange({ ...paid, totalAmount: 1000 })).toEqual({ paidAmount: 2000, newAmount: 1000, balanceDue: 0, refundDue: 1000 })
    expect(paidPaymentChange({ ...paid, totalAmount: 2000 })).toEqual({ paidAmount: 2000, newAmount: 2000, balanceDue: 0, refundDue: 0 })
    expect(paidPaymentChange({ paidAmount: 2000, includesDeposit: false, depositAmount: 500, totalAmount: 3000 })).toMatchObject({ newAmount: 3000, balanceDue: 1000 })
    expect(paidPaymentChange({ ...paid, totalAmount: 4000, billedSeparately: 1000 })).toMatchObject({ newAmount: 3000, balanceDue: 1000 })
    expect(paidPaymentChange({ paidAmount: 1500.1, includesDeposit: true, depositAmount: 500, totalAmount: 1000.3 })).toMatchObject({ paidAmount: 1000.1, newAmount: 1000.3, balanceDue: 0.2 })
  })

  it('writes the balance or refund into the history note', () => {
    expect(paymentChangeNote({ paidAmount: 2500, newAmount: 3500, balanceDue: 1000, refundDue: 0 }, 'PHP'))
      .toBe('The booking now costs 3500.00 PHP and 2500.00 PHP is paid. Balance of 1000.00 PHP stays unpaid until it is marked paid.')
    expect(paymentChangeNote({ paidAmount: 2500, newAmount: 1500, balanceDue: 0, refundDue: 1000 }, 'PHP'))
      .toBe('The booking now costs 1500.00 PHP and 2500.00 PHP is paid. 1000.00 PHP stays to refund until it is marked refunded.')
    expect(paymentChangeNote({ paidAmount: 2500, newAmount: 2500, balanceDue: 0, refundDue: 0 }, 'PHP')).toBe('No balance or refund is open on this booking now.')
  })
})
