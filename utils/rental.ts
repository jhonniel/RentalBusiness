import type { PublicRental, PublicRentalHistoryEntry, PublicRentalItem, RentalPaymentChange } from '~/types/rental'
import type { RentalStatus } from './constants'
import { toPublicRentalAddonItem, type RentalAddonItemRow } from './addon'
import { toPublicRentalIdentity, type IdentityVerificationRow } from './identity'
import { firstPayments, isRefundPayment, paymentKind, type PaymentRow } from './payment'
import { firstReceipts, type ReceiptRow } from './receipt'
import { toPublicRentalVoucher, type VoucherRedemptionRow } from './voucher'
import { firstWaiverAcceptance, type WaiverAcceptanceRow } from './waiver'
import { fromMinorUnits, toMinorUnits } from './currency'
import { commissionerSaleBookingFromRental, commissionerShopSale } from './commissioner-sales'
import { commissionDeductedFromSale } from './commission'
import { rentalBalanceUnpaid } from './rental-balance'
import { calendarDateInZone } from './datetime'
import { DEFAULT_PICKUP_TIME, pickupTimeFromInstant, rentalPeriodDays, resolveRentalWindow } from './rental-window'

interface ProductRef {
  uuid: string
  slug: string
  name: string
  sku: string
  deposit_amount?: number | null
  late_fee?: number | null
  hourly_late_fee?: number | null
  hourly_enabled?: boolean | null
  hourly_price?: number | null
  replacement_value?: number | null
}

interface ItemRow {
  uuid: string
  quantity: number
  daily_price: number
  line_total: number
  billing_unit?: string | null
  billed_hours?: number | null
  hourly_price?: number | null
  booked_on_sale?: boolean | null
  products: ProductRef | ProductRef[] | null
}

interface RentalRow {
  uuid: string
  code: string
  status: RentalStatus
  starts_on: string
  ends_on: string
  pickup_at?: string | null
  return_at?: string | null
  billing_unit?: string | null
  billed_hours?: number | null
  subtotal: number
  deposit_amount: number
  discount_amount: number
  wallet_amount?: number | null
  tax_amount: number
  total_amount: number
  notes: string | null
  archived_at?: string | null
  created_at: string
  rental_items: ItemRow[] | null
  rental_addon_items?: RentalAddonItemRow[] | null
  rental_identity_verifications?: IdentityVerificationRow | IdentityVerificationRow[] | null
  waiver_acceptances?: WaiverAcceptanceRow | WaiverAcceptanceRow[] | null
  payment_transactions?: PaymentRow | PaymentRow[] | null
  receipts?: ReceiptRow | ReceiptRow[] | null
  voucher_redemptions?: VoucherRedemptionRow | VoucherRedemptionRow[] | null
  profiles?: {
    uuid: string
    first_name: string
    last_name: string
    phone: string | null
  } | {
    uuid: string
    first_name: string
    last_name: string
    phone: string | null
  }[] | null
}

function toPublicCustomer(value: RentalRow['profiles']) {
  const row = Array.isArray(value) ? value[0] : value
  if (!row) {
    return null
  }

  return {
    uuid: row.uuid,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
  }
}

function asProduct(value: ItemRow['products']): ProductRef {
  const row = Array.isArray(value) ? value[0] : value
  if (!row) {
    throw new Error('Rental item is missing a product.')
  }
  return row
}

export function toPublicRentalItem(row: ItemRow): PublicRentalItem {
  const product = asProduct(row.products)
  return {
    uuid: row.uuid,
    quantity: row.quantity,
    dailyPrice: Number(row.daily_price),
    lineTotal: Number(row.line_total),
    billingUnit: row.billing_unit === 'hour' ? 'hour' : 'day',
    billedHours: row.billing_unit === 'hour' && row.billed_hours ? Number(row.billed_hours) : null,
    hourlyPrice: row.hourly_price === null || row.hourly_price === undefined ? null : Number(row.hourly_price),
    bookedOnSale: row.booked_on_sale === true,
    product: {
      uuid: product.uuid,
      slug: product.slug,
      name: product.name,
      sku: product.sku,
      depositAmount: Number(product.deposit_amount ?? 0),
      lateFee: Number(product.late_fee ?? 0),
      hourlyLateFee: Number(product.hourly_late_fee ?? 0),
      hourlyEnabled: Boolean(product.hourly_enabled),
      hourlyPrice: product.hourly_price === null || product.hourly_price === undefined
        ? null
        : Number(product.hourly_price),
      replacementValue: product.replacement_value === null || product.replacement_value === undefined
        ? null
        : Number(product.replacement_value),
    },
  }
}

