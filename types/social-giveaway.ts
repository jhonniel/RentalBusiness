import type { SocialGiveawaySettings } from '~/utils/social-giveaway'

export interface PublicSocialGiveawayState {
  live: boolean
  requiredLinkUuids: string[]
  alreadyAttempted: boolean
  winnersRemainingHint: boolean
}

export interface SocialGiveawayDrawResult {
  outcome: 'miss' | 'win' | 'blocked'
  message: string
  claimToken?: string
  expiresAt?: string
  prizeLabel?: string
}

export interface SocialGiveawayClaimResult {
  code: string
  name: string
  discountType: 'percent' | 'fixed'
  discountValue: number
  label: string
}

export interface AdminSocialGiveawayWinner {
  uuid: string
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
}

export interface AdminSocialGiveawayWinRow {
  uuid: string
  claimToken: string
  status: 'pending' | 'claimed' | 'expired'
  wonOn: string
  expiresAt: string
  claimedAt: string | null
  prizeName: string
  prizeCode: string | null
  winner: AdminSocialGiveawayWinner | null
}

export interface AdminSocialGiveawayResponse {
  ready: boolean
  settings: SocialGiveawaySettings
  today: string
  liveToday: boolean
  winnersToday: number
  attemptsToday: number
  wins: AdminSocialGiveawayWinRow[]
}
