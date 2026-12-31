import type { VoucherDiscountType, VoucherStatus } from './constants'
import { monthKey, shiftMonth } from './calendar'
import { calendarDateInZone } from './datetime'
import { fromMinorUnits, toMinorUnits } from './currency'
import { feedbackRewardLabel } from './feedback-reward'

const VOUCHER_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export interface VoucherRow {
  uuid: string
  code: string
  name: string
  discount_type: VoucherDiscountType
  discount_value: number
  max_redemptions: number | null
  redeemed_count: number
  min_subtotal: number
  starts_on: string | null
  ends_on: string | null
  status: VoucherStatus
  first_time_only?: boolean
  owner_profile_id?: number | null
  created_at: string
}

export type OwnedVoucherSource = 'feedback' | 'giveaway' | 'referral' | 'other'
export type OwnedVoucherState = 'available' | 'used' | 'expired'

export interface OwnedVoucher {
  uuid: string
  code: string
  /** For example "10% off your next rental". */
  label: string
  minSubtotal: number
  endsOn: string | null
  source: OwnedVoucherSource
  state: OwnedVoucherState
  createdAt: string
}

export interface VoucherRedemptionRow {
  uuid: string
  code: string
  name: string
  discount_amount: number
}

export function normalizeVoucherCode(value: string) {
  return value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '')
}

export function generateVoucherCode() {
  let body = ''
  for (let index = 0; index < 6; index += 1) {
    body += VOUCHER_ALPHABET[Math.floor(Math.random() * VOUCHER_ALPHABET.length)]
  }
  return `JRY-${body}`
}

export function quoteVoucherDiscount(input: {
  type: VoucherDiscountType
  value: number
  subtotal: number
}) {
  const subtotal = Math.max(0, input.subtotal)
  if (input.type === 'percent') {
    return fromMinorUnits(toMinorUnits(subtotal * (input.value / 100)))
  }

  return fromMinorUnits(toMinorUnits(Math.min(input.value, subtotal)))
}

export function voucherDisplayStatus(row: Pick<VoucherRow, 'status' | 'starts_on' | 'ends_on'>, today = calendarDateInZone()) {
  if (row.status !== 'active') {
    return row.status
  }

  if (row.ends_on && row.ends_on < today) {
    return 'expired'
  }

  if (row.starts_on && row.starts_on > today) {
    return 'scheduled'
  }

  return 'active'
}

/** Shop codes are open. A personal code can be used by the owning customer, or by the commissioner on that customer's booking. */
export function voucherOwnerAllowsRedeem(
  ownerProfileId: number | null | undefined,
  customerId: number,
  commissionerProfileId?: number,
) {
  if (ownerProfileId == null) {
    return true
  }
  if (ownerProfileId === customerId) {
    return true
  }
  return commissionerProfileId != null && ownerProfileId === commissionerProfileId
}

export function voucherIsRedeemable(row: VoucherRow, subtotal: number, today = calendarDateInZone()) {
  if (row.status !== 'active') {
    return 'That voucher is not active.'
  }

  if (row.starts_on && row.starts_on > today) {
    return 'That voucher is not valid yet.'
  }

  if (row.ends_on && row.ends_on < today) {
    return 'That voucher has expired.'
  }

  if (row.max_redemptions !== null && row.redeemed_count >= row.max_redemptions) {
    return 'That voucher has already been used up.'
  }

  if (subtotal < Number(row.min_subtotal)) {
    return 'This booking does not meet the minimum amount for that voucher.'
  }

  return null
}

export function toPublicVoucher(row: VoucherRow) {
  return {
    uuid: row.uuid,
    code: row.code,
    name: row.name,
    discountType: row.discount_type,
    discountValue: Number(row.discount_value),
    maxRedemptions: row.max_redemptions,
    redeemedCount: row.redeemed_count,
    minSubtotal: Number(row.min_subtotal),
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    displayStatus: voucherDisplayStatus(row),
    firstTimeOnly: Boolean(row.first_time_only),
    createdAt: row.created_at,
  }
}

/** Where a customer's personal code came from, read from the name the server gave it. */
export function ownedVoucherSource(name: string): OwnedVoucherSource {
  if (name.startsWith('Feedback ·')) {
    return 'feedback'
  }
  if (name.startsWith('Giveaway ·')) {
    return 'giveaway'
  }
  return name.startsWith('Referral ·') ? 'referral' : 'other'
}

export function ownedVoucherState(
  row: Pick<VoucherRow, 'max_redemptions' | 'redeemed_count' | 'ends_on'>,
  today = calendarDateInZone(),
): OwnedVoucherState {
  if (row.max_redemptions !== null && row.redeemed_count >= row.max_redemptions) {
    return 'used'
  }
  return row.ends_on && row.ends_on < today ? 'expired' : 'available'
}

