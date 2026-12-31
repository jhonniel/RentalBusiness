import { z } from 'zod'

export const REFERRAL_SETTING_KEY = 'referral_program'
export const REFERRAL_STORAGE_KEY = 'jry-invite-code'
export const REFERRAL_PROMPT_SEEN_KEY = 'jry-referral-prompt-seen'
export const REFERRAL_SETUP_SQL = 'supabase/migrations/20261225150000_customer_referrals.sql'
export const REFERRAL_SETUP_MESSAGE = `Paste ${REFERRAL_SETUP_SQL} in Supabase to turn on the referral program.`
export const REFERRAL_WALLET_SQL = 'supabase/migrations/20261225180000_referral_wallet.sql'

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface ReferralProgramSettings {
  enabled: boolean
  referrerAmount: number | null
  refereeAmount: number | null
  referrerVoucherUuid: string | null
  refereeVoucherUuid: string | null
}

export const DEFAULT_REFERRAL_PROGRAM: ReferralProgramSettings = {
  enabled: false,
  referrerAmount: null,
  refereeAmount: null,
  referrerVoucherUuid: null,
  refereeVoucherUuid: null,
}

function readAmount(value: unknown) {
  const amount = Number(value)
  if (!Number.isFinite(amount) || amount <= 0) {
    return null
  }
  return Math.round(amount * 100) / 100
}

const referralAmountField = z.preprocess(
  value => value === '' || value === undefined ? null : value,
  z.union([
    z.null(),
    z.coerce.number().min(0.01, 'Enter a peso amount greater than zero.').max(100000),
  ]),
)

export const referralProgramSettingsSchema = z.object({
  enabled: z.boolean(),
  referrerAmount: referralAmountField,
  refereeAmount: referralAmountField,
  referrerVoucherUuid: z.string().uuid().nullable().optional(),
  refereeVoucherUuid: z.string().uuid().nullable().optional(),
}).strict().refine(value => !value.enabled || Boolean(value.referrerAmount && value.refereeAmount), {
  message: 'Enter a peso amount for both the inviter and the new account.',
  path: ['referrerAmount'],
})

export type ReferralProgramSettingsInput = z.infer<typeof referralProgramSettingsSchema>

export const referralClaimSchema = z.object({
  code: z.string().trim().min(1, 'Enter a referral code.').max(16),
}).strict()

export function readReferralProgramSettings(value: unknown): ReferralProgramSettings {
  if (!value || typeof value !== 'object') {
    return DEFAULT_REFERRAL_PROGRAM
  }

  const row = value as Record<string, unknown>
  return {
    enabled: row.enabled === true,
    referrerAmount: readAmount(row.referrerAmount),
    refereeAmount: readAmount(row.refereeAmount),
    referrerVoucherUuid: typeof row.referrerVoucherUuid === 'string' ? row.referrerVoucherUuid : null,
    refereeVoucherUuid: typeof row.refereeVoucherUuid === 'string' ? row.refereeVoucherUuid : null,
  }
}

export function referralRewardLabel(amount: number) {
  return `₱${amount.toFixed(2)} wallet credit`
}

export function deriveReferralAmount(
  savedAmount: number | null,
  template: { discount_type: string, discount_value: number } | null,
) {
  if (savedAmount && savedAmount > 0) {
    return savedAmount
  }
  if (template?.discount_type === 'fixed' && Number(template.discount_value) > 0) {
    return Math.round(Number(template.discount_value) * 100) / 100
  }
  return null
}

export function normalizeInviteCode(value: unknown) {
  return String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function isInviteCode(value: unknown) {
  const code = normalizeInviteCode(value)
  return code.length >= 6 && code.length <= 12
}

export function generateInviteCode() {
  let body = ''
  for (let index = 0; index < 8; index += 1) {
    body += INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)]
  }
  return body
}

export function invitePath(code: string) {
  return `/invite/${normalizeInviteCode(code)}`
}

export function inviteUrl(origin: string, code: string) {
  return `${origin.replace(/\/$/, '')}${invitePath(code)}`
}

export function inviteShareMessage(code: string, link: string) {
  const inviteCode = normalizeInviteCode(code)
  return [
    'Join me on JRY Rentals.',
    `Use my invite code ${inviteCode} or open this link:`,
    link,
  ].join('\n')
}

export function rememberInviteCode(code: unknown) {
  if (!import.meta.client) {
    return
  }
  const next = normalizeInviteCode(code)
  if (!isInviteCode(next)) {
    return
  }
  sessionStorage.setItem(REFERRAL_STORAGE_KEY, next)
}

export function readRememberedInviteCode() {
  if (!import.meta.client) {
    return ''
  }
  return normalizeInviteCode(sessionStorage.getItem(REFERRAL_STORAGE_KEY) || '')
}

export function clearRememberedInviteCode() {
  if (!import.meta.client) {
    return
  }
  sessionStorage.removeItem(REFERRAL_STORAGE_KEY)
}

export function referralAccountIsNew(input: {
  role: string
  invitePromptedAt: string | null
  claimed: boolean
  hasRentals: boolean
}) {
  if (input.role !== 'customer' && input.role !== 'commissioner') {
    return false
  }
  if (input.invitePromptedAt || input.claimed || input.hasRentals) {
    return false
  }
  return true
}

function referralPromptSeenKey(profileUuid: string) {
  return `${REFERRAL_PROMPT_SEEN_KEY}:${profileUuid}`
}

export function markReferralPromptSeen(profileUuid: string | null | undefined) {
  if (!import.meta.client || !profileUuid) {
    return
  }
  localStorage.setItem(referralPromptSeenKey(profileUuid), '1')
}

export function readReferralPromptSeen(profileUuid: string | null | undefined) {
  if (!import.meta.client || !profileUuid) {
    return false
  }
  return localStorage.getItem(referralPromptSeenKey(profileUuid)) === '1'
}
