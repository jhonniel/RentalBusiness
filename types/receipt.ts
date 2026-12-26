export interface ReceiptSnapshotItem {
  name: string
  sku: string
  quantity: number
  dailyPrice: number
  lineTotal: number
  billingUnit?: 'day' | 'hour'
  billedHours?: number | null
  hourlyPrice?: number | null
  /** Regular daily price crossed out when this line was charged the daily sale price. */
  originalDailyPrice?: number | null
  /** Regular hourly price crossed out when this line was charged the hourly sale price. */
  originalHourlyPrice?: number | null
}

export interface ReceiptSnapshotAddonItem {
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
}

export type ReceiptPurpose = 'booking' | 'extension' | 'late_fee' | 'balance' | 'deposit'

export interface ReceiptStatementLine {
  receiptNumber: string
  issuedAt: string
  purpose: ReceiptPurpose
  label: string
  amount: number
  current: boolean
}

export interface ReceiptSnapshot {
  receiptNumber: string
  issuedAt: string
  currency: string
  purpose?: ReceiptPurpose
  description?: string
  rental: {
    uuid: string
    code: string
    startsOn: string
    endsOn: string
  }
  customer: {
    name: string
    email: string | null
  }
  business: {
    name: string
    email: string | null
    phone: string | null
    address: string | null
  }
  items: ReceiptSnapshotItem[]
  /** Flat add-on lines listed below kit items. Omitted on older snapshots. */
  addons?: ReceiptSnapshotAddonItem[]
  amounts: {
    subtotal: number
    depositAmount: number
    totalAmount: number
    paidAmount: number
  }
  payment: {
    uuid: string
    provider: string
    paidAt: string | null
  }
  /** Shop staff who signed when the receipt was issued (A4 Received by). */
  receivedBy?: string | null
  /** PNG data-URL of the admin signature at issue time. */
  receivedBySignature?: string | null
}

export interface PublicReceipt {
  uuid: string
  receiptNumber: string
  issuedAt: string
  snapshot: ReceiptSnapshot
  statement?: {
    lines: ReceiptStatementLine[]
    totalPaid: number
  }
  business?: {
    name: string
    email: string | null
    phone: string | null
    address: string | null
  }
  rental?: {
    startsOn: string
    endsOn: string
    pickupAt?: string | null
    returnAt?: string | null
  }
  /** Original booked kit window (before extensions), for day counts on booking receipts. */
  bookingPeriod?: {
    startsOn: string
    endsOn: string
    days: number
  }
  discounts?: {
    wallet?: number
    longStay: number
    voucher: number
    voucherCode: string | null
  }
}
