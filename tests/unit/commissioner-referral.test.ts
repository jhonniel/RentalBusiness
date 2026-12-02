import { describe, expect, it } from 'vitest'
import {
  commissionerBookingPath,
  commissionerBookingUrl,
  commissionerShareToken,
  normalizeCommissionerReferral,
  normalizeCommissionerReferralCode,
  withCommissionerReferralQuery,
} from '../../utils/commissioner-referral'
import { createRentalSchema } from '../../utils/rental-validation'
import { addCalendarDays } from '../../utils/expense'
import { calendarDateInZone } from '../../utils/datetime'

describe('commissioner referral helpers', () => {
  it('builds a public share path from a short referral code', () => {
    expect(commissionerBookingPath('a7k2x9')).toBe('/c/a7k2x9')
    expect(commissionerBookingUrl('https://jryrentals.online/', 'a7k2x9'))
      .toBe('https://jryrentals.online/c/a7k2x9')
  })

  it('prefers referral_code over uuid for share tokens', () => {
    expect(commissionerShareToken({
      uuid: '11111111-1111-4111-8111-111111111111',
      referralCode: 'a7k2x9',
    })).toBe('a7k2x9')
    expect(commissionerShareToken({
      uuid: '11111111-1111-4111-8111-111111111111',
      referralCode: null,
    })).toBe('11111111-1111-4111-8111-111111111111')
  })

  it('accepts short codes or uuids as link tokens', () => {
    expect(normalizeCommissionerReferralCode('a7k2x9')).toBe('a7k2x9')
    expect(normalizeCommissionerReferralCode('A7K2X9')).toBe('a7k2x9')
    expect(normalizeCommissionerReferralCode('11111111-1111-4111-8111-111111111111'))
      .toBe('11111111-1111-4111-8111-111111111111')
    expect(normalizeCommissionerReferralCode('not-a-code')).toBeNull()
    expect(normalizeCommissionerReferralCode('abcdefg')).toBeNull()
  })

  it('keeps remembered booking referrals as uuids only', () => {
    expect(normalizeCommissionerReferral('11111111-1111-4111-8111-111111111111'))
      .toBe('11111111-1111-4111-8111-111111111111')
    expect(normalizeCommissionerReferral('a7k2x9')).toBeNull()
    expect(normalizeCommissionerReferral('')).toBeNull()
  })

  it('appends a remembered commissioner to booking query maps', () => {
    const uuid = '11111111-1111-4111-8111-111111111111'
    expect(withCommissionerReferralQuery({ product: 'sony-a7-iv' }, uuid)).toEqual({
      product: 'sony-a7-iv',
      commissioner: uuid,
    })
  })
})

describe('createRentalSchema commissioner referral', () => {
  it('accepts an optional commissionerUuid on a customer booking', () => {
    const startsOn = addCalendarDays(calendarDateInZone(), 1)
    const endsOn = addCalendarDays(startsOn, 2)
    const parsed = createRentalSchema.parse({
      productSlug: 'sony-a7-iv',
      startsOn,
      endsOn,
      quantity: 1,
      firstName: 'Ana',
      lastName: 'Reyes',
      commissionerUuid: '11111111-1111-4111-8111-111111111111',
    })
    expect(parsed.commissionerUuid).toBe('11111111-1111-4111-8111-111111111111')
  })
})
