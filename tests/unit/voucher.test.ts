import { describe, expect, it } from 'vitest'
import { applyVoucherSchema, voucherInputSchema } from '../../utils/voucher-validation'
import {
  generateVoucherCode,
  normalizeVoucherCode,
  ownedVoucherSource,
  ownedVoucherState,
  quoteVoucherDiscount,
  toOwnedVoucher,
  toPublicRentalVoucher,
  voucherDisplayStatus,
  voucherIsRedeemable,
} from '../../utils/voucher'

describe('voucher codes', () => {
  it('normalizes and generates shop codes without ambiguous characters', () => {
    expect(normalizeVoucherCode(' jry-ab12! ')).toBe('JRY-AB12')
    expect(generateVoucherCode()).toMatch(/^JRY-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/)
  })
})

describe('voucher quotes', () => {
  it('caps percent and fixed discounts at the subtotal', () => {
    expect(quoteVoucherDiscount({ type: 'percent', value: 10, subtotal: 1000 })).toBe(100)
    expect(quoteVoucherDiscount({ type: 'percent', value: 100, subtotal: 2500 })).toBe(2500)
    expect(quoteVoucherDiscount({ type: 'fixed', value: 200, subtotal: 150 })).toBe(150)
    expect(quoteVoucherDiscount({ type: 'fixed', value: 200, subtotal: 500 })).toBe(200)
  })
})

describe('voucher redeemability', () => {
  const base = {
    uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    code: 'JRY-WELCOME',
    name: 'Welcome',
    discount_type: 'percent' as const,
    discount_value: 10,
    max_redemptions: 5,
    redeemed_count: 1,
    min_subtotal: 1000,
    starts_on: '2026-09-01',
    ends_on: '2026-09-30',
    status: 'active' as const,
    first_time_only: false,
    created_at: '2026-09-01T00:00:00.000Z',
  }

  it('rejects inactive, expired, used-up, and below-minimum codes', () => {
    expect(voucherIsRedeemable(base, 2000, '2026-09-19')).toBeNull()
    expect(voucherIsRedeemable({ ...base, status: 'disabled' }, 2000, '2026-09-19')).toBe('That voucher is not active.')
    expect(voucherIsRedeemable(base, 2000, '2026-10-01')).toBe('That voucher has expired.')
    expect(voucherIsRedeemable(base, 2000, '2026-08-31')).toBe('That voucher is not valid yet.')
    expect(voucherIsRedeemable({ ...base, redeemed_count: 5 }, 2000, '2026-09-19')).toBe('That voucher has already been used up.')
    expect(voucherIsRedeemable(base, 500, '2026-09-19')).toBe('This booking does not meet the minimum amount for that voucher.')
    expect(voucherDisplayStatus(base, '2026-10-01')).toBe('expired')
    expect(voucherDisplayStatus(base, '2026-08-31')).toBe('scheduled')
  })
})

describe('voucher validation', () => {
  it('generates a code when blank and rejects a percent over 100', () => {
    const parsed = voucherInputSchema.parse({
      name: 'Welcome',
      code: '',
      discountType: 'percent',
      discountValue: 15,
      status: 'active',
    })
    expect(parsed.code).toMatch(/^JRY-/)

    expect(voucherInputSchema.safeParse({
      name: 'Too much',
      code: 'JRY-OVER',
      discountType: 'percent',
      discountValue: 150,
    }).success).toBe(false)

    expect(applyVoucherSchema.parse({ code: ' jry-ab12 ' })).toMatchObject({ code: 'JRY-AB12' })
    expect(voucherInputSchema.parse({
      name: 'First booking',
      code: 'JRY-NEW',
      discountType: 'percent',
      discountValue: 5,
      status: 'active',
      firstTimeOnly: true,
    }).firstTimeOnly).toBe(true)
  })
})

describe('rental voucher mapper', () => {
  it('exposes the applied code without an internal id', () => {
    expect(toPublicRentalVoucher({
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      code: 'JRY-WELCOME',
      name: 'Welcome',
      discount_amount: 350,
    })).toEqual({
      uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      code: 'JRY-WELCOME',
      name: 'Welcome',
      discountAmount: 350,
    })
    expect(toPublicRentalVoucher([])).toBeNull()
  })
})

describe('personal vouchers on the profile', () => {
  const row = {
    uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    code: 'JRY-THANKS',
    name: 'Feedback · JRY-20261127-00063 (from JRY-TEMPLATE)',
    discount_type: 'percent' as const,
    discount_value: 10,
    max_redemptions: 1,
    redeemed_count: 0,
    min_subtotal: 500,
    starts_on: '2026-12-01',
    ends_on: '2026-12-31',
    status: 'active' as const,
    first_time_only: false,
    owner_profile_id: 41,
    created_at: '2026-12-01T00:00:00.000Z',
  }

  it('shows the code and discount but never the internal name, owner id, or template code', () => {
    const voucher = toOwnedVoucher(row, '2026-12-07')
    expect(voucher).toEqual({
      uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      code: 'JRY-THANKS',
      label: '10% off your next rental',
      minSubtotal: 500,
      endsOn: '2026-12-31',
      source: 'feedback',
      state: 'available',
      createdAt: '2026-12-01T00:00:00.000Z',
    })
    expect(JSON.stringify(voucher)).not.toContain('JRY-TEMPLATE')
    expect(JSON.stringify(voucher)).not.toContain('41')
  })

  it('marks a code used once redeemed and expired after its last day', () => {
    expect(ownedVoucherState(row, '2026-12-31')).toBe('available')
    expect(ownedVoucherState(row, '2027-01-01')).toBe('expired')
    expect(ownedVoucherState({ ...row, redeemed_count: 1 }, '2026-12-07')).toBe('used')
    expect(ownedVoucherState({ ...row, redeemed_count: 1 }, '2027-01-01')).toBe('used')
    expect(ownedVoucherState({ ...row, ends_on: null }, '2030-01-01')).toBe('available')
  })

  it('tells feedback thank-you codes from giveaway prizes', () => {
    expect(ownedVoucherSource('Feedback · JRY-1 (from X)')).toBe('feedback')
    expect(ownedVoucherSource('Giveaway · Follow and win')).toBe('giveaway')
    expect(ownedVoucherSource('Welcome')).toBe('other')
  })
})
