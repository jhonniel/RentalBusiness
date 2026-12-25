import { describe, expect, it } from 'vitest'
import { quoteWalletApply, rentalTotalAfterCredits, rentalWalletCap, VOUCHER_BLOCKED_BY_WALLET, WALLET_BLOCKED_BY_VOUCHER, walletEntryLabel } from '../../utils/wallet'
import { deriveReferralAmount } from '../../utils/referral'

describe('referral wallet', () => {
  it('uses wallet credit only when no voucher is on the booking', () => {
    expect(rentalWalletCap(1000, 0)).toBe(1000)
    expect(rentalWalletCap(1000, 200)).toBe(0)
    expect(rentalTotalAfterCredits(1000, 200, 0)).toBe(800)
    expect(rentalTotalAfterCredits(1000, 0, 150)).toBe(850)
    expect(quoteWalletApply({
      balance: 40,
      alreadyApplied: 10,
      subtotal: 1000,
      discountAmount: 0,
    })).toBe(50)
    expect(quoteWalletApply({
      balance: 500,
      alreadyApplied: 0,
      subtotal: 100,
      discountAmount: 80,
    })).toBe(0)
    expect(WALLET_BLOCKED_BY_VOUCHER).toContain('voucher')
    expect(VOUCHER_BLOCKED_BY_WALLET).toContain('wallet')
  })

  it('derives a peso amount from a saved value or a fixed voucher template', () => {
    expect(deriveReferralAmount(25, { discount_type: 'fixed', discount_value: 20 })).toBe(25)
    expect(deriveReferralAmount(null, { discount_type: 'fixed', discount_value: 20 })).toBe(20)
    expect(deriveReferralAmount(null, { discount_type: 'percent', discount_value: 10 })).toBeNull()
  })

  it('labels wallet ledger rows', () => {
    expect(walletEntryLabel('invite')).toBe('Invite reward')
    expect(walletEntryLabel('spend')).toBe('Used on a booking')
  })
})