/**
 * A personal voucher as its owner sees it on their profile.
 * The internal name is left out: it carries the booking code and the shop's template code.
 */
export function toOwnedVoucher(row: VoucherRow, today = calendarDateInZone()): OwnedVoucher {
  return {
    uuid: row.uuid,
    code: row.code,
    label: feedbackRewardLabel({ discountType: row.discount_type, discountValue: Number(row.discount_value) }),
    minSubtotal: Number(row.min_subtotal),
    endsOn: row.ends_on,
    source: ownedVoucherSource(row.name),
    state: ownedVoucherState(row, today),
    createdAt: row.created_at,
  }
}

export const VOUCHER_USAGE_KIND_LABELS: Record<OwnedVoucherSource, string> = {
  feedback: 'Feedback',
  giveaway: 'Giveaway',
  referral: 'Referral',
  other: 'Shop code',
}

export const VOUCHER_MOST_USED_LIMIT = 8
export const VOUCHER_USAGE_MONTHS = 6

export interface VoucherUsageRedemption {
  name: string
  discountAmount: number
  redeemedAt: string
  discountType: VoucherDiscountType | null
}

export interface VoucherMostUsed {
  uuid: string
  code: string
  name: string
  timesUsed: number
  kind: OwnedVoucherSource
  discountType: VoucherDiscountType
}

export interface VoucherUsagePoint {
  key: string
  label: string
  value: number
}

export interface VoucherUsageAnalytics {
  unused: number
  usedCodes: number
  discountGiven: number
  mostUsed: VoucherMostUsed[]
  byKind: VoucherUsagePoint[]
  byDiscountType: VoucherUsagePoint[]
  byMonth: VoucherUsagePoint[]
}

export function voucherUsageMonthKeys(today = calendarDateInZone(), count = VOUCHER_USAGE_MONTHS) {
  const keys: string[] = []
  let current = monthKey(today)
  for (let index = 0; index < count; index += 1) {
    keys.unshift(current)
    current = shiftMonth(current, -1)
  }
  return keys
}

export function voucherUsageMonthLabel(month: string) {
  const [year, monthNumber] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, monthNumber - 1, 1)))
}

export function buildVoucherUsageAnalytics(input: {
  totalVouchers: number
  usedCodes: number
  mostUsed: Array<{
    uuid: string
    code: string
    name: string
    redeemed_count: number
    discount_type: VoucherDiscountType
  }>
  redemptions: VoucherUsageRedemption[]
  today?: string
}): VoucherUsageAnalytics {
  const kindCounts: Record<OwnedVoucherSource, number> = {
    feedback: 0,
    giveaway: 0,
    referral: 0,
    other: 0,
  }
  const discountCounts = { percent: 0, fixed: 0 }
  const monthCounts = new Map(voucherUsageMonthKeys(input.today).map(key => [key, 0]))
  let discountMinor = 0

  for (const row of input.redemptions) {
    kindCounts[ownedVoucherSource(row.name)] += 1
    if (row.discountType === 'percent' || row.discountType === 'fixed') {
      discountCounts[row.discountType] += 1
    }
    const month = monthKey(calendarDateInZone(row.redeemedAt))
    if (monthCounts.has(month)) {
      monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1)
    }
    discountMinor += toMinorUnits(Number(row.discountAmount) || 0)
  }

  return {
    unused: Math.max(0, input.totalVouchers - input.usedCodes),
    usedCodes: input.usedCodes,
    discountGiven: fromMinorUnits(discountMinor),
    mostUsed: input.mostUsed.slice(0, VOUCHER_MOST_USED_LIMIT).map(row => ({
      uuid: row.uuid,
      code: row.code,
      name: row.name,
      timesUsed: row.redeemed_count,
      kind: ownedVoucherSource(row.name),
      discountType: row.discount_type,
    })),
    byKind: (Object.keys(VOUCHER_USAGE_KIND_LABELS) as OwnedVoucherSource[]).map(kind => ({
      key: kind,
      label: VOUCHER_USAGE_KIND_LABELS[kind],
      value: kindCounts[kind],
    })),
    byDiscountType: [
      { key: 'percent', label: 'Percent', value: discountCounts.percent },
      { key: 'fixed', label: 'Fixed ₱', value: discountCounts.fixed },
    ],
    byMonth: [...monthCounts.entries()].map(([key, value]) => ({
      key,
      label: voucherUsageMonthLabel(key),
      value,
    })),
  }
}

export function toPublicRentalVoucher(row: VoucherRedemptionRow | VoucherRedemptionRow[] | null | undefined) {
  const redemption = Array.isArray(row) ? row[0] : row
  if (!redemption) {
    return null
  }

  return {
    uuid: redemption.uuid,
    code: redemption.code,
    name: redemption.name,
    discountAmount: Number(redemption.discount_amount),
  }
}
