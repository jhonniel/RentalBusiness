export interface ReferralRewardView {
  amount: number
  label: string
}

export interface ReferralProgramPublic {
  enabled: boolean
  ready: boolean
  referrerReward: ReferralRewardView | null
  refereeReward: ReferralRewardView | null
}

export interface OwnReferralResponse extends ReferralProgramPublic {
  setupReady: boolean
  inviteCode: string | null
  invitePath: string | null
  needsPrompt: boolean
  referredCount: number
  claimed: boolean
}

export interface AdminReferralSettingsResponse extends ReferralProgramPublic {
  referrerAmount: number | null
  refereeAmount: number | null
  referrerVoucherUuid: string | null
  refereeVoucherUuid: string | null
  walletReady: boolean
  unavailableReason: string | null
}

export interface AdminReferralItem {
  uuid: string
  inviteCode: string
  createdAt: string
  referrerName: string
  refereeName: string
  referrerRewardCode: string | null
  refereeRewardCode: string | null
  referrerAmount: number | null
  refereeAmount: number | null
}

export interface AdminReferralInviter {
  uuid: string
  name: string
  inviteCode: string
  invitedCount: number
}

export interface AdminReferralListResponse {
  items: AdminReferralItem[]
  inviters: AdminReferralInviter[]
  total: number
  inviterTotal: number
  codeCount: number
  page: number
  pageSize: number
  inviterPage: number
  inviterPageSize: number
  ready: boolean
}
