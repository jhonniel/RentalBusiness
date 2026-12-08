import type {
  AdminPromoQr,
  AdminPromoQrGiveawayVoucher,
  AdminPromoQrStats,
  PromoQrButtonShape,
  PromoQrGiveawayEntry,
  PromoQrTextAlign,
  PromoQrTheme,
  PublicPromoQr,
} from '~/types/promo-qr'
import type { PublicSocialLink } from '~/types/social-link'
import { calendarDateInZone } from './datetime'
import {
  DEFAULT_SOCIAL_BUTTON_COLOR,
  createSocialPageCode,
  isSocialPageCode,
  normalizeSocialButtonColor,
  normalizeSocialPageCode,
  publicSocialAdImageUrl,
  socialButtonTextColor,
  toPublicSocialAdVoucher,
} from './social-link'
import { ownedVoucherSource } from './voucher'

/** Most promotion QR codes the shop can keep. Codes are never deleted, only switched off. */
export const PROMO_QR_LIMIT = 100
export const PROMO_QR_MAX_HIGHLIGHTS = 6
export const PROMO_QR_HIGHLIGHT_MAX_LENGTH = 80
export const DEFAULT_PROMO_QR_ACCENT = '#12201a'
export const PROMO_QR_ENDED_MESSAGE = 'This promotion has ended.'
/** Session flag: the promotion voucher this tab already scratched, as `code:voucherUuid`. */
export const PROMO_QR_SCRATCHED_STORAGE_KEY = 'jry-promo-scratched'

export function promoQrScratchedToken(code: string, voucherUuid: string) {
  return `${normalizePromoQrCode(code)}:${voucherUuid}`
}

/** Most vouchers one random giveaway can hold. */
export const PROMO_QR_GIVEAWAY_MAX_VOUCHERS = 20
export const PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS = 20
/** Session list of the "follow us" buttons this tab already opened, as `{ [promoCode]: linkUuid[] }`. */
export const PROMO_QR_OPENED_LINKS_STORAGE_KEY = 'jry-promo-opened'
export const PROMO_QR_GIVEAWAY_EMPTY_MESSAGE = 'No vouchers are available right now. Please check back later.'
export const PROMO_QR_GIVEAWAY_ENDED_MESSAGE = 'Your voucher is no longer available.'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Chances are kept to two decimals, e.g. 33.33. */
export function roundPromoQrChance(value: number) {
  return Math.round(value * 100) / 100
}

/**
 * Reads the stored giveaway list. Anything malformed is dropped, a voucher listed twice counts once.
 * An empty result means the promotion has no random giveaway.
 */
export function readPromoQrGiveawayPool(value: unknown): PromoQrGiveawayEntry[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const entries: PromoQrGiveawayEntry[] = []
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const { voucherUuid, chancePercent } = item as { voucherUuid?: unknown, chancePercent?: unknown }
    const chance = roundPromoQrChance(Number(chancePercent))
    if (typeof voucherUuid !== 'string' || !UUID_RE.test(voucherUuid) || !(chance > 0) || chance > 100) {
      continue
    }
    const uuid = voucherUuid.toLowerCase()
    if (seen.has(uuid)) {
      continue
    }
    seen.add(uuid)
    entries.push({ voucherUuid: uuid, chancePercent: chance })
    if (entries.length >= PROMO_QR_GIVEAWAY_MAX_VOUCHERS) {
      break
    }
  }
  return entries
}

export function readPromoQrRequiredLinkUuids(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const uuids = value
    .filter((item): item is string => typeof item === 'string' && UUID_RE.test(item))
    .map(item => item.toLowerCase())
  return [...new Set(uuids)].slice(0, PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS)
}

export function promoQrChanceTotal(entries: Array<{ chancePercent: number }>) {
  return roundPromoQrChance(entries.reduce((sum, entry) => sum + (Number(entry.chancePercent) || 0), 0))
}

/** Equal chances that add up to exactly 100, e.g. three vouchers get 33.34, 33.33, 33.33. */
export function splitPromoQrChancesEvenly(count: number) {
  const size = Math.max(0, Math.floor(count))
  if (!size) {
    return []
  }
  const totalHundredths = 10000
  const base = Math.floor(totalHundredths / size)
  const extra = totalHundredths - base * size
  return Array.from({ length: size }, (_, index) => (base + (index < extra ? 1 : 0)) / 100)
}

/**
 * Picks one entry by its chance. `roll` is a random number from 0 (inclusive) to 1 (exclusive).
 * The chances are weighed against their own total, so when a voucher is left out
 * (disabled or used up) the others keep their share between them.
 */
