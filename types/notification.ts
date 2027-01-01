import type { VerifiedTier } from '~/utils/customer-badges'

export interface PublicNotification {
  uuid: string
  type: string
  title: string
  body: string
  href: string | null
  readAt: string | null
  createdAt: string
}

export interface NotificationListResponse {
  items: PublicNotification[]
  page: number
  pageSize: number
  total: number
}

export interface AdminCustomer {
  uuid: string
  firstName: string
  lastName: string
  email: string | null
  walkIn?: boolean
  phone: string | null
  /** Two or more real bookings. Shown on the avatar. */
  returningClient: boolean
  /** At least one booking the shop approved. Shown after the name. */
  verifiedClient: boolean
  /** Colour of the verified badge, from the customer's booking count. Null when not verified. */
  verifiedTier: VerifiedTier | null
  rentalCount: number
  createdAt: string
  linkedCommissioner?: { uuid: string, firstName: string, lastName: string } | null
}

export interface AdminCustomerListResponse {
  items: AdminCustomer[]
  commissionerLinksAvailable?: boolean
  page: number
  pageSize: number
  total: number
}

/** Promotion QR linked to a commissioner (admin list + commissioner portal). */
export interface CommissionerPromoQrLink {
  uuid: string
  name: string
  code: string
  pageUrl: string
  isActive: boolean
}

export interface AdminDeletedAccount {
  uuid: string
  role: 'admin' | 'customer' | 'commissioner'
  firstName: string
  lastName: string
  email: string | null
  walkIn?: boolean
  phone: string | null
  deletedAt: string | null
}

export interface AdminSystemUser {
  uuid: string
  firstName: string
  lastName: string
  email: string | null
  createdAt: string
  /** Short public booking code for commissioners (`/c/{code}`). */
  referralCode?: string | null
  /** Promotion QRs that credit this commissioner when their voucher is used. */
  promoQrs?: CommissionerPromoQrLink[]
}