export function toPublicRental(row: RentalRow): PublicRental {
  return {
    uuid: row.uuid,
    code: row.code,
    status: row.status,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    ...((row.pickup_at && row.return_at)
      ? {
          pickupTime: pickupTimeFromInstant(row.pickup_at),
          pickupAt: row.pickup_at,
          returnAt: row.return_at,
        }
      : (() => {
          const window = resolveRentalWindow({
            startsOn: row.starts_on,
            endsOn: row.ends_on,
            pickupTime: DEFAULT_PICKUP_TIME,
          })
          return {
            pickupTime: window.pickupTime,
            pickupAt: window.pickupAt,
            returnAt: window.returnAt,
          }
        })()),
    billingUnit: row.billing_unit === 'hour' ? 'hour' : 'day',
    billedHours: row.billing_unit === 'hour' && row.billed_hours ? Number(row.billed_hours) : null,
    subtotal: Number(row.subtotal),
    depositAmount: Number(row.deposit_amount),
    discountAmount: Number(row.discount_amount),
    walletAmount: Number(row.wallet_amount ?? 0),
    taxAmount: Number(row.tax_amount),
    totalAmount: Number(row.total_amount),
    notes: row.notes,
    voucher: toPublicRentalVoucher(row.voucher_redemptions),
    items: (row.rental_items ?? []).map(toPublicRentalItem),
    addons: (row.rental_addon_items ?? []).map(item => toPublicRentalAddonItem(
      item,
      process.env.NUXT_PUBLIC_SUPABASE_URL || '',
    )),
    waiver: firstWaiverAcceptance(row.waiver_acceptances),
    identity: toPublicRentalIdentity(row.rental_identity_verifications),
    payments: firstPayments(row.payment_transactions),
    receipts: firstReceipts(row.receipts),
    customer: toPublicCustomer(row.profiles),
    createdAt: row.created_at,
  }
}

export function toShopRental(row: RentalRow & {
  commission_amount?: number | null
  commission_per_day?: number | null
  commissioner?: {
    uuid: string
    first_name: string
    last_name: string
  } | {
    uuid: string
    first_name: string
    last_name: string
  }[] | null
}): PublicRental {
  const rental = toPublicRental(row)
  const person = Array.isArray(row.commissioner) ? row.commissioner[0] : row.commissioner
  return {
    ...rental,
    commissioner: person
      ? {
          uuid: person.uuid,
          firstName: person.first_name,
          lastName: person.last_name,
        }
      : null,
    commissionAmount: Number(row.commission_amount ?? 0),
    commissionPerDay: Number(row.commission_per_day ?? 0),
    archivedAt: row.archived_at ?? null,
  }
}

type AdminRentalBadgeSource = {
  status: RentalStatus
  archivedAt?: string | null
  startsOn: string
  endsOn: string
  pickupAt?: string | null
  returnAt?: string | null
}

const RETURN_DUE_RENTAL_STATUSES: readonly RentalStatus[] = ['paid', 'approved', 'ready_for_pickup', 'active']

/** Out with the customer and due back today or earlier. Same-day bookings wait for the return time. */
export function isAdminRentalReturnDue(rental: AdminRentalBadgeSource, now = new Date()) {
  if (!RETURN_DUE_RENTAL_STATUSES.includes(rental.status)) {
    return false
  }

  const instant = now.getTime()
  const returnAt = rental.returnAt ? Date.parse(rental.returnAt) : Number.NaN
  if (Number.isFinite(returnAt) && returnAt <= instant) {
    return true
  }

  const today = calendarDateInZone(now)
  const returnDay = Number.isFinite(returnAt) ? calendarDateInZone(new Date(returnAt)) : rental.endsOn
  if (returnDay > today) {
    return false
  }
  if (returnDay < today) {
    return true
  }

  const pickupAt = rental.pickupAt ? Date.parse(rental.pickupAt) : Number.NaN
  const pickupDay = Number.isFinite(pickupAt) ? calendarDateInZone(new Date(pickupAt)) : rental.startsOn
  return pickupDay < today
}