export function pickPromoQrGiveawayEntry<T extends { chancePercent: number }>(entries: T[], roll: number): T | null {
  const usable = entries.filter(entry => entry.chancePercent > 0)
  const total = usable.reduce((sum, entry) => sum + entry.chancePercent, 0)
  if (!usable.length || total <= 0) {
    return null
  }
  const target = Math.min(Math.max(roll, 0), 0.999999999) * total
  let passed = 0
  for (const entry of usable) {
    passed += entry.chancePercent
    if (target < passed) {
      return entry
    }
  }
  return usable[usable.length - 1] ?? null
}

/** True when every required "follow us" button was opened. No required buttons: always true. */
export function promoQrRequiredLinksOpened(required: string[], opened: string[]) {
  const set = new Set(opened.map(uuid => uuid.toLowerCase()))
  return required.every(uuid => set.has(uuid.toLowerCase()))
}

/** A voucher can be handed out while it is active, not expired, and not used up. */
export function isPromoQrVoucherAvailable(
  voucher: { status?: string | null, ends_on?: string | null, max_redemptions?: number | null, redeemed_count?: number | null },
  today: string,
) {
  if (voucher.status !== 'active') {
    return false
  }
  if (voucher.ends_on && voucher.ends_on < today) {
    return false
  }
  return voucher.max_redemptions == null || Number(voucher.redeemed_count ?? 0) < voucher.max_redemptions
}

export const PROMO_QR_FEEDBACK_VOUCHER_MESSAGE = 'Feedback vouchers are for feedback only. Choose another voucher.'
export const PROMO_QR_PERSONAL_VOUCHER_MESSAGE = 'That code belongs to one customer and cannot be shared. Choose another voucher.'

/**
 * Why a voucher cannot be put on a promotion, or null when it can.
 * Feedback vouchers are for feedback only: the voucher chosen as the feedback thank-you,
 * and every personal code made from it. Giveaway prize codes belong to one account, so they are out too.
 */
export function promoQrVoucherBlockReason(
  voucher: { uuid: string, name: string, owner_profile_id?: number | null },
  feedbackRewardVoucherUuid?: string | null,
) {
  const source = ownedVoucherSource(voucher.name)
  const isFeedbackReward = Boolean(feedbackRewardVoucherUuid)
    && voucher.uuid.toLowerCase() === String(feedbackRewardVoucherUuid).toLowerCase()
  if (isFeedbackReward || source === 'feedback') {
    return PROMO_QR_FEEDBACK_VOUCHER_MESSAGE
  }
  return source === 'giveaway' || voucher.owner_profile_id != null ? PROMO_QR_PERSONAL_VOUCHER_MESSAGE : null
}

export const PROMO_QR_THEMES: Array<{ key: PromoQrTheme, label: string, hint: string }> = [
  { key: 'clean', label: 'Clean', hint: 'White card on a soft background' },
  { key: 'bold', label: 'Bold', hint: 'Your color fills the whole page' },
  { key: 'night', label: 'Night', hint: 'Dark page with light text' },
  { key: 'poster', label: 'Poster', hint: 'Your photo fills the page' },
]

export const PROMO_QR_TEXT_ALIGNS: Array<{ key: PromoQrTextAlign, label: string }> = [
  { key: 'center', label: 'Centered' },
  { key: 'left', label: 'Left' },
]

export const PROMO_QR_BUTTON_SHAPES: Array<{ key: PromoQrButtonShape, label: string }> = [
  { key: 'pill', label: 'Pill' },
  { key: 'rounded', label: 'Rounded' },
  { key: 'square', label: 'Square' },
]

const THEME_KEYS = new Set<string>(PROMO_QR_THEMES.map(item => item.key))
const ALIGN_KEYS = new Set<string>(PROMO_QR_TEXT_ALIGNS.map(item => item.key))
const SHAPE_KEYS = new Set<string>(PROMO_QR_BUTTON_SHAPES.map(item => item.key))

const BRAND_DARK = '#12201a'
const PAGE_SOFT = '#f3f1ec'

export function normalizePromoQrTheme(value: unknown): PromoQrTheme {
  return typeof value === 'string' && THEME_KEYS.has(value) ? value as PromoQrTheme : 'clean'
}

export function normalizePromoQrTextAlign(value: unknown): PromoQrTextAlign {
  return typeof value === 'string' && ALIGN_KEYS.has(value) ? value as PromoQrTextAlign : 'center'
}

export function normalizePromoQrButtonShape(value: unknown): PromoQrButtonShape {
  return typeof value === 'string' && SHAPE_KEYS.has(value) ? value as PromoQrButtonShape : 'pill'
}

