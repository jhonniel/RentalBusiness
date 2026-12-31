import { describe, expect, it } from 'vitest'
import {
  generateInviteCode,
  invitePath,
  inviteShareMessage,
  inviteUrl,
  isInviteCode,
  normalizeInviteCode,
  readReferralProgramSettings,
  referralAccountIsNew,
  referralClaimSchema,
  referralProgramSettingsSchema,
} from '../../utils/referral'

describe('customer referrals', () => {
  it('normalizes invite codes and builds the invite path', () => {
    expect(normalizeInviteCode(' ab-cd 2345 ')).toBe('ABCD2345')
    expect(isInviteCode('ABCD2345')).toBe(true)
    expect(isInviteCode('short')).toBe(false)
    expect(invitePath('abcd2345')).toBe('/invite/ABCD2345')
    expect(inviteShareMessage('abcd2345', inviteUrl('https://jryrentals.online', 'abcd2345'))).toBe([
      'Join me on JRY Rentals.',
      'Use my invite code ABCD2345 or open this link:',
      'https://jryrentals.online/invite/ABCD2345',
    ].join('\n'))
  })

  it('creates an 8-character invite code', () => {
    expect(generateInviteCode()).toMatch(/^[A-Z0-9]{8}$/)
  })

  it('reads saved program settings and requires both peso amounts when enabled', () => {
    expect(readReferralProgramSettings({ enabled: true, referrerAmount: 20, refereeAmount: 20 })).toMatchObject({
      enabled: true,
      referrerAmount: 20,
      refereeAmount: 20,
    })
    expect(readReferralProgramSettings({
      enabled: true,
      referrerVoucherUuid: '11111111-1111-4111-8111-111111111111',
      refereeVoucherUuid: '22222222-2222-4222-8222-222222222222',
    })).toMatchObject({ enabled: true, referrerAmount: null })
    expect(referralProgramSettingsSchema.safeParse({
      enabled: true,
      referrerAmount: null,
      refereeAmount: null,
    }).success).toBe(false)
    expect(referralProgramSettingsSchema.safeParse({
      enabled: true,
      referrerAmount: 20,
      refereeAmount: 15,
    }).success).toBe(true)
    expect(referralClaimSchema.safeParse({ code: 'ABCD2345' }).success).toBe(true)
  })

  it('asks for a referral code only for a new account that has not booked yet', () => {
    expect(referralAccountIsNew({
      role: 'customer',
      invitePromptedAt: null,
      claimed: false,
      hasRentals: false,
    })).toBe(true)
    expect(referralAccountIsNew({
      role: 'customer',
      invitePromptedAt: '2026-12-31T00:00:00.000Z',
      claimed: false,
      hasRentals: false,
    })).toBe(false)
    expect(referralAccountIsNew({
      role: 'customer',
      invitePromptedAt: null,
      claimed: true,
      hasRentals: false,
    })).toBe(false)
    expect(referralAccountIsNew({
      role: 'customer',
      invitePromptedAt: null,
      claimed: false,
      hasRentals: true,
    })).toBe(false)
    expect(referralAccountIsNew({
      role: 'admin',
      invitePromptedAt: null,
      claimed: false,
      hasRentals: false,
    })).toBe(false)
  })
})