export function adminRentalBadgeStatus(rental: AdminRentalBadgeSource, now = new Date()) {
  if (rental.archivedAt) {
    return 'archived'
  }
  return isAdminRentalReturnDue(rental, now) ? 'return' : rental.status
}

export interface RentalHistoryRow {
  uuid: string
  from_status: string | null
  to_status: string
  note: string | null
  created_at: string
  changed_by_profile?: { first_name: string, last_name: string } | { first_name: string, last_name: string }[] | null
}

export function toPublicRentalHistoryEntry(row: RentalHistoryRow): PublicRentalHistoryEntry {
  const person = Array.isArray(row.changed_by_profile) ? row.changed_by_profile[0] : row.changed_by_profile
  const name = person ? `${person.first_name} ${person.last_name}`.trim() : ''
  return {
    uuid: row.uuid,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    note: row.note?.trim() || null,
    changedBy: name || null,
    createdAt: row.created_at,
  }
}

export function isRentalCode(value: string): boolean {
  return /^(JRY|LUM)-\d{8}-\d+$/.test(value)
}

/** Fixed brand prefix on public booking-code fields — not editable by the customer. */
export const RENTAL_BOOKING_CODE_PREFIX = 'JRY-'
/** Public codes are `JRY-YYYYMMDD-#####` (8 date digits + 5 random digits). */
export const RENTAL_BOOKING_CODE_DATE_DIGITS = 8
export const RENTAL_BOOKING_CODE_SEQUENCE_DIGITS = 5
export const RENTAL_BOOKING_CODE_BODY_DIGITS
  = RENTAL_BOOKING_CODE_DATE_DIGITS + RENTAL_BOOKING_CODE_SEQUENCE_DIGITS
/** Formatted body max length including the auto dash: `YYYYMMDD-#####`. */
export const RENTAL_BOOKING_CODE_BODY_MAX_LENGTH
  = RENTAL_BOOKING_CODE_DATE_DIGITS + 1 + RENTAL_BOOKING_CODE_SEQUENCE_DIGITS

/** Asia/Manila calendar day as YYYYMMDD for booking codes. */
export function rentalBookingCodeDateStamp(now: Date = new Date()) {
  return calendarDateInZone(now).replaceAll('-', '')
}

/** Locked public field seed: `JRY-YYYYMMDD-` for today’s Manila date. */
export function rentalBookingCodeTodaySeed(now: Date = new Date()) {
  return `${RENTAL_BOOKING_CODE_PREFIX}${rentalBookingCodeDateStamp(now)}-`
}

/**
 * Prefills JRY and inserts dashes while typing: JRY-YYYYMMDD-#####.
 * Accepts pasted full codes and LUM aliases. Caps at 8 + 5 digits.
 */
export function formatRentalBookingCodeInput(value: string) {
  const cleaned = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  let prefix: 'JRY' | 'LUM' = 'JRY'
  let body = cleaned

  if (cleaned.startsWith('LUM')) {
    prefix = 'LUM'
    body = cleaned.slice(3)
  }
  else if (cleaned.startsWith('JRY')) {
    body = cleaned.slice(3)
  }
  else if (/^[A-Z]/.test(cleaned)) {
    // Partial brand prefix while typing — keep digits only after letters fall away.
    body = cleaned.replace(/^[A-Z]+/, '')
  }

  const digits = body.replace(/\D/g, '').slice(0, RENTAL_BOOKING_CODE_BODY_DIGITS)
  const date = digits.slice(0, RENTAL_BOOKING_CODE_DATE_DIGITS)
  const sequence = digits.slice(RENTAL_BOOKING_CODE_DATE_DIGITS)

  if (!date) {
    return `${prefix}-`
  }
  if (date.length < RENTAL_BOOKING_CODE_DATE_DIGITS) {
    return `${prefix}-${date}`
  }
  if (!sequence) {
    return `${prefix}-${date}-`
  }
  return `${prefix}-${date}-${sequence}`
}