/** Promotion codes share the look of the links page code, e.g. jry-k7m2p9xq4n. */
export function isPromoQrCode(value: string) {
  return isSocialPageCode(value)
}

export function normalizePromoQrCode(value: string) {
  return normalizeSocialPageCode(value)
}

export function createPromoQrCode() {
  return createSocialPageCode()
}

export function promoQrPath(code: string) {
  return `/promo/${normalizePromoQrCode(code)}`
}

/** A button may open another site (https://…) or a page on this site (/products). */
export function isPromoQrInternalUrl(url: string | null | undefined) {
  return typeof url === 'string' && /^\/[^/\\]/.test(url.trim())
}

export function isPromoQrButtonUrl(url: string) {
  const value = url.trim()
  if (isPromoQrInternalUrl(value)) {
    return !/\s/.test(value)
  }
  if (!/^https?:\/\//i.test(value)) {
    return false
  }
  try {
    return Boolean(new URL(value).hostname)
  }
  catch {
    return false
  }
}

/** One highlight per line in the admin form. Blank lines and extra spaces are dropped. */
export function parsePromoQrHighlights(text: string) {
  return text
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*[-•*]\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
}

function hexLuminance(color: string) {
  const hex = normalizeSocialButtonColor(color, DEFAULT_PROMO_QR_ACCENT).slice(1)
  const r = Number.parseInt(hex.slice(0, 2), 16)
  const g = Number.parseInt(hex.slice(2, 4), 16)
  const b = Number.parseInt(hex.slice(4, 6), 16)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

export interface PromoQrPalette {
  /** CSS `background` for the whole page. */
  pageBackground: string
  /** Card behind the text; `transparent` when the text sits on the page itself. */
  cardBackground: string
  cardBorder: string
  text: string
  muted: string
  /** Bullet ticks and small accents; always readable on the page. */
  accent: string
  badgeBackground: string
  badgeText: string
  buttonBackground: string
  buttonText: string
  /** Voucher box and other inset surfaces. */
  surface: string
  surfaceBorder: string
  /** True when the page is dark, so the logo needs a light pad behind it. */
  dark: boolean
}

function lightPalette(accent: string): PromoQrPalette {
  // A very light accent would vanish on white, so small accents fall back to the brand dark.
  const readable = hexLuminance(accent) > 0.7 ? BRAND_DARK : accent
  return {
    pageBackground: PAGE_SOFT,
    cardBackground: '#ffffff',
    cardBorder: '#e7e5e4',
    text: BRAND_DARK,
    muted: '#57534e',
    accent: readable,
    badgeBackground: `${readable}1a`,
    badgeText: readable,
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#faf9f7',
    surfaceBorder: '#d6d3d1',
    dark: false,
  }
}

function darkPalette(accent: string, pageBackground: string): PromoQrPalette {
  // A very dark accent would vanish on a dark page, so the button turns white instead.
  const visible = hexLuminance(accent) >= 0.3
  return {
    pageBackground,
    cardBackground: 'transparent',
    cardBorder: 'transparent',
    text: '#ffffff',
    muted: 'rgba(255, 255, 255, 0.76)',
    accent: visible ? accent : '#ffffff',
    badgeBackground: 'rgba(255, 255, 255, 0.14)',
    badgeText: '#ffffff',
    buttonBackground: visible ? accent : '#ffffff',
    buttonText: visible ? socialButtonTextColor(accent) : BRAND_DARK,
    surface: 'rgba(255, 255, 255, 0.1)',
    surfaceBorder: 'rgba(255, 255, 255, 0.34)',
    dark: true,
  }
}

function boldPalette(accent: string): PromoQrPalette {
  const text = socialButtonTextColor(accent)
  const onDark = text === '#ffffff'
  return {
    pageBackground: accent,
    cardBackground: 'transparent',
    cardBorder: 'transparent',
    text,
    muted: onDark ? 'rgba(255, 255, 255, 0.8)' : 'rgba(28, 25, 23, 0.74)',
    accent: text,
    badgeBackground: onDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(28, 25, 23, 0.1)',
    badgeText: text,
    buttonBackground: text,
    buttonText: accent,
    surface: onDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.55)',
    surfaceBorder: onDark ? 'rgba(255, 255, 255, 0.4)' : 'rgba(28, 25, 23, 0.28)',
    dark: onDark,
  }
}

