import type { WifiNetwork } from '~/utils/wifi'
import type { PublicSocialAdVoucher, PublicSocialLink } from './social-link'

export type PromoQrTheme = 'clean' | 'bold' | 'night' | 'poster' | 'aesthetic' | 'modern' | 'pixel' | 'coffee' | 'y2k' | 'art' | 'christmas' | 'indie' | 'valentine' | 'easter' | 'halloween' | 'summer'
export type PromoQrTextAlign = 'center' | 'left'
export type PromoQrButtonShape = 'pill' | 'rounded' | 'square'

/** One voucher in a random giveaway and its chance of being picked, in percent. */
export interface PromoQrGiveawayEntry {
  voucherUuid: string
  chancePercent: number
}

/**
 * Random voucher giveaway on the public page. It never names the vouchers:
 * the visitor's voucher only comes from `/api/promo/[code]/giveaway`.
 */
export interface PublicPromoQrGiveaway {
  /** Social Media buttons the visitor must open before a voucher is drawn. Empty: no rule. */
  requiredLinks: PublicSocialLink[]
}

/** `GET` and `POST /api/promo/[code]/giveaway`. */
export interface PromoQrGiveawayResult {
  /** none: not drawn yet. drawn: `voucher` is this visitor's voucher. unavailable: nothing to give right now. */
  status: 'none' | 'drawn' | 'unavailable'
  voucher: PublicSocialAdVoucher | null
  message?: string
}

/** What the public promotion page needs to draw itself. */
export interface PublicPromoQr {
  code: string
  badge: string | null
  headline: string
  message: string | null
  highlights: string[]
  imageUrl: string | null
  /** Optional logo under the fixed “shop voucher” stub line. Separate from the page image. When set, it replaces `voucherLabel`. */
  voucherLogoUrl: string | null
  /** Optional text under the fixed stub line when there is no logo. */
  voucherLabel: string | null
  buttonLabel: string | null
  buttonUrl: string | null
  voucher: PublicSocialAdVoucher | null
  /** Giveaway mode: the voucher code stays hidden until the visitor scratches the popup card. */
  scratchVoucher: boolean
  /** Random voucher giveaway. When set, `voucher` is null and the page asks the server for one. */
  giveaway: PublicPromoQrGiveaway | null
  /**
   * The shop's guest Wi-Fi, for the Join Wi-Fi button. Null: no button.
   * The password is meant to be seen by everyone who opens the page.
   */
  wifi: WifiNetwork | null
  theme: PromoQrTheme
  accentColor: string
  textAlign: PromoQrTextAlign
  buttonShape: PromoQrButtonShape
  /**
   * Commissioner credited when a booking uses a voucher from this promotion.
   * Public pages only get the uuid so the browser can remember the referral.
   */
  commissionerUuid: string | null
  /** Active Social Media buttons, only when the admin chose to show them. */
  socialLinks: PublicSocialLink[]
  socialButtonColor: string
}

/** Admin display for the commissioner linked to a promotion QR. */
export interface AdminPromoQrCommissioner {
  uuid: string
  firstName: string
  lastName: string
  referralCode: string | null
}

export interface AdminPromoQrGiveawayVoucher extends PromoQrGiveawayEntry {
  /** Null when the voucher no longer exists. */
  code: string | null
  name: string | null
  /** For example "10% OFF". */
  label: string | null
  /** False when the voucher is disabled, expired, or used up: it is skipped in the draw. */
  available: boolean
  /** How many people got this voucher from this promotion. Null until the tracking SQL is applied. */
  given: number | null
}

/** What the shop can track for one promotion QR. */
export interface AdminPromoQrStats {
  /** Times the page was opened, counting each person once per day. */
  visits: number
  /** Different people (browsers) who opened the page. */
  visitors: number
  /** Vouchers the random giveaway handed out, including vouchers no longer in it. */
  vouchersGiven: number
}

export interface AdminPromoQrGiveaway {
  vouchers: AdminPromoQrGiveawayVoucher[]
  requiredLinkUuids: string[]
}

export interface AdminPromoQr extends Omit<PublicPromoQr, 'socialLinks' | 'socialButtonColor' | 'giveaway' | 'commissionerUuid'> {
  uuid: string
  giveaway: AdminPromoQrGiveaway | null
  /** Visits and vouchers given. Null until the tracking SQL is applied, and right after a save. */
  stats: AdminPromoQrStats | null
  /** Optional commissioner credited on bookings that use this promotion’s voucher. */
  commissioner: AdminPromoQrCommissioner | null
  /** Admin-only label, never sent to the public page. */
  name: string
  pageUrl: string
  showSocialLinks: boolean
  isActive: boolean
  disabledAt: string | null
  createdAt: string | null
  updatedAt: string | null
}

export interface AdminPromoQrListResponse {
  items: AdminPromoQr[]
  /** Active vouchers a promotion may use. Feedback vouchers and personal codes are left out. */
  vouchers: PublicSocialAdVoucher[]
  ready: boolean
  /** False until the scratch-to-reveal SQL is applied; the giveaway switch stays off until then. */
  scratchReady: boolean
  /** False until the random giveaway SQL is applied. */
  giveawayReady: boolean
  /** False until the tracking SQL (visits and vouchers given) is applied. */
  statsReady: boolean
  /** False until the Join Wi-Fi SQL is applied; the Wi-Fi fields stay off until then. */
  wifiReady: boolean
  /** False until the voucher logo SQL is applied; the voucher logo upload stays off until then. */
  voucherLogoReady: boolean
  /** False until the commissioner SQL is applied; the commissioner field stays off until then. */
  commissionerReady: boolean
  /** Most promotion QR codes the shop can keep. */
  limit: number
}