/** Digits/dashes after the locked `JRY-` / `LUM-` prefix for split prefix inputs. */
export function rentalBookingCodeBody(value: string) {
  const full = formatRentalBookingCodeInput(value)
  if (full.startsWith('JRY-') || full.startsWith('LUM-')) {
    return full.slice(4)
  }
  return full
}

/**
 * Same as formatRentalBookingCodeInput, but always keeps the locked `JRY-` prefix
 * (LUM pastes are rewritten to JRY; server still matches both via rentalCodeCandidates).
 */
export function formatLockedJryBookingCodeInput(value: string) {
  const formatted = formatRentalBookingCodeInput(value)
  if (formatted.startsWith('LUM-')) {
    return `JRY-${formatted.slice(4)}`
  }
  if (formatted.startsWith('JRY-')) {
    return formatted
  }
  return formatRentalBookingCodeInput(`${RENTAL_BOOKING_CODE_PREFIX}${value}`)
}

/** Allow digits and editing keys only on locked booking-code body fields. */
export function isRentalBookingCodeBodyKeyAllowed(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey) {
    return true
  }
  if (event.key.length !== 1) {
    return true
  }
  return /^\d$/.test(event.key)
}

/**
 * Digits-only body after locked `JRY-`. Auto-inserts `-` after 8 date digits.
 * Backspacing the auto dash removes the 8th digit so the dash hides with it.
 */
export function formatLockedJryBookingCodeBodyInput(rawBody: string, previousBody = '') {
  const previous = String(previousBody || '')
  const raw = String(rawBody || '')
  const prevDigits = previous.replace(/\D/g, '')
  let nextDigits = raw.replace(/\D/g, '').slice(0, RENTAL_BOOKING_CODE_BODY_DIGITS)

  // Input deleted the trailing auto-dash while still showing 8 digits → drop last digit.
  if (
    previous.endsWith('-')
    && !raw.endsWith('-')
    && nextDigits.length === prevDigits.length
    && nextDigits.length >= RENTAL_BOOKING_CODE_DATE_DIGITS
  ) {
    nextDigits = nextDigits.slice(0, -1)
  }

  return formatLockedJryBookingCodeInput(`${RENTAL_BOOKING_CODE_PREFIX}${nextDigits}`)
}

export function rentalCodeCandidates(value: string) {
  const codes = [value]
  if (value.startsWith('LUM-')) {
    codes.push(`JRY-${value.slice(4)}`)
  }
  if (value.startsWith('JRY-')) {
    codes.push(`LUM-${value.slice(4)}`)
  }
  return [...new Set(codes)]
}

export const SHOP_PAYMENT_METHODS = ['cash', 'gcash', 'maya', 'bank'] as const
export type ShopPaymentMethod = typeof SHOP_PAYMENT_METHODS[number]

export function isShopPaymentMethod(value: string): value is ShopPaymentMethod {
  return SHOP_PAYMENT_METHODS.includes(value as ShopPaymentMethod)
}

export function canSubmitRentalRequest(rental: Pick<PublicRental, 'status' | 'waiver' | 'identity'>) {
  return rental.status === 'draft' && Boolean(rental.waiver) && Boolean(rental.identity)
}

export function amountDue(rental: { totalAmount: number, depositAmount?: number }) {
  return fromMinorUnits(toMinorUnits(Math.max(0, rental.totalAmount) + Math.max(0, rental.depositAmount ?? 0)))
}

/**
 * Rent still unpaid on a booking. Dashboard unpaid rent uses this.
 * Payment Receive collects `amountDue` (rent + deposit) as one total.
 */
export function amountToPay(rental: { totalAmount: number }) {
  return fromMinorUnits(toMinorUnits(Math.max(0, rental.totalAmount)))
}

/**
 * Splits a payment against the booking total. Rent is covered first; any amount
 * above the rent is the deposit portion of that same payment.
 */
