import { z } from 'zod'
import { calendarDateInZone } from './datetime'

export const SOCIAL_GIVEAWAY_SETTING_KEY = 'social_giveaway'
export const SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY = 'jry-giveaway-vid'
export const SOCIAL_GIVEAWAY_CLAIM_STORAGE_KEY = 'jry-giveaway-claim'
/** Session flag: the claim token of the prize this visitor already scratched open. */
export const SOCIAL_GIVEAWAY_SCRATCHED_STORAGE_KEY = 'jry-giveaway-scratched'
export const DEFAULT_CLAIM_TTL_HOURS = 24
export const DEFAULT_WIN_CHANCE_PERCENT = 10
export const DEFAULT_MAX_WINNERS_PER_DAY = 3

export interface SocialGiveawaySettings {
  /** Manila YYYY-MM-DD when winners are allowed. Null/other day = off. */
  enabledOn: string | null
  winChancePercent: number
  maxWinnersPerDay: number
  claimTtlHours: number
  requiredSocialLinkUuids: string[]
  voucherPoolUuids: string[]
}

export const DEFAULT_SOCIAL_GIVEAWAY: SocialGiveawaySettings = {
  enabledOn: null,
  winChancePercent: DEFAULT_WIN_CHANCE_PERCENT,
  maxWinnersPerDay: DEFAULT_MAX_WINNERS_PER_DAY,
  claimTtlHours: DEFAULT_CLAIM_TTL_HOURS,
  requiredSocialLinkUuids: [],
  voucherPoolUuids: [],
}

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable()

export const socialGiveawaySettingsSchema = z.object({
  enabledOn: dateSchema,
  winChancePercent: z.number().min(0).max(100),
  maxWinnersPerDay: z.number().int().min(0).max(1000),
  claimTtlHours: z.number().int().min(1).max(168),
  requiredSocialLinkUuids: z.array(z.string().uuid()).max(20),
  voucherPoolUuids: z.array(z.string().uuid()).max(50),
}).strict().superRefine((value, ctx) => {
  if (value.enabledOn && value.voucherPoolUuids.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Pick at least one voucher for the pool when winners are on.',
      path: ['voucherPoolUuids'],
    })
  }
  if (value.enabledOn && value.requiredSocialLinkUuids.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Pick at least one social button visitors must open.',
      path: ['requiredSocialLinkUuids'],
    })
  }
})

export type SocialGiveawaySettingsInput = z.infer<typeof socialGiveawaySettingsSchema>

export const socialGiveawayDrawSchema = z.object({
  pageCode: z.string().min(8).max(32),
  visitorId: z.string().uuid(),
  openedLinkUuids: z.array(z.string().uuid()).max(20),
  followed: z.literal(true),
}).strict()

export type SocialGiveawayDrawInput = z.infer<typeof socialGiveawayDrawSchema>

export const socialGiveawayClaimSchema = z.object({
  claimToken: z.string().uuid(),
}).strict()

export type SocialGiveawayClaimInput = z.infer<typeof socialGiveawayClaimSchema>

export function readSocialGiveawaySettings(value: unknown): SocialGiveawaySettings {
  const parsed = socialGiveawaySettingsSchema.safeParse(value)
  if (!parsed.success) {
    return { ...DEFAULT_SOCIAL_GIVEAWAY }
  }
  return {
    enabledOn: parsed.data.enabledOn,
    winChancePercent: parsed.data.winChancePercent,
    maxWinnersPerDay: parsed.data.maxWinnersPerDay,
    claimTtlHours: parsed.data.claimTtlHours,
    requiredSocialLinkUuids: [...new Set(parsed.data.requiredSocialLinkUuids)],
    voucherPoolUuids: [...new Set(parsed.data.voucherPoolUuids)],
  }
}

/** True only when admin enabled winners for this Manila calendar day. Does not guarantee a win. */
export function isGiveawayLiveToday(settings: SocialGiveawaySettings, today: string = calendarDateInZone()) {
  return Boolean(settings.enabledOn && settings.enabledOn === today)
}

/**
 * Random roll. Cap is a ceiling only — enable day + chance can still yield zero winners.
 * `rollUnit` is in [0, 100).
 */
export function rollGiveawayWin(input: {
  winChancePercent: number
  winnersSoFar: number
  maxWinnersPerDay: number
  rollUnit?: number
}) {
  if (input.maxWinnersPerDay <= 0 || input.winnersSoFar >= input.maxWinnersPerDay) {
    return false
  }
  if (input.winChancePercent <= 0) {
    return false
  }
  if (input.winChancePercent >= 100) {
    return true
  }
  const roll = input.rollUnit ?? (Math.random() * 100)
  return roll < input.winChancePercent
}

export function requiredLinksOpened(required: string[], opened: string[]) {
  if (!required.length) {
    return false
  }
  const set = new Set(opened)
  return required.every(uuid => set.has(uuid))
}

export function claimExpiresAt(ttlHours: number, from = new Date()) {
  return new Date(from.getTime() + Math.max(1, ttlHours) * 60 * 60 * 1000).toISOString()
}

export function pickRandomPoolUuid(uuids: string[], index?: number) {
  if (!uuids.length) {
    return null
  }
  const pick = index == null
    ? Math.floor(Math.random() * uuids.length)
    : ((index % uuids.length) + uuids.length) % uuids.length
  return uuids[pick] ?? null
}