/** Storage image URLs come from our own bucket, but never let one break out of `url("…")`. */
function cssUrl(url: string) {
  const escaped = url.replace(/["\\\n\r()]/g, char => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
  return `url("${escaped}")`
}

/** Colors for one promotion page, from the admin's theme and accent color. */
export function promoQrPalette(theme: PromoQrTheme, accentColor: string, imageUrl?: string | null): PromoQrPalette {
  const accent = normalizeSocialButtonColor(accentColor, DEFAULT_PROMO_QR_ACCENT)
  switch (normalizePromoQrTheme(theme)) {
    case 'bold':
      return boldPalette(accent)
    case 'night':
      return darkPalette(accent, BRAND_DARK)
    case 'poster':
      return darkPalette(
        accent,
        imageUrl
          ? `linear-gradient(180deg, rgba(18, 32, 26, 0.5) 0%, rgba(18, 32, 26, 0.9) 100%), ${cssUrl(imageUrl)} center / cover no-repeat ${BRAND_DARK}`
          : `linear-gradient(160deg, ${accent} 0%, ${BRAND_DARK} 72%)`,
      )
    default:
      return lightPalette(accent)
  }
}

export function promoQrButtonRadius(shape: PromoQrButtonShape) {
  switch (normalizePromoQrButtonShape(shape)) {
    case 'square':
      return '0.25rem'
    case 'rounded':
      return '0.875rem'
    default:
      return '9999px'
  }
}

export interface PromoQrRow {
  uuid: string
  code: string
  name: string
  badge: string | null
  headline: string
  message: string | null
  highlights: string[] | null
  image_storage_path: string | null
  button_label: string | null
  button_url: string | null
  theme: string
  accent_color: string
  text_align: string
  button_shape: string
  show_social_links: boolean
  /** Missing on databases that have not run the scratch-to-reveal SQL yet. */
  scratch_voucher?: boolean | null
  /** Missing on databases that have not run the random giveaway SQL yet. */
  giveaway_pool?: unknown
  giveaway_required_link_uuids?: string[] | null
  is_active: boolean
  disabled_at: string | null
  created_at: string | null
  updated_at: string | null
  voucher_id?: number | null
  voucher?: PromoQrVoucherRow | PromoQrVoucherRow[] | null
}

export interface PromoQrVoucherRow {
  uuid: string
  code: string
  name: string
  discount_type: 'percent' | 'fixed'
  discount_value: number
  status?: string | null
  ends_on?: string | null
  max_redemptions?: number | null
  redeemed_count?: number | null
  /** Set on a personal code that only one customer can use. */
  owner_profile_id?: number | null
}

function voucherOf(row: PromoQrRow) {
  return (Array.isArray(row.voucher) ? row.voucher[0] : row.voucher) || null
}

function sharedFields(row: PromoQrRow, supabaseUrl: string) {
  const button = row.button_label && row.button_url && isPromoQrButtonUrl(row.button_url)
  return {
    code: normalizePromoQrCode(row.code),
    badge: row.badge?.trim() || null,
    headline: row.headline,
    message: row.message?.trim() || null,
    highlights: (row.highlights ?? []).map(line => String(line).trim()).filter(Boolean).slice(0, PROMO_QR_MAX_HIGHLIGHTS),
    imageUrl: publicSocialAdImageUrl(supabaseUrl, row.image_storage_path),
    buttonLabel: button ? row.button_label : null,
    buttonUrl: button ? row.button_url : null,
    theme: normalizePromoQrTheme(row.theme),
    accentColor: normalizeSocialButtonColor(row.accent_color, DEFAULT_PROMO_QR_ACCENT),
    textAlign: normalizePromoQrTextAlign(row.text_align),
    buttonShape: normalizePromoQrButtonShape(row.button_shape),
  }
}

/**
 * Public page payload. A voucher only shows while it is still active.
 * With a random giveaway the page gets no voucher at all, only the "follow us" buttons to open:
 * pass `giveawayOpen: false` when none of its vouchers can be handed out, and the giveaway is left out.
 */
export function toPublicPromoQr(
  row: PromoQrRow,
  supabaseUrl = '',
  social: { links?: PublicSocialLink[], buttonColor?: string, giveawayOpen?: boolean } = {},
): PublicPromoQr {
  const links = social.links ?? []
  const hasGiveaway = readPromoQrGiveawayPool(row.giveaway_pool).length > 0
  const voucher = hasGiveaway ? null : voucherOf(row)
  const shown = voucher && voucher.status === 'active' ? toPublicSocialAdVoucher(voucher) : null
  const required = new Set(readPromoQrRequiredLinkUuids(row.giveaway_required_link_uuids))
  return {
    ...sharedFields(row, supabaseUrl),
    voucher: shown,
    scratchVoucher: Boolean(row.scratch_voucher) && Boolean(shown),
    giveaway: hasGiveaway && social.giveawayOpen !== false
      ? { requiredLinks: links.filter(link => required.has(link.uuid.toLowerCase())) }
      : null,
    socialLinks: row.show_social_links ? links : [],
    socialButtonColor: normalizeSocialButtonColor(social.buttonColor, DEFAULT_SOCIAL_BUTTON_COLOR),
  }
}

/** One row of `promo_qr_visit_stats()`: visits to a promotion page. */
export interface PromoQrVisitStatRow {
  promo_qr_uuid: string
  visits: number | string | null
  visitors: number | string | null
}

/** One row of `promo_qr_draw_stats()`: how often a promotion handed out one voucher. */
export interface PromoQrDrawStatRow {
  promo_qr_uuid: string
  voucher_uuid: string
  given: number | string | null
}

/** Tracking numbers of one promotion. `given` is keyed by voucher uuid. */
export interface PromoQrStats {
  visits: number
  visitors: number
  given: Record<string, number>
}

function count(value: number | string | null | undefined) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? Math.floor(number) : 0
}

/** Groups the database totals by promotion uuid. */
export function buildPromoQrStats(visits: PromoQrVisitStatRow[], draws: PromoQrDrawStatRow[]) {
  const stats = new Map<string, PromoQrStats>()
  const of = (uuid: string) => {
    const key = String(uuid).toLowerCase()
    let entry = stats.get(key)
    if (!entry) {
      entry = { visits: 0, visitors: 0, given: {} }
      stats.set(key, entry)
    }
    return entry
  }
  for (const row of visits) {
    const entry = of(row.promo_qr_uuid)
    entry.visits = count(row.visits)
    entry.visitors = count(row.visitors)
  }
  for (const row of draws) {
    of(row.promo_qr_uuid).given[String(row.voucher_uuid).toLowerCase()] = count(row.given)
  }
  return stats
}

function toAdminStats(stats: PromoQrStats | undefined): AdminPromoQrStats {
  return {
    visits: stats?.visits ?? 0,
    visitors: stats?.visitors ?? 0,
    vouchersGiven: Object.values(stats?.given ?? {}).reduce((sum, given) => sum + given, 0),
  }
}

function toAdminGiveawayVoucher(
  entry: PromoQrGiveawayEntry,
  voucher: PromoQrVoucherRow | undefined,
  today: string,
  given: number | null,
): AdminPromoQrGiveawayVoucher {
  return {
    ...entry,
    code: voucher?.code ?? null,
    name: voucher?.name ?? null,
    label: voucher ? toPublicSocialAdVoucher(voucher).label : null,
    available: Boolean(voucher) && isPromoQrVoucherAvailable(voucher!, today),
    given,
  }
}

export function toAdminPromoQr(
  row: PromoQrRow,
  options: {
    supabaseUrl?: string
    origin?: string
    /** Giveaway vouchers by uuid, for their code and name. */
    vouchers?: Map<string, PromoQrVoucherRow>
    /** Manila calendar day, to tell which giveaway vouchers can still be handed out. */
    today?: string
    /** Tracking numbers by promotion uuid. Leave out (or null) when they are not loaded. */
    stats?: Map<string, PromoQrStats> | null
  } = {},
): AdminPromoQr {
  const pool = readPromoQrGiveawayPool(row.giveaway_pool)
  const voucher = pool.length ? null : voucherOf(row)
  const origin = (options.origin || '').replace(/\/$/, '')
  const today = options.today || calendarDateInZone()
  const tracked = Boolean(options.stats)
  const stats = options.stats?.get(String(row.uuid).toLowerCase())
  return {
    ...sharedFields(row, options.supabaseUrl || ''),
    voucher: voucher ? toPublicSocialAdVoucher(voucher) : null,
    scratchVoucher: Boolean(row.scratch_voucher) && Boolean(voucher),
    giveaway: pool.length
      ? {
          vouchers: pool.map(entry => toAdminGiveawayVoucher(
            entry,
            options.vouchers?.get(entry.voucherUuid),
            today,
            tracked ? stats?.given[entry.voucherUuid] ?? 0 : null,
          )),
          requiredLinkUuids: readPromoQrRequiredLinkUuids(row.giveaway_required_link_uuids),
        }
      : null,
    stats: tracked ? toAdminStats(stats) : null,
    uuid: row.uuid,
    name: row.name,
    pageUrl: `${origin}${promoQrPath(row.code)}`,
    showSocialLinks: Boolean(row.show_social_links),
    isActive: Boolean(row.is_active),
    disabledAt: row.disabled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