export function splitTotalPayment(paidNow: number, rent: number, deposit: number) {
  const paid = toMinorUnits(Math.max(0, paidNow))
  const rentDue = toMinorUnits(Math.max(0, rent))
  const depositDue = toMinorUnits(Math.max(0, deposit))
  const rentAmount = Math.min(paid, rentDue)
  const depositAmount = Math.min(depositDue, Math.max(0, paid - rentAmount))
  return {
    rentAmount: fromMinorUnits(rentAmount),
    depositAmount: fromMinorUnits(depositAmount),
    includesDeposit: depositAmount > 0,
  }
}

/**
 * Payment metadata for a shop collection against Total (rent + deposit).
 * The deposit portion stays on this payment and is not a sale.
 */
export function shopCollectionFields(paidNow: number, rent: number, deposit: number) {
  const split = splitTotalPayment(paidNow, rent, deposit)
  return {
    includesDeposit: split.includesDeposit,
    depositAmount: split.depositAmount,
    rentAmount: split.rentAmount,
  }
}

/**
 * Where a paid booking stands against its rent: rent paid so far, rent due now,
 * and the rent still to collect or to give back.
 * Rent billed on its own (extensions added after the booking was paid) stays out of this.
 * The rent figures stay rent-only so Sales ignore the deposit. An unpaid deposit
 * is the rest of Total (rent + deposit) and is added as depositDue.
 */
export function paidPaymentChange(input: {
  /** Everything collected so far, the held deposit included. */
  paidAmount: number
  includesDeposit: boolean
  totalAmount: number
  depositAmount?: number
  billedSeparately?: number
  /** The deposit inside paidAmount. Defaults to depositAmount, meaning the deposit did not change. */
  heldDeposit?: number
}): Omit<RentalPaymentChange, 'depositDue'> {
  const paid = toMinorUnits(Math.max(0, input.paidAmount))
  const held = input.includesDeposit ? toMinorUnits(Math.max(0, input.heldDeposit ?? input.depositAmount ?? 0)) : 0
  const rent = Math.max(0, toMinorUnits(input.totalAmount) - toMinorUnits(Math.max(0, input.billedSeparately ?? 0)))
  // Strip the deposit portion so Sales and unpaid rent stay rent-only.
  const rentPaid = Math.max(0, paid - held)
  return {
    paidAmount: fromMinorUnits(rentPaid),
    newAmount: fromMinorUnits(rent),
    balanceDue: fromMinorUnits(Math.max(0, rent - rentPaid)),
    refundDue: fromMinorUnits(Math.max(0, rentPaid - rent)),
  }
}

/** History note for a balance or refund left open on a paid booking. */
export function paymentChangeNote(change: RentalPaymentChange, currency: string) {
  if (!change.balanceDue && !change.refundDue) {
    return 'No balance or refund is open on this booking now.'
  }
  const stands = `The booking now costs ${change.newAmount.toFixed(2)} ${currency} and ${change.paidAmount.toFixed(2)} ${currency} is paid.`
  return change.balanceDue
    ? `${stands} Balance of ${change.balanceDue.toFixed(2)} ${currency} stays unpaid until it is marked paid.`
    : `${stands} ${change.refundDue.toFixed(2)} ${currency} stays to refund until it is marked refunded.`
}

/** True when the open balance or refund is not the same before and after a change. */
export function paymentBalanceMoved(before: RentalPaymentChange | null, after: RentalPaymentChange | null) {
  return toMinorUnits(before?.balanceDue ?? 0) !== toMinorUnits(after?.balanceDue ?? 0)
    || toMinorUnits(before?.refundDue ?? 0) !== toMinorUnits(after?.refundDue ?? 0)
    || toMinorUnits(before?.depositDue ?? 0) !== toMinorUnits(after?.depositDue ?? 0)
}

