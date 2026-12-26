import type { PaymentKind, PaymentStatus } from '~/utils/constants'

export interface PublicPaymentMethod {
  uuid: string
  code: string
  name: string
  accountName: string | null
  accountNumber: string | null
  instructions: string | null
  qrUrl: string | null
  logoUrl: string | null
  sortOrder: number
  isActive: boolean
}

export interface PublicPayment {
  uuid: string
  /** booking, extension, late_fee, balance (extra paid after a change), deposit (hold, not a sale), or refund (given back). */
  kind: PaymentKind
  amount: number
  currency: string
  provider: string
  status: PaymentStatus
  paymentMethod: string | null
  paidAt: string | null
  checkoutUrl: string | null
  createdAt: string
}

export interface PaymentCheckout {
  payment: PublicPayment
  checkoutUrl: string
  rental: {
    uuid: string
    code: string
    status: string
  }
}
