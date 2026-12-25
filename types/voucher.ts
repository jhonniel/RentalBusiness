import type { VoucherDiscountType, VoucherStatus } from '~/utils/constants'
import type { OwnedVoucher } from '~/utils/voucher'

export interface PublicVoucher {
  uuid: string
  code: string
  name: string
  discountType: VoucherDiscountType
  discountValue: number
  maxRedemptions: number | null
  redeemedCount: number
  minSubtotal: number
  startsOn: string | null
  endsOn: string | null
  status: VoucherStatus
  displayStatus: string
  /** When true, only customers with no prior booking history may use this code. */
  firstTimeOnly: boolean
  createdAt: string
}

export type { OwnedVoucher }

/** `GET /api/auth/vouchers`: the signed-in customer's own personal codes. */
export interface OwnedVoucherListResponse {
  items: OwnedVoucher[]
}

export interface PublicRentalVoucher {
  uuid: string
  code: string
  name: string
  discountAmount: number
}

export interface VoucherListSummary {
  /** Vouchers with status `active` (all pages). */
  active: number
  /** Personal thank-you codes minted from feedback (`Feedback · …`). */
  feedbackGiven: number
  /** Personal giveaway prize codes (`Giveaway · …`). */
  giveawayGiven: number
  /** Feedback + giveaway codes given out. */
  given: number
  /** Rows in `voucher_redemptions` (times a code was applied to a booking). */
  timesUsed: number
  unused: number
  usedCodes: number
  discountGiven: number
  mostUsed: Array<{
    uuid: string
    code: string
    name: string
    timesUsed: number
    kind: 'feedback' | 'giveaway' | 'referral' | 'other'
    discountType: 'percent' | 'fixed'
  }>
  byKind: Array<{ key: string, label: string, value: number }>
  byDiscountType: Array<{ key: string, label: string, value: number }>
  byMonth: Array<{ key: string, label: string, value: number }>
}

export interface VoucherListResponse {
  items: PublicVoucher[]
  page: number
  pageSize: number
  total: number
  summary?: VoucherListSummary
}
