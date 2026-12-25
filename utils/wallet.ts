import { fromMinorUnits, toMinorUnits } from './currency'

export const WALLET_SETUP_SQL = 'supabase/migrations/20261225180000_referral_wallet.sql'
export const WALLET_SETUP_MESSAGE = `Paste ${WALLET_SETUP_SQL} in Supabase to turn on the referral wallet.`

export type ReferralWalletEntryKind = 'invite' | 'join' | 'convert' | 'spend' | 'refund'

export function moneyAmount(value: unknown) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) {
    return 0
  }
  return fromMinorUnits(Math.max(0, toMinorUnits(amount)))
}

export const WALLET_BLOCKED_BY_VOUCHER = 'Remove the voucher before using wallet credit.'
export const VOUCHER_BLOCKED_BY_WALLET = 'Remove the wallet credit before using a voucher.'

export function rentalHasVoucherCredit(discountAmount: number) {
  return toMinorUnits(discountAmount) > 0
}

export function rentalHasWalletCredit(walletAmount: number) {
  return toMinorUnits(walletAmount) > 0
}

export function rentalWalletCap(subtotal: number, discountAmount: number) {
  if (rentalHasVoucherCredit(discountAmount)) {
    return 0
  }
  return fromMinorUnits(Math.max(0, toMinorUnits(subtotal)))
}

export function rentalTotalAfterCredits(subtotal: number, discountAmount: number, walletAmount = 0) {
  const remaining = toMinorUnits(subtotal) - toMinorUnits(discountAmount) - toMinorUnits(walletAmount)
  return fromMinorUnits(Math.max(0, remaining))
}

export function quoteWalletApply(input: {
  balance: number
  alreadyApplied: number
  subtotal: number
  discountAmount: number
}) {
  const cap = rentalWalletCap(input.subtotal, input.discountAmount)
  const available = fromMinorUnits(toMinorUnits(input.balance) + toMinorUnits(input.alreadyApplied))
  return fromMinorUnits(Math.min(toMinorUnits(cap), toMinorUnits(available)))
}

export function walletEntryLabel(kind: ReferralWalletEntryKind) {
  if (kind === 'invite') {
    return 'Invite reward'
  }
  if (kind === 'join') {
    return 'Join reward'
  }
  if (kind === 'convert') {
    return 'Converted voucher'
  }
  if (kind === 'spend') {
    return 'Used on a booking'
  }
  return 'Returned from a booking'
}
