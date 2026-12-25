import type { ReferralWalletEntryKind } from '~/utils/wallet'

export interface OwnWalletEntry {
  uuid: string
  amount: number
  kind: ReferralWalletEntryKind
  label: string
  createdAt: string
}

export interface OwnWalletResponse {
  setupReady: boolean
  balance: number
  entries: OwnWalletEntry[]
}