export function rentalSalesBreakdown(rental: Pick<PublicRental, 'items' | 'startsOn' | 'endsOn' | 'discountAmount' | 'walletAmount' | 'totalAmount' | 'commissionAmount' | 'commissionPerDay' | 'commissioner' | 'pendingExtensionAmount' | 'extensionLines' | 'paymentBalance' | 'status'> & Partial<Pick<PublicRental, 'addons' | 'billingUnit' | 'hostedListing' | 'hostedFloorDaily'>>) {
  const extensions = rental.extensionLines ?? []
  const baseEndsOn = extensions[0]?.previousEndsOn ?? rental.endsOn
  const days = rentalPeriodDays(rental.startsOn, rental.endsOn)
  const baseDays = rentalPeriodDays(rental.startsOn, baseEndsOn)
  const extensionTotal = extensions.reduce((sum, extension) => sum + toMinorUnits(extension.addedAmount), 0)
  const lineTotal = rental.items.reduce((sum, item) => sum + toMinorUnits(item.lineTotal), 0)
  const baseRent = Math.max(0, lineTotal - extensionTotal)
  const baseListRent = rental.items.reduce((sum, item) => {
    if (item.billingUnit === 'hour' && item.hourlyPrice && item.billedHours) {
      return sum + toMinorUnits(item.hourlyPrice * item.billedHours * item.quantity)
    }
    return sum + toMinorUnits(item.dailyPrice * baseDays * item.quantity)
  }, 0)
  const rent = toMinorUnits(Math.max(0, rental.totalAmount))
  const pendingExtension = Math.min(rent, toMinorUnits(Math.max(0, rental.pendingExtensionAmount ?? 0)))
  const pendingBalance = Math.min(rent - pendingExtension, toMinorUnits(Math.max(0, rental.paymentBalance?.balanceDue ?? 0)))
  const confirmedRent = rent - pendingExtension - pendingBalance
  const commission = rental.commissioner ? toMinorUnits(Math.max(0, rental.commissionAmount ?? 0)) : 0
  const fullyPaid = rental.paymentBalance
    ? rentalBalanceUnpaid(rental.paymentBalance) === 0 && (rental.pendingExtensionAmount ?? 0) <= 0
    : ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue', 'returned', 'completed'].includes(rental.status) && (rental.pendingExtensionAmount ?? 0) <= 0
  const shopSale = commissionerShopSale(commissionerSaleBookingFromRental(rental))
  const usesCommissionerPrice = shopSale != null
  const commissionOnSale = usesCommissionerPrice
    ? 0
    : commissionDeductedFromSale(rental.status, fullyPaid) ? commission : 0
  const units = rental.items.reduce((sum, item) => sum + Math.max(0, item.quantity), 0)
  const perDay = rental.commissioner ? Math.max(0, rental.commissionPerDay ?? 0) : 0
  const commissionFor = (dayCount: number) => fromMinorUnits(toMinorUnits(perDay * dayCount * units))

  return {
    days,
    baseEndsOn,
    baseDays,
    baseListRent: fromMinorUnits(baseListRent),
    baseRateDiscount: fromMinorUnits(Math.max(0, baseListRent - baseRent)),
    baseRent: fromMinorUnits(baseRent),
    commissionPerDay: perDay,
    commissionUnits: units,
    baseCommission: commissionFor(baseDays),
    extensions: extensions.map(extension => ({
      ...extension,
      commission: commissionFor(extension.days),
    })),
    voucherDiscount: fromMinorUnits(toMinorUnits(Math.max(0, rental.discountAmount))),
    walletDiscount: fromMinorUnits(toMinorUnits(Math.max(0, rental.walletAmount ?? 0))),
    rent: fromMinorUnits(rent),
    pendingExtension: fromMinorUnits(pendingExtension),
    pendingBalance: fromMinorUnits(pendingBalance),
    pendingRefund: fromMinorUnits(toMinorUnits(Math.max(0, rental.paymentBalance?.refundDue ?? 0))),
    confirmedRent: fromMinorUnits(confirmedRent),
    commission: fromMinorUnits(commission),
    commissionOnSale: fromMinorUnits(commissionOnSale),
    discounts: fromMinorUnits(Math.max(0, baseListRent - baseRent) + toMinorUnits(Math.max(0, rental.discountAmount)) + toMinorUnits(Math.max(0, rental.walletAmount ?? 0))),
    grossRent: fromMinorUnits(rent + Math.max(0, baseListRent - baseRent) + toMinorUnits(Math.max(0, rental.discountAmount)) + toMinorUnits(Math.max(0, rental.walletAmount ?? 0))),
    usesCommissionerPrice,
    shopKeeps: usesCommissionerPrice
      ? fromMinorUnits(Math.min(confirmedRent, toMinorUnits(shopSale ?? 0)))
      : fromMinorUnits(confirmedRent - commissionOnSale),
  }
}

