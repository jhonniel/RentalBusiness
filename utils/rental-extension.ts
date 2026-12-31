import { commissionDeductedFromSale } from './commission'
import { paymentKind } from './payment'

export type ExtensionPaymentStatus = 'included' | 'unpaid' | 'paid'

export function extensionPaymentStatus(input: {
  extensionCreatedAt: string
  extensionUuid: string
  mainPaidAt: string | null
  paidExtensionUuids: Iterable<string>
}): ExtensionPaymentStatus {
  const paid = input.paidExtensionUuids instanceof Set
    ? input.paidExtensionUuids
    : new Set(input.paidExtensionUuids)
  if (paid.has(input.extensionUuid)) {
    return 'paid'
  }

  if (!input.mainPaidAt) {
    return 'included'
  }

  return Date.parse(input.extensionCreatedAt) > Date.parse(input.mainPaidAt) ? 'unpaid' : 'included'
}

function paymentMeta(metadata: unknown) {
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? (metadata as { kind?: unknown, extensionUuid?: unknown })
    : {}
}

export function rentalActualSale(input: {
  totalAmount: number
  commissionAmount: number
  payments: Array<{ status: string, paid_at?: string | null, paidAt?: string | null, created_at?: string, createdAt?: string, metadata?: unknown }>
  extensions: Array<{ uuid: string, added_amount: number | string, created_at: string, cancelled_at?: string | null }>
  /** Rent still unpaid after the booking changed. It is not a sale until it is marked paid. */
  pendingBalance?: number
  /** Commission comes off the sale once the booking is fully paid and confirmed, even if the rental is not done. */
  status?: string | null
  fullyPaid?: boolean
  /** Commissioner-price shop sale. When set, commission is not taken off again. */
  shopSale?: number | null
}) {
  const paid = input.payments.filter(payment => payment.status === 'paid')
  const main = paid
    .filter(payment => paymentKind(payment.metadata) === 'booking')
    .sort((a, b) => Date.parse(a.created_at ?? a.createdAt ?? '') - Date.parse(b.created_at ?? b.createdAt ?? ''))[0]
  const paidExtensionUuids = new Set(paid.flatMap((payment) => {
    const meta = paymentMeta(payment.metadata)
    return meta.kind === 'extension' && typeof meta.extensionUuid === 'string' ? [meta.extensionUuid] : []
  }))
  const pending = input.extensions
    .filter(extension => !extension.cancelled_at && extensionPaymentStatus({
      extensionCreatedAt: extension.created_at,
      extensionUuid: extension.uuid,
      mainPaidAt: main?.paid_at ?? main?.paidAt ?? null,
      paidExtensionUuids,
    }) === 'unpaid')
    .reduce((sum, extension) => sum + Math.round(Number(extension.added_amount) * 100), 0)
    + Math.round(Math.max(0, input.pendingBalance ?? 0) * 100)
  const rent = Math.round(Math.max(0, input.totalAmount) * 100)
  const unpaid = Math.min(rent, pending)
  const fullyPaid = input.fullyPaid ?? unpaid === 0
  const confirmed = Math.max(0, rent - unpaid)
  if (input.shopSale != null) {
    return Math.min(confirmed, Math.round(Math.max(0, input.shopSale) * 100)) / 100
  }
  const commission = commissionDeductedFromSale(input.status, fullyPaid) ? Math.round(Math.max(0, input.commissionAmount) * 100) : 0
  return Math.max(0, confirmed - commission) / 100
}

export function separatelyBilledExtensionTotal(extensions: {
  uuid: string
  createdAt: string
  addedAmount: number
  cancelled: boolean
}[], mainPaidAt: string | null) {
  if (!mainPaidAt) {
    return 0
  }

  const total = extensions
    .filter(extension => !extension.cancelled && Date.parse(extension.createdAt) > Date.parse(mainPaidAt))
    .reduce((sum, extension) => sum + Math.round(extension.addedAmount * 100), 0)
  return total / 100
}
