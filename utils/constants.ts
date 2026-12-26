export const APP_NAME = 'JRY Rentals'
export const APP_TAGLINE = 'Rent / Create / Explore'
export const APP_DESCRIPTION = 'Rent / Create / Explore. Starlink Mini, drones, cameras, speakers, and camping gear in Davao City. Book online with JRY Rentals.'

export const BUSINESS_TIMEZONE = 'Asia/Manila'
export const BUSINESS_CURRENCY = 'PHP'
export const BUSINESS_LOCALE = 'en-PH'
export const BUSINESS_EMAIL = 'jryrentals@gmail.com'
export const BUSINESS_PHONE = '+639695217476'
export const BUSINESS_PHONE_DISPLAY = '+63 969 521 7476'
/** Shop inbox for new booking alerts. */
export const RENTAL_REQUEST_NOTIFY_EMAIL = BUSINESS_EMAIL
export const BUSINESS_CITY = 'Davao City'
export const BUSINESS_REGION = 'Davao del Sur'
export const BUSINESS_COUNTRY = 'PH'
export const BUSINESS_ADDRESS = 'Davao City, Philippines'
export const RECEIPT_RECEIVED_BY = 'Jhonniel Ygay'
/** The shop's main address. Search engines, shared links, and receipts use it instead of deploy hostnames like *.vercel.app. */
export const WEBSITE_URL = 'https://jryrentals.online'
export const FACEBOOK_URL = 'https://www.facebook.com/jryrentals/'
export const FACEBOOK_MESSENGER_URL = 'https://www.facebook.com/jryrentals'
export const INSTAGRAM_URL = 'https://www.instagram.com/jryrentals'

export const CURRENT_COOKIE_POLICY_VERSION = 'JRY-COOKIE-v1.1'
export const CURRENT_COOKIE_POLICY_META = {
  version: CURRENT_COOKIE_POLICY_VERSION,
  title: 'Cookie Policy',
  effectiveDate: '2026-09-18',
  lastUpdated: '2026-12-12',
} as const
export const COOKIE_CONSENT_STORAGE_KEY = 'jry-cookie-consent'

export const CURRENT_PHASE = 29

export const USER_ROLES = ['admin', 'customer', 'commissioner'] as const
export type UserRole = (typeof USER_ROLES)[number]

export const RENTAL_STATUSES = [
  'draft',
  'pending',
  'awaiting_payment',
  'paid',
  'approved',
  'ready_for_pickup',
  'active',
  'returned',
  'completed',
  'cancelled',
  'rejected',
  'overdue',
] as const
export type RentalStatus = (typeof RENTAL_STATUSES)[number]

/** Paid for and waiting for the pickup time. Once that time passes they count as out with the customer. */
export const BOOKED_RENTAL_STATUSES = ['paid', 'approved', 'ready_for_pickup'] as const
export const OUT_RENTAL_STATUSES = ['active', 'overdue'] as const
export const DONE_RENTAL_STATUSES = ['returned', 'completed'] as const
export const CANCELLED_RENTAL_STATUSES = ['cancelled', 'rejected'] as const
/** The shop approved the booking, or it has since moved on to hand-over, return, or done. */
export const SHOP_APPROVED_RENTAL_STATUSES = ['approved', 'ready_for_pickup', ...OUT_RENTAL_STATUSES, ...DONE_RENTAL_STATUSES] as const

export const ADMIN_RENTAL_GROUPS = ['upcoming', 'active', 'done', 'cancelled'] as const
export type AdminRentalGroup = (typeof ADMIN_RENTAL_GROUPS)[number]

export const PAYMENT_STATUSES = [
  'pending',
  'processing',
  'paid',
  'failed',
  'refunded',
  'partially_refunded',
  'cancelled',
] as const
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number]

/** Payments recorded on their own, apart from the booking's first payment. Stored in `metadata.kind`. */
export const SEPARATE_PAYMENT_KINDS = ['extension', 'late_fee', 'balance', 'refund', 'deposit'] as const
export type PaymentKind = 'booking' | (typeof SEPARATE_PAYMENT_KINDS)[number]

