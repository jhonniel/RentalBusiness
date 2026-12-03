import { describe, expect, it } from 'vitest'
import {
  claimExpiresAt,
  isGiveawayLiveToday,
  pickRandomPoolUuid,
  readSocialGiveawaySettings,
  requiredLinksOpened,
  rollGiveawayWin,
  socialGiveawaySettingsSchema,
} from '../../utils/social-giveaway'

describe('social giveaway', () => {
  it('is live only on the enabled Manila date', () => {
    expect(isGiveawayLiveToday({
      enabledOn: '2026-12-03',
      winChancePercent: 10,
      maxWinnersPerDay: 3,
      claimTtlHours: 24,
      requiredSocialLinkUuids: [],
      voucherPoolUuids: [],
    }, '2026-12-03')).toBe(true)
    expect(isGiveawayLiveToday({
      enabledOn: '2026-12-03',
      winChancePercent: 10,
      maxWinnersPerDay: 3,
      claimTtlHours: 24,
      requiredSocialLinkUuids: [],
      voucherPoolUuids: [],
    }, '2026-12-04')).toBe(false)
  })

  it('rolls randomly and never forces a winner when chance is low', () => {
    expect(rollGiveawayWin({
      winChancePercent: 10,
      winnersSoFar: 0,
      maxWinnersPerDay: 5,
      rollUnit: 50,
    })).toBe(false)
    expect(rollGiveawayWin({
      winChancePercent: 10,
      winnersSoFar: 0,
      maxWinnersPerDay: 5,
      rollUnit: 5,
    })).toBe(true)
  })

  it('treats max winners as a ceiling, not a quota', () => {
    expect(rollGiveawayWin({
      winChancePercent: 100,
      winnersSoFar: 3,
      maxWinnersPerDay: 3,
      rollUnit: 0,
    })).toBe(false)
    expect(rollGiveawayWin({
      winChancePercent: 100,
      winnersSoFar: 0,
      maxWinnersPerDay: 0,
      rollUnit: 0,
    })).toBe(false)
  })

  it('requires every configured social link to be opened', () => {
    const required = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222']
    expect(requiredLinksOpened(required, [required[0]!])).toBe(false)
    expect(requiredLinksOpened(required, required)).toBe(true)
    expect(requiredLinksOpened([], [])).toBe(false)
  })

  it('reads settings and rejects enabled day without a voucher pool', () => {
    expect(readSocialGiveawaySettings({ winChancePercent: 5 }).winChancePercent).toBe(10)
    const ok = socialGiveawaySettingsSchema.safeParse({
      enabledOn: '2026-12-03',
      winChancePercent: 15,
      maxWinnersPerDay: 2,
      claimTtlHours: 24,
      requiredSocialLinkUuids: ['11111111-1111-4111-8111-111111111111'],
      voucherPoolUuids: ['33333333-3333-4333-8333-333333333333'],
    })
    expect(ok.success).toBe(true)
    const bad = socialGiveawaySettingsSchema.safeParse({
      enabledOn: '2026-12-03',
      winChancePercent: 15,
      maxWinnersPerDay: 2,
      claimTtlHours: 24,
      requiredSocialLinkUuids: ['11111111-1111-4111-8111-111111111111'],
      voucherPoolUuids: [],
    })
    expect(bad.success).toBe(false)
  })

  it('picks from the pool and builds claim expiry', () => {
    expect(pickRandomPoolUuid(['a', 'b'], 1)).toBe('b')
    expect(pickRandomPoolUuid([])).toBeNull()
    const expires = claimExpiresAt(2, new Date('2026-12-03T00:00:00.000Z'))
    expect(expires).toBe('2026-12-03T02:00:00.000Z')
  })
})