export type CustomerPaymentTone = 'neutral' | 'info' | 'warning' | 'success' | 'muted'

const PAID_RENTAL_STATUSES: readonly RentalStatus[] = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue', 'returned', 'completed']

export function customerPaymentStatus(rental: {
  status: RentalStatus
  totalAmount: number
  depositAmount?: number
  payments?: Array<{ status: string }>
}): { label: string, tone: CustomerPaymentTone } {
  if (rental.status === 'cancelled' || rental.status === 'rejected') {
    return { label: 'No payment needed', tone: 'muted' }
  }
  if (PAID_RENTAL_STATUSES.includes(rental.status) || rental.payments?.some(payment => payment.status === 'paid')) {
    return { label: 'Paid', tone: 'success' }
  }
  if (Math.max(0, rental.totalAmount) + Math.max(0, rental.depositAmount ?? 0) === 0) {
    return { label: 'Nothing to pay', tone: 'success' }
  }
  if (rental.payments?.some(payment => payment.status === 'processing')) {
    return { label: 'Payment being confirmed', tone: 'info' }
  }
  if (rental.status === 'awaiting_payment') {
    return { label: 'Ready to pay', tone: 'warning' }
  }
  if (rental.status === 'pending') {
    return { label: 'Waiting for shop confirmation', tone: 'info' }
  }
  return { label: 'Not paid yet', tone: 'neutral' }
}

export function collectedPaymentFields(rental: { totalAmount: number, depositAmount?: number }) {
  return {
    includesDeposit: true,
    depositAmount: Math.max(0, rental.depositAmount ?? 0),
    rentAmount: Math.max(0, rental.totalAmount),
  }
}

export function paymentDepositHeld(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return 0
  }

  const record = metadata as { includesDeposit?: unknown, depositReturnedAt?: unknown, nonRefundable?: unknown, depositAmount?: unknown }
  if (record.includesDeposit !== true || record.depositReturnedAt || record.nonRefundable === true) {
    return 0
  }
  return Math.max(0, Number(record.depositAmount ?? 0) || 0)
}

export function paymentSaleAmount(payment: { amount: number | string, metadata?: unknown }) {
  if (paymentKind(payment.metadata) === 'deposit') {
    return 0
  }
  return Math.max(0, Math.round((Number(payment.amount) - paymentDepositHeld(payment.metadata)) * 100) / 100)
}

/**
 * What a payment adds to sales: a paid payment without its held deposit,
 * or a minus for money given back to the customer. Zero for anything else.
 */
export function paymentSaleEffect(payment: { amount: number | string, status: string, metadata?: unknown }) {
  if (isRefundPayment(payment)) {
    return -fromMinorUnits(toMinorUnits(Math.max(0, Number(payment.amount))))
  }
  return payment.status === 'paid' ? paymentSaleAmount(payment) : 0
}

export function paymentCollectedDeposit(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return false
  }

  const record = metadata as { includesDeposit?: unknown, depositReturnedAt?: unknown }
  return record.includesDeposit === true && !record.depositReturnedAt
}

export function paymentAmountAfterDepositReturn(amount: number, depositAmount: number) {
  return fromMinorUnits(toMinorUnits(Math.max(0, amount - Math.max(0, depositAmount))))
}

export const ADMIN_CANCELLABLE_RENTAL_STATUSES = ['draft', 'pending', 'awaiting_payment', 'paid', 'approved', 'ready_for_pickup'] as const

export function canCancelAdminRental(rental: { status: RentalStatus }) {
  return (ADMIN_CANCELLABLE_RENTAL_STATUSES as readonly string[]).includes(rental.status)
}

const COMPLETABLE_RENTAL_STATUSES = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue', 'returned'] as const

export function isAdminRentalCompletableStatus(rental: { status: RentalStatus }) {
  return (COMPLETABLE_RENTAL_STATUSES as readonly string[]).includes(rental.status)
}

/** True when status allows finish but the agreed return time is still ahead. */
export function canForceCompleteAdminRental(
  rental: { status: RentalStatus, returnAt?: string | null, endsOn: string },
  now = new Date(),
) {
  return isAdminRentalCompletableStatus(rental) && !canCompleteAdminRental(rental, now)
}

