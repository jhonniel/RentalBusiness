export type CommissionStatus = 'unclaimed' | 'collected'

export interface AdminCommission {
  uuid: string
  amount: number
  status: CommissionStatus
  earnedOn: string
  collectedAt: string | null
  rental: {
    uuid: string
    code: string
    pickupAt: string | null
    returnAt: string | null
    equipment: string
  }
  commissioner: {
    uuid: string
    firstName: string
    lastName: string
  }
}

export interface AdminCommissionerSummary {
  uuid: string
  firstName: string
  lastName: string
  unclaimedAmount: number
  collectedAmount: number
  unclaimedCount: number
  /** Promotion QRs that credit this commissioner when their voucher is used. */
  promoQrs: Array<{
    uuid: string
    name: string
    code: string
    pageUrl: string
    isActive: boolean
  }>
}

/** Ranking row for commissioner leaderboards (commission amount and linked customers). */
export interface AdminCommissionerRank {
  uuid: string
  firstName: string
  lastName: string
  commissionAmount: number
  bookings: number
  linkedCustomers: number
}

export interface AdminCommissionsResponse {
  summary: AdminCommissionerSummary[]
  unclaimed: AdminCommission[]
  collected: AdminCommission[]
  rankings: AdminCommissionerRank[]
}

export type CommissionPayout = 'not_recorded' | 'unclaimed' | 'collected'

export interface CommissionerCommission {
  uuid: string
  amount: number
  status: Exclude<CommissionPayout, 'not_recorded'>
  earnedOn: string
  collectedAt: string | null
  rental: {
    uuid: string
    code: string
    status: string
    pickupAt: string | null
    returnAt: string | null
    equipment: string
  }
}

export interface CommissionerWaitingCommission {
  rentalUuid: string
  rentalCode: string
  status: string
  amount: number
  pickupAt: string | null
  returnAt: string | null
  equipment: string
}

export interface CommissionerCommissionsResponse {
  unclaimedAmount: number
  collectedAmount: number
  waitingAmount: number
  unclaimedCount: number
  collectedCount: number
  waitingCount: number
  unclaimed: CommissionerCommission[]
  collected: CommissionerCommission[]
  waiting: CommissionerWaitingCommission[]
}