export const PRODUCT_STATUSES = ['draft', 'active', 'coming_soon', 'hidden', 'archived'] as const
export type ProductStatus = (typeof PRODUCT_STATUSES)[number]
export const PUBLIC_CATALOG_PRODUCT_STATUSES = ['active', 'coming_soon'] as const
export type PublicCatalogProductStatus = (typeof PUBLIC_CATALOG_PRODUCT_STATUSES)[number]

export function isPublicCatalogProductStatus(status: string): status is PublicCatalogProductStatus {
  return (PUBLIC_CATALOG_PRODUCT_STATUSES as readonly string[]).includes(status)
}

export function isBookableProductStatus(status: string) {
  return status === 'active'
}

export function canBlockProductDates(status: string) {
  return isBookableProductStatus(status)
}

export const PRICE_FIELD_KEYS = [
  'daily',
  'weekly',
  'monthly',
  'deposit',
  'lateFee',
  'replacementValue',
] as const
export type PriceFieldKey = (typeof PRICE_FIELD_KEYS)[number]

export const VOUCHER_STATUSES = ['draft', 'active', 'disabled'] as const
export type VoucherStatus = (typeof VOUCHER_STATUSES)[number]
export const VOUCHER_DISCOUNT_TYPES = ['percent', 'fixed'] as const
export type VoucherDiscountType = (typeof VOUCHER_DISCOUNT_TYPES)[number]

export const EQUIPMENT_STATUSES = [
  'available',
  'reserved',
  'rented',
  'in_use',
  'personal_use',
  'in_merchant',
  'maintenance',
  'damaged',
  'lost',
  'retired',
] as const
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number]

export const EQUIPMENT_STATUS_LABELS: Record<EquipmentStatus, string> = {
  available: 'Available',
  reserved: 'Reserved',
  rented: 'Rented',
  in_use: 'In Use',
  personal_use: 'Personal Use',
  in_merchant: 'In Merchant',
  maintenance: 'Maintenance',
  damaged: 'Damaged',
  lost: 'Lost',
  retired: 'Retired',
}

export function equipmentStatusLabel(status: string) {
  return EQUIPMENT_STATUS_LABELS[status as EquipmentStatus] ?? status.replaceAll('_', ' ')
}

export const INVENTORY_OCCUPYING_RENTAL_STATUSES = [
  'pending',
  'awaiting_payment',
  'paid',
  'approved',
  'ready_for_pickup',
  'active',
  'overdue',
] as const

export const CONFIRMED_RENTAL_STATUSES = [
  'paid',
  'approved',
  'ready_for_pickup',
  'active',
  'overdue',
] as const

export const CALENDAR_RENTAL_STATUSES = [
  'draft',
  ...INVENTORY_OCCUPYING_RENTAL_STATUSES,
  'returned',
  'completed',
] as const
export type CalendarRentalStatus = (typeof CALENDAR_RENTAL_STATUSES)[number]

export const EXPENSE_STATUSES = ['pending', 'paid', 'void'] as const
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number]

export const RECURRING_EXPENSE_STATUSES = ['active', 'paused', 'ended'] as const
export type RecurringExpenseStatus = (typeof RECURRING_EXPENSE_STATUSES)[number]

export const EXPENSE_CATEGORIES = [
  'internet',
  'electricity',
  'maintenance',
  'repairs',
  'software',
  'subscription',
  'marketing',
  'transportation',
  'staff',
  'insurance',
  'equipment',
  'office',
  'commission',
  'other',
] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export const EXPENSE_FREQUENCIES = [
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
  'custom',
] as const
export type ExpenseFrequency = (typeof EXPENSE_FREQUENCIES)[number]

export const PRODUCT_CATEGORIES = [
  'starlink',
  'cameras',
  'drones',
  'lenses',
  'accessories',
  'lighting',
  'audio',
  'other',
] as const
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number]