export function canCompleteAdminRental(
  rental: { status: RentalStatus, returnAt?: string | null, endsOn: string },
  now = new Date(),
  options?: { force?: boolean },
) {
  if (!isAdminRentalCompletableStatus(rental)) {
    return false
  }

  if (options?.force) {
    return true
  }

  const returnAt = rental.returnAt
    ? Date.parse(rental.returnAt)
    : Date.parse(`${rental.endsOn}T00:00:00+08:00`)
  return Number.isFinite(returnAt) && returnAt <= now.getTime()
}

/** Agreed return instant: `returnAt` when set, otherwise end of the Manila `endsOn` day. */
export function rentalReturnInstant(rental: { returnAt?: string | null, endsOn: string }) {
  if (rental.returnAt) {
    const instant = Date.parse(rental.returnAt)
    return Number.isFinite(instant) ? instant : null
  }
  const startOfEndsOn = Date.parse(`${rental.endsOn}T00:00:00+08:00`)
  return Number.isFinite(startOfEndsOn) ? startOfEndsOn + 86_400_000 : null
}

const LATE_OPEN_RENTAL_STATUSES = ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue'] as const

/** Still out and past the agreed return time (or already marked overdue). */
export function isAdminRentalLate(
  rental: { status: RentalStatus, returnAt?: string | null, endsOn: string },
  now = new Date(),
) {
  if (!(LATE_OPEN_RENTAL_STATUSES as readonly string[]).includes(rental.status)) {
    return false
  }
  if (rental.status === 'overdue') {
    return true
  }
  const returnAt = rentalReturnInstant(rental)
  return returnAt != null && returnAt <= now.getTime()
}

export function canMarkAdminRentalPaid(rental: Pick<PublicRental, 'status' | 'waiver' | 'identity' | 'totalAmount' | 'depositAmount'>) {
  return ['draft', 'pending', 'awaiting_payment'].includes(rental.status)
    && Boolean(rental.waiver)
    && Boolean(rental.identity)
    && amountDue(rental) > 0
}

export const CUSTOMER_PAYABLE_RENTAL_STATUSES = ['pending', 'awaiting_payment'] as const

export function canCustomerPayRental(rental: Pick<PublicRental, 'status' | 'waiver' | 'identity'>) {
  return Boolean(rental.waiver)
    && Boolean(rental.identity)
    && (CUSTOMER_PAYABLE_RENTAL_STATUSES as readonly string[]).includes(rental.status)
}

export function customerRentalNextLabel(rental: Pick<PublicRental, 'status' | 'waiver' | 'identity'>) {
  if (rental.status === 'draft' && !rental.waiver) {
    return 'Sign the waiver'
  }
  if (rental.status === 'draft' && !rental.identity) {
    return 'Take ID photos'
  }
  if (canSubmitRentalRequest(rental)) {
    return 'Submit request'
  }
  if (canCustomerPayRental(rental)) {
    return 'Pay now'
  }
  if (rental.status === 'pending') {
    return 'Waiting for confirmation'
  }
  return null
}

export type CustomerRentalGroup = 'action' | 'upcoming' | 'past'

const PAST_RENTAL_STATUSES: readonly RentalStatus[] = ['returned', 'completed', 'cancelled', 'rejected']

export function customerRentalGroup(rental: Pick<PublicRental, 'status' | 'waiver' | 'identity'>): CustomerRentalGroup {
  if (PAST_RENTAL_STATUSES.includes(rental.status)) {
    return 'past'
  }
  const next = customerRentalNextLabel(rental)
  return next && next !== 'Waiting for confirmation' ? 'action' : 'upcoming'
}

export function customerRentalNextPath(rental: Pick<PublicRental, 'code' | 'status' | 'waiver' | 'identity'>) {
  if (rental.status === 'draft' && !rental.waiver) {
    return `/rentals/${rental.code}/waiver`
  }
  if (rental.status === 'draft' && !rental.identity) {
    return `/rentals/${rental.code}/verify`
  }
  if (canCustomerPayRental(rental)) {
    return `/rentals/${rental.code}/pay`
  }
  return `/rentals/${rental.code}`
}
