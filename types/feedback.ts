import type { VerifiedTier } from '~/utils/customer-badges'
import type { FeedbackQuestion } from '~/utils/feedback'
import type { FeedbackRewardOffer, FeedbackRewardVoucher } from '~/utils/feedback-reward'

export type RentalFeedbackStatus = 'not_sent' | 'sent' | 'expired' | 'submitted'

export interface RentalFeedbackAnswer extends FeedbackQuestion {
  rating: number
}

export interface AdminRentalFeedback {
  status: RentalFeedbackStatus
  canSend: boolean
  ready: boolean
  uuid: string | null
  email: string | null
  sentAt: string | null
  expiresAt: string | null
  submittedAt: string | null
  averageRating: number | null
  answers: RentalFeedbackAnswer[]
  comment: string | null
  questions: FeedbackQuestion[]
  reward: FeedbackRewardVoucher | null
  rewardEligible: boolean
  /** Present when an open link was created after the admin-token migration and can be copied again. */
  feedbackUrl: string | null
}

export interface RentalFeedbackSummary {
  status: RentalFeedbackStatus
  averageRating: number | null
}

export interface AdminFeedbackListItem {
  uuid: string
  rentalUuid: string
  rentalCode: string
  customerName: string
  products: string[]
  status: RentalFeedbackStatus
  sentAt: string
  submittedAt: string | null
  averageRating: number | null
  comment: string | null
  answers: RentalFeedbackAnswer[]
  rewardCode: string | null
  /** When true, hidden from the public landing showcase. Default false. */
  hideFromLanding: boolean
}

export interface PublicLandingFeedback {
  uuid: string
  /** Public uuid of the customer's account, so the avatar matches the one on their account. */
  customerUuid: string | null
  displayName: string
  /** Two or more real bookings. Shown on the avatar. */
  returningClient: boolean
  /** At least one booking the shop approved. Shown after the name. */
  verifiedClient: boolean
  /** Colour of the verified badge, from the customer's booking count. Null when not verified. */
  verifiedTier: VerifiedTier | null
  averageRating: number | null
  comment: string | null
  products: string[]
  submittedAt: string
}

export interface PublicLandingFeedbackList {
  items: PublicLandingFeedback[]
}

export interface AdminFeedbackDeviceSummary {
  name: string
  responses: number
  averageRating: number
}

export interface AdminFeedbackList {
  ready: boolean
  summary: {
    responses: number
    averageRating: number | null
    waiting: number
    expired: number
    responseRate: number | null
    stars: Record<1 | 2 | 3 | 4 | 5, number>
    devices: AdminFeedbackDeviceSummary[]
  }
  devices: string[]
  items: AdminFeedbackListItem[]
  page: number
  pageSize: number
  total: number
}

export interface SentFeedbackLink {
  uuid: string
  expiresAt: string
  sent: boolean
  feedbackUrl: string
  earnsReward: boolean
}

export interface PublicFeedbackForm {
  rentalCode: string
  customerFirstName: string
  products: string[]
  startsOn: string
  endsOn: string
  questions: FeedbackQuestion[]
  submitted: boolean
  expired: boolean
  rewardOffer: FeedbackRewardOffer | null
  reward: FeedbackRewardVoucher | null
}

export interface FeedbackRewardSettingsResponse {
  enabled: boolean
  voucherUuid: string | null
  ready: boolean
  voucher: {
    uuid: string
    code: string
    name: string
    label: string
    status: 'draft' | 'active' | 'disabled'
    endsOn: string | null
    maxRedemptions: number | null
    redeemedCount: number
  } | null
  given: number
  left: number | null
  open: boolean
  unavailableReason: string | null
}
