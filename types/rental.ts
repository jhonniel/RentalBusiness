import type { PublicRentalAddonItem, RentalAddonQuoteLine } from '~/types/addon'
import type { RentalFeedbackSummary } from '~/types/feedback'
import type { PublicPayment } from '~/types/payment'
import type { PublicReceipt } from '~/types/receipt'
import type { PublicRentalVoucher } from '~/types/voucher'
import type { PublicWaiverAcceptance } from '~/types/waiver'
import type { AdminRentalGroup, RentalStatus } from '~/utils/constants'
import type { LateFeeStatus, LateFeeType } from '~/utils/late-fee'

export interface PublicRentalIdentity {
  submittedAt: string
  governmentIdUrl?: string | null
  selfieUrl?: string | null
}

/** Admin-only reading of a government ID. Never send this on customer or guest APIs. */
export interface AdminRentalIdentityDetails {
  name: string | null
  age: number | null
  birthday: string | null
  address: string | null
  idNumber: string | null
}

export interface PublicRentalItem {
  uuid: string
  quantity: number
  dailyPrice: number
  lineTotal: number
  billingUnit?: 'day' | 'hour'
  billedHours?: number | null
  hourlyPrice?: number | null
  /** True when this line was charged a sale price at booking time. */
  bookedOnSale?: boolean
  product: {
    uuid: string
    slug: string
    name: string
    sku: string
    depositAmount: number
    lateFee: number
    hourlyLateFee?: number | null
    hourlyEnabled?: boolean
    hourlyPrice?: number | null
    replacementValue: number | null
    /** Admin/commissioner: shop commissioner price used for actual sales. Never sent on customer APIs. */
    commissionerDailyPrice?: number | null
  }
}

export interface PublicRental {
  uuid: string
  code: string
  status: RentalStatus
  startsOn: string
  endsOn: string
  pickupTime: string
  pickupAt: string
  returnAt: string
  billingUnit?: 'day' | 'hour'
  billedHours?: number | null
  subtotal: number
  depositAmount: number
  discountAmount: number
  walletAmount?: number
  taxAmount: number
  totalAmount: number
  notes: string | null
  voucher: PublicRentalVoucher | null
  items: PublicRentalItem[]
  addons: PublicRentalAddonItem[]
  waiver: PublicWaiverAcceptance | null
  identity: PublicRentalIdentity | null
  payments: PublicPayment[]
  receipts: PublicReceipt[]
  customer: {
    uuid: string
    firstName: string
    lastName: string
    email?: string | null
    phone: string | null
  } | null
  commissioner?: {
    uuid: string
    firstName: string
    lastName: string
  } | null
  commissionAmount?: number
  commissionPerDay?: number
  /** Admin: this booking was made on a commissioner storefront. */
  hostedListing?: boolean
  hostedFloorDaily?: number | null
  hostedListedDaily?: number | null
  commissionStatus?: 'not_recorded' | 'unclaimed' | 'collected'
  pendingExtensionAmount?: number
  extensionLines?: RentalExtensionLine[]
  lateFee?: RentalLateFee | null
  actualSale?: number
  /** Admin only: rent still to collect or to give back on a paid booking. Null when the booking is not paid. */
  paymentBalance?: RentalPaymentChange | null
  /** Admin list only: upcoming, active, done, or cancelled right now. */
  group?: AdminRentalGroup | null
  feedback?: RentalFeedbackSummary | null
  /** Admin: count of active registered-device assignments on this booking. */
  assignedDeviceCount?: number
  /** Admin: set when a stale draft or pending booking was archived as cancelled. */
  archivedAt?: string | null
  createdAt: string
}

export interface RentalLateFee {
  uuid: string | null
  type: LateFeeType
  status: LateFeeStatus
  amount: number
  hoursLate: number
  daysLate: number
  asOf: string
  returnAt: string
  dailyRent: number
  customAmount: number | null
  paidAt: string | null
  voidedAt: string | null
  voidReason: string | null
  available: boolean
}

export interface RentalExtensionLine {
  uuid: string
  previousEndsOn: string
  endsOn: string
  previousReturnAt: string | null
  returnAt: string
  days: number
  addedAmount: number
  paymentStatus: 'included' | 'unpaid' | 'paid'
}

export interface RentalReschedulePreview {
  startsOn: string
  endsOn: string
  pickupTime: string
  pickupAt: string
  returnAt: string
  days: number
  rentAmount: number
  lessAmount: number
  discountAmount: number
  walletAmount?: number
  totalAmount: number
  depositAmount: number
  amountDue: number
  available: number
  canFulfill: boolean
}

export interface RentalExtensionPreview {
  previousEndsOn: string
  endsOn: string
  previousReturnAt: string
  returnAt: string
  days: number
  extensionDays: number
  billingUnit: 'day' | 'hour'
  extensionHours: number | null
  hourlyPrice: number | null
  extensionRentAmount: number
  extensionLessAmount: number
  previousTotalAmount: number
  totalAmount: number
  addedAmount: number
  canFulfill: boolean
}

export interface PublicRentalHistoryEntry {
  uuid: string
  fromStatus: string | null
  toStatus: string
  note: string | null
  changedBy: string | null
  createdAt: string
}

export interface PublicRentalExtension {
  uuid: string
  previousEndsOn: string
  endsOn: string
  previousReturnAt: string | null
  returnAt: string
  previousTotalAmount: number
  totalAmount: number
  addedAmount: number
  billingUnit: 'day' | 'hour'
  billedHours: number | null
  note: string | null
  extendedBy: string | null
  createdAt: string
  cancelledAt: string | null
  cancelReason: string | null
  editedAt: string | null
  paymentStatus: 'included' | 'unpaid' | 'paid'
  paidAt: string | null
  canMarkPaid: boolean
  canCancel: boolean
  canEdit: boolean
  canEditDates: boolean
}

export interface RentalListResponse {
  items: PublicRental[]
  page: number
  pageSize: number
  total: number
}

/** Where a paid booking stands after its dates or quantity changed. */
export type RentalPaymentChange = {
  /** Collected so far, the held deposit included: the booking payment plus balances paid, minus refunds given. */
  paidAmount: number
  /** What the booking costs now, the held deposit included. */
  newAmount: number
  /** Rent still to collect from the customer. Zero when nothing more is owed. */
  balanceDue: number
  /** Deposit still to collect as part of Total (rent + deposit). Not a sale. */
  depositDue: number
  /** Rent to give back to the customer. Zero when nothing is owed back. */
  refundDue: number
}

export interface RentalQuote {
  product: {
    uuid: string
    slug: string
    name: string
    sku: string
  }
  startsOn: string
  endsOn: string
  pickupTime: string
  pickupAt: string
  returnAt: string
  days: number
  quantity: number
  dailyPrice: number
  billingUnit?: 'day' | 'hour'
  hours?: number | null
  hourlyPrice?: number | null
  /** True when the quote is using an active sale daily or hourly price. */
  bookedOnSale?: boolean
  rentAmount: number
  lessAmount: number
  lineTotal: number
  depositAmount: number
  subtotal: number
  totalAmount: number
  available: number
  canFulfill: boolean
  addons?: RentalAddonQuoteLine[]
  addonTotal?: number
}
