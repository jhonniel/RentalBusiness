import type {
  AdminPromoQr,
  AdminPromoQrCommissioner,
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
import { readWifiNetwork } from './wifi'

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
  { key: 'aesthetic', label: 'Aesthetic', hint: 'Soft pastel colors, frosted card, elegant writing' },
  { key: 'modern', label: 'Modern', hint: 'Dark gradient with a glass card and a glowing button' },
  { key: 'pixel', label: 'Pixel', hint: 'Retro 8-bit game look with square edges' },
  { key: 'coffee', label: 'Coffee', hint: 'Warm cream paper and espresso brown, cafe menu feel' },
  { key: 'y2k', label: 'Y2K', hint: 'Glossy pink, cyan and lilac, sparkles, early-2000s tech font' },
  { key: 'art', label: 'Art', hint: 'Gallery paper with paint splashes, a framed card, marker headline' },
  { key: 'christmas', label: 'Christmas', hint: 'Falling snow, candy-cane card edge, red and green, festive headline' },
  { key: 'indie', label: 'Indie', hint: 'Underground zine: photocopied paper, film grain, typewriter text, tape and stamps' },
  { key: 'valentine', label: 'Valentine', hint: 'Soft rose page, heart border on the card, romance script headline' },
  { key: 'easter', label: 'Easter', hint: 'Spring meadow pastels, egg accents, soft rounded type' },
  { key: 'halloween', label: 'Halloween', hint: 'Night sky, pumpkin orange, spooky headline and ghost bullets' },
  { key: 'summer', label: 'Summer', hint: 'Sunny sky and sand, bright beach card, warm headline' },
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
  /** How the style shapes the page. The plain styles use the defaults. */
  look: PromoQrLook
}

/** The parts of a style that are more than colors: shapes, shadows, and writing. */
export interface PromoQrLook {
  /** Corner radius of the card. */
  cardRadius: string
  cardBorderWidth: string
  cardShadow: string
  /** CSS `backdrop-filter` of the card, for frosted glass. Empty for none. */
  cardBlur: string
  /** Shadow under every button. Empty for the default. */
  buttonShadow: string
  /** CSS `background-image` laid over every button, for a glossy shine. Empty for none. */
  buttonImage: string
  /** Buttons ignore the Pill, Rounded and Square choice and stay square. */
  squareButtons: boolean
  /** Font for the whole page, or empty for the site font. */
  fontFamily: string
  /** Font for the headline only, or empty to follow the page font. */
  headingFamily: string
  /** Web font to load for this style, or empty when none is needed. */
  fontUrl: string
  /** CSS `background-image` over the card color, for paper grain. Empty for none. */
  cardImage: string
  /** Icon in front of each highlight line. */
  highlightIcon: string
  /** Class on the page so a style can fine-tune sizes. */
  skin: string
}

const PLAIN_LOOK: PromoQrLook = {
  cardRadius: '1.25rem',
  cardBorderWidth: '1px',
  cardShadow: 'none',
  cardBlur: '',
  buttonShadow: '',
  buttonImage: '',
  squareButtons: false,
  fontFamily: '',
  headingFamily: '',
  fontUrl: '',
  cardImage: '',
  highlightIcon: 'i-lucide-circle-check',
  skin: 'plain',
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
    look: PLAIN_LOOK,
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
    look: PLAIN_LOOK,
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
    look: PLAIN_LOOK,
  }
}

/**
 * The default color is the plain dark green, which does not suit these styles. Until the admin picks
 * a color of their own, each style uses its own signature color.
 */
function styleAccent(chosen: string, signature: string) {
  return chosen.toLowerCase() === DEFAULT_PROMO_QR_ACCENT ? signature : chosen
}

/** Soft pastel page, a frosted white card, and an elegant serif headline. */
function aestheticPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#b86b9a')
  const readable = hexLuminance(accent) > 0.7 ? '#7a5c6e' : accent
  return {
    pageBackground: 'linear-gradient(155deg, #fde7ef 0%, #efe6fb 48%, #dcecfb 100%)',
    cardBackground: 'rgba(255, 255, 255, 0.62)',
    cardBorder: 'rgba(255, 255, 255, 0.9)',
    text: '#3d2f45',
    muted: '#6f5f78',
    accent: readable,
    badgeBackground: `${readable}22`,
    badgeText: readable,
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: 'rgba(255, 255, 255, 0.7)',
    surfaceBorder: 'rgba(125, 95, 140, 0.35)',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.75rem',
      cardBorderWidth: '1px',
      cardShadow: '0 18px 44px -18px rgba(125, 95, 140, 0.45)',
      cardBlur: 'blur(14px)',
      headingFamily: '"Playfair Display", Georgia, "Times New Roman", serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,500;0,600;1,500&display=swap',
      skin: 'aesthetic',
    },
  }
}

/** Dark gradient, a glass card, and a button that glows in the promotion color. */
function modernPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#818cf8')
  const visible = hexLuminance(accent) >= 0.3
  const glow = visible ? accent : '#818cf8'
  return {
    pageBackground: 'radial-gradient(90% 60% at 15% 0%, rgba(99, 102, 241, 0.38) 0%, transparent 60%), radial-gradient(80% 60% at 100% 100%, rgba(236, 72, 153, 0.28) 0%, transparent 60%), #0b1020',
    cardBackground: 'rgba(255, 255, 255, 0.06)',
    cardBorder: 'rgba(255, 255, 255, 0.14)',
    text: '#f8fafc',
    muted: 'rgba(226, 232, 240, 0.74)',
    accent: glow,
    badgeBackground: 'rgba(255, 255, 255, 0.12)',
    badgeText: '#f8fafc',
    buttonBackground: glow,
    buttonText: socialButtonTextColor(glow),
    surface: 'rgba(255, 255, 255, 0.07)',
    surfaceBorder: 'rgba(255, 255, 255, 0.26)',
    dark: true,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.5rem',
      cardBorderWidth: '1px',
      cardShadow: '0 24px 60px -24px rgba(0, 0, 0, 0.7)',
      cardBlur: 'blur(18px)',
      buttonShadow: `0 10px 28px -8px ${glow}99`,
      skin: 'modern',
    },
  }
}

/** Retro 8-bit: a grid page, thick square borders, hard shadows, and a pixel font. */
function pixelPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#ffd166')
  const visible = hexLuminance(accent) >= 0.3
  const color = visible ? accent : '#ffd166'
  return {
    pageBackground: 'linear-gradient(rgba(255, 255, 255, 0.04) 1px, transparent 1px) 0 0 / 16px 16px, linear-gradient(90deg, rgba(255, 255, 255, 0.04) 1px, transparent 1px) 0 0 / 16px 16px, #1a1c2c',
    cardBackground: '#262b44',
    cardBorder: '#f4f4f4',
    text: '#f4f4f4',
    muted: '#b8c0e0',
    accent: color,
    badgeBackground: color,
    badgeText: socialButtonTextColor(color),
    buttonBackground: color,
    buttonText: socialButtonTextColor(color),
    surface: '#1a1c2c',
    surfaceBorder: '#f4f4f4',
    dark: true,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '0',
      cardBorderWidth: '4px',
      cardShadow: '8px 8px 0 #000000',
      // A raised, bevelled button: light edge on top, dark edge below, and a hard shadow.
      buttonShadow: 'inset -4px -4px 0 rgba(0, 0, 0, 0.35), inset 4px 4px 0 rgba(255, 255, 255, 0.35), 4px 4px 0 #000000',
      squareButtons: true,
      highlightIcon: 'i-lucide-square-check',
      fontFamily: '"Press Start 2P", ui-monospace, "SF Mono", Menlo, monospace',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap',
      skin: 'pixel',
    },
  }
}

/** Warm cream paper, espresso brown writing, and a cafe-menu serif. */
function coffeePalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#6b4226')
  const brown = hexLuminance(accent) > 0.6 ? '#6b4226' : accent
  return {
    pageBackground: 'radial-gradient(70% 50% at 20% 0%, rgba(176, 125, 82, 0.18) 0%, transparent 70%), radial-gradient(60% 40% at 100% 100%, rgba(120, 78, 48, 0.16) 0%, transparent 70%), #efe3cf',
    cardBackground: '#fbf5ea',
    cardBorder: '#c9ab86',
    text: '#3b2416',
    muted: '#7a5c45',
    accent: brown,
    badgeBackground: `${brown}1f`,
    badgeText: brown,
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#f4ead8',
    surfaceBorder: '#b99876',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '0.9rem',
      cardBorderWidth: '2px',
      cardShadow: '0 14px 30px -16px rgba(59, 36, 22, 0.5)',
      fontFamily: '"Lora", Georgia, "Times New Roman", serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Lora:wght@400;500;600;700&display=swap',
      skin: 'coffee',
    },
  }
}

/** Early-2000s: glossy pink, cyan and lilac, sparkles, a chrome-edged card and a tech font. */
function y2kPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#ff3fb4')
  // A very light color would vanish on the pale page, so small accents fall back to the signature pink.
  const readable = hexLuminance(accent) > 0.75 ? '#ff3fb4' : accent
  return {
    pageBackground: `${Y2K_SPARKLES} 0 0 / 120px 120px, linear-gradient(160deg, #ffd6f0 0%, #dcd3ff 46%, #c4f1ff 100%)`,
    cardBackground: 'rgba(255, 255, 255, 0.82)',
    cardBorder: 'transparent',
    text: '#2b1b5a',
    muted: '#5d4a8f',
    accent: readable,
    badgeBackground: readable,
    badgeText: socialButtonTextColor(readable),
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: 'rgba(255, 255, 255, 0.7)',
    surfaceBorder: '#ff8fd2',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.75rem',
      cardBorderWidth: '3px',
      cardShadow: '0 0 0 5px rgba(255, 255, 255, 0.55), 0 22px 44px -16px rgba(255, 63, 180, 0.5)',
      cardBlur: 'blur(10px)',
      buttonShadow: `0 8px 18px -6px ${accent}aa, inset 0 -3px 0 rgba(0, 0, 0, 0.14)`,
      buttonImage: 'linear-gradient(180deg, rgba(255, 255, 255, 0.55) 0%, rgba(255, 255, 255, 0.08) 52%, rgba(255, 255, 255, 0) 53%)',
      fontFamily: '"Nunito", ui-rounded, system-ui, sans-serif',
      headingFamily: '"Orbitron", "Nunito", system-ui, sans-serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Nunito:wght@500;600;700&family=Orbitron:wght@600;800&display=swap',
      skin: 'y2k',
    },
  }
}

/** Little four-point stars, tiled over the Y2K page. */
const Y2K_SPARKLES = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><g fill="#ffffff" fill-opacity="0.6"><path d="M22 10l3 9 9 3-9 3-3 9-3-9-9-3 9-3z"/><path d="M92 62l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/><path d="M58 98l1.5 4.5 4.5 1.5-4.5 1.5L58 110l-1.5-4.5L52 104l4.5-1.5z"/></g></svg>')}")`

/** Gallery paper with paint splashes, a card like a framed print, and a marker headline. */
function artPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#ef476f')
  const ink = '#161616'
  return {
    pageBackground: 'radial-gradient(34% 26% at 8% 6%, rgba(239, 71, 111, 0.4) 0%, transparent 100%), radial-gradient(30% 24% at 96% 14%, rgba(255, 209, 102, 0.55) 0%, transparent 100%), radial-gradient(36% 28% at 90% 92%, rgba(17, 138, 178, 0.38) 0%, transparent 100%), radial-gradient(30% 24% at 4% 88%, rgba(6, 214, 160, 0.38) 0%, transparent 100%), #fbf7ef',
    cardBackground: '#ffffff',
    cardBorder: ink,
    text: ink,
    muted: '#4a4a4a',
    accent: hexLuminance(accent) > 0.75 ? '#ef476f' : accent,
    badgeBackground: '#ffd166',
    badgeText: ink,
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#fff9e8',
    surfaceBorder: ink,
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '0.375rem',
      cardBorderWidth: '3px',
      // A flat offset shadow, like a print leaning on the wall.
      cardShadow: `8px 8px 0 ${ink}`,
      buttonShadow: `3px 3px 0 ${ink}`,
      headingFamily: '"Permanent Marker", "Comic Sans MS", cursive',
      fontFamily: '"DM Sans", system-ui, sans-serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700&family=Permanent+Marker&display=swap',
      skin: 'art',
    },
  }
}

/** A snowy page, a card with a candy-cane edge, red and green, and a festive headline. */
function christmasPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#c1121f')
  const readable = hexLuminance(accent) > 0.75 ? '#c1121f' : accent
  return {
    // Live falling snow is drawn in PromoQrView; keep the page as a clean gradient so flakes are not mixed with a static tile.
    pageBackground: 'linear-gradient(180deg, #cfe8dc 0%, #f1f8f4 52%, #fde6e6 100%)',
    cardBackground: '#fffaf1',
    cardBorder: 'transparent',
    text: '#1d3b2c',
    muted: '#58695d',
    accent: readable,
    badgeBackground: '#1b7f4b',
    badgeText: '#ffffff',
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#f4f9f1',
    surfaceBorder: '#1b7f4b',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.5rem',
      cardBorderWidth: '6px',
      cardShadow: '0 18px 36px -16px rgba(27, 127, 75, 0.55)',
      buttonShadow: `0 6px 14px -6px ${accent}b3, inset 0 -3px 0 rgba(0, 0, 0, 0.14)`,
      headingFamily: '"Mountains of Christmas", "Georgia", serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Mountains+of+Christmas:wght@700&display=swap',
      highlightIcon: 'i-lucide-gift',
      skin: 'christmas',
    },
  }
}

/** Soft rose page, romance script headline, heart bullets. Floating hearts are drawn in PromoQrView. */
function valentinePalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#e11d48')
  const readable = hexLuminance(accent) > 0.72 ? '#be123c' : accent
  return {
    pageBackground: 'linear-gradient(165deg, #ffe4ec 0%, #ffd6e7 42%, #fce7f3 100%)',
    cardBackground: 'rgba(255, 255, 255, 0.82)',
    cardBorder: '#fda4af',
    text: '#4c0519',
    muted: '#9f1239',
    accent: readable,
    badgeBackground: readable,
    badgeText: '#ffffff',
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#fff1f2',
    surfaceBorder: '#fecdd3',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.75rem',
      cardBorderWidth: '2px',
      cardShadow: '0 20px 40px -18px rgba(190, 18, 60, 0.45)',
      buttonShadow: `0 8px 18px -8px ${accent}99`,
      headingFamily: '"Great Vibes", "Georgia", cursive',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Great+Vibes&family=Nunito:wght@400;600;700&display=swap',
      fontFamily: '"Nunito", "Segoe UI", sans-serif',
      highlightIcon: 'i-lucide-heart',
      skin: 'valentine',
    },
  }
}

/** Spring meadow pastels, soft rounded type, egg accents. */
function easterPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#7c3aed')
  const readable = hexLuminance(accent) > 0.72 ? '#6d28d9' : accent
  return {
    pageBackground: 'linear-gradient(180deg, #e0f2fe 0%, #fce7f3 48%, #fef9c3 100%)',
    cardBackground: '#fffef8',
    cardBorder: '#a7f3d0',
    text: '#365314',
    muted: '#4d7c0f',
    accent: readable,
    badgeBackground: '#34d399',
    badgeText: '#064e3b',
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#ecfdf5',
    surfaceBorder: '#6ee7b7',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.75rem',
      cardBorderWidth: '3px',
      cardShadow: '0 16px 32px -14px rgba(52, 211, 153, 0.45)',
      buttonShadow: `0 6px 14px -6px ${accent}88`,
      headingFamily: '"Quicksand", "Segoe UI", sans-serif',
      fontFamily: '"Quicksand", "Segoe UI", sans-serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Quicksand:wght@500;600;700&display=swap',
      highlightIcon: 'i-lucide-egg',
      skin: 'easter',
    },
  }
}

/** Night sky with pumpkin orange accents, spooky headline, ghost bullets. */
function halloweenPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#f97316')
  const readable = hexLuminance(accent) > 0.72 ? '#ea580c' : accent
  return {
    pageBackground: 'radial-gradient(120% 80% at 50% -10%, #5b21b6 0%, #1a0b2e 48%, #0c0a09 100%)',
    cardBackground: 'rgba(28, 25, 23, 0.88)',
    cardBorder: '#f97316',
    text: '#fff7ed',
    muted: '#fdba74',
    accent: readable,
    badgeBackground: readable,
    badgeText: '#1c1917',
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: 'rgba(68, 64, 60, 0.55)',
    surfaceBorder: '#a8a29e',
    dark: true,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1rem',
      cardBorderWidth: '2px',
      cardShadow: '0 0 0 1px rgba(249, 115, 22, 0.35), 0 22px 40px -16px rgba(0, 0, 0, 0.75)',
      buttonShadow: `0 0 22px -4px ${accent}aa`,
      headingFamily: '"Creepster", "Georgia", cursive',
      fontFamily: '"Nunito", "Segoe UI", sans-serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Creepster&family=Nunito:wght@400;600;700&display=swap',
      highlightIcon: 'i-lucide-ghost',
      skin: 'halloween',
    },
  }
}

/** Sunny sky and sand, bright beach card, warm summer headline. */
function summerPalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#0ea5e9')
  const readable = hexLuminance(accent) > 0.72 ? '#0284c7' : accent
  return {
    pageBackground: 'linear-gradient(180deg, #7dd3fc 0%, #bae6fd 38%, #fef08a 78%, #fde68a 100%)',
    cardBackground: 'rgba(255, 255, 255, 0.9)',
    cardBorder: '#38bdf8',
    text: '#0c4a6e',
    muted: '#0369a1',
    accent: readable,
    badgeBackground: '#f59e0b',
    badgeText: '#78350f',
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#e0f2fe',
    surfaceBorder: '#7dd3fc',
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '1.5rem',
      cardBorderWidth: '2px',
      cardShadow: '0 18px 36px -16px rgba(14, 165, 233, 0.45)',
      buttonShadow: `0 8px 18px -8px ${accent}99`,
      headingFamily: '"Fredoka", "Segoe UI", sans-serif',
      fontFamily: '"Nunito", "Segoe UI", sans-serif',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@400;600;700&display=swap',
      highlightIcon: 'i-lucide-sun',
      skin: 'summer',
    },
  }
}

/** Underground zine: photocopied paper, film grain, a typewriter, tape, and an ink-stamp badge. */
function indiePalette(chosen: string): PromoQrPalette {
  const accent = styleAccent(chosen, '#d1432f')
  const ink = '#1b1b1b'
  return {
    pageBackground: `${INDIE_GRAIN} 0 0 / 220px 220px, radial-gradient(130% 90% at 50% 0%, #e6e1d2 0%, #cdc7b5 100%)`,
    cardBackground: '#f5f0e4',
    cardBorder: ink,
    text: ink,
    muted: '#4d483f',
    accent: hexLuminance(accent) > 0.75 ? '#d1432f' : accent,
    badgeBackground: 'transparent',
    badgeText: hexLuminance(accent) > 0.75 ? '#d1432f' : accent,
    buttonBackground: accent,
    buttonText: socialButtonTextColor(accent),
    surface: '#ebe5d3',
    surfaceBorder: ink,
    dark: false,
    look: {
      ...PLAIN_LOOK,
      cardRadius: '0.125rem',
      cardBorderWidth: '2px',
      cardShadow: `5px 6px 0 rgba(27, 27, 27, 0.85)`,
      cardImage: INDIE_GRAIN,
      buttonShadow: `3px 3px 0 ${ink}`,
      fontFamily: '"Courier Prime", "Courier New", monospace',
      headingFamily: '"Special Elite", "Courier New", monospace',
      fontUrl: 'https://fonts.googleapis.com/css2?family=Courier+Prime:wght@400;700&family=Special+Elite&display=swap',
      highlightIcon: 'i-lucide-asterisk',
      skin: 'indie',
    },
  }
}

/** Film grain: fine dark specks, tiled over the paper. */
const INDIE_GRAIN = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><filter id="n" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.09  0 0 0 0 0.07  0 0 0 0.32 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>')}")`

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
    case 'aesthetic':
      return aestheticPalette(accent)
    case 'modern':
      return modernPalette(accent)
    case 'pixel':
      return pixelPalette(accent)
    case 'coffee':
      return coffeePalette(accent)
    case 'y2k':
      return y2kPalette(accent)
    case 'art':
      return artPalette(accent)
    case 'christmas':
      return christmasPalette(accent)
    case 'indie':
      return indiePalette(accent)
    case 'valentine':
      return valentinePalette(accent)
    case 'easter':
      return easterPalette(accent)
    case 'halloween':
      return halloweenPalette(accent)
    case 'summer':
      return summerPalette(accent)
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

export function promoQrButtonRadius(shape: PromoQrButtonShape, look?: Pick<PromoQrLook, 'squareButtons'>) {
  if (look?.squareButtons) {
    return '0'
  }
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
  /** Missing on databases that have not run the voucher logo SQL yet. */
  voucher_logo_storage_path?: string | null
  voucher_label?: string | null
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
  /** Missing on databases that have not run the Join Wi-Fi SQL yet. */
  wifi_ssid?: string | null
  wifi_password?: string | null
  wifi_security?: string | null
  is_active: boolean
  disabled_at: string | null
  created_at: string | null
  updated_at: string | null
  voucher_id?: number | null
  voucher?: PromoQrVoucherRow | PromoQrVoucherRow[] | null
  /** Missing until the commissioner SQL is applied. */
  commissioner_id?: number | null
  commissioner?: PromoQrCommissionerRow | PromoQrCommissionerRow[] | null
}

export interface PromoQrCommissionerRow {
  uuid: string
  first_name: string
  last_name: string
  referral_code?: string | null
  role?: string | null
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

function commissionerOf(row: PromoQrRow): AdminPromoQrCommissioner | null {
  const person = Array.isArray(row.commissioner) ? row.commissioner[0] : row.commissioner
  if (!person?.uuid || person.role === 'admin') {
    return null
  }
  if (person.role && person.role !== 'commissioner') {
    return null
  }
  return {
    uuid: person.uuid,
    firstName: person.first_name || '',
    lastName: person.last_name || '',
    referralCode: person.referral_code || null,
  }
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
    voucherLogoUrl: publicSocialAdImageUrl(supabaseUrl, row.voucher_logo_storage_path ?? null),
    voucherLabel: row.voucher_label?.trim() || null,
    buttonLabel: button ? row.button_label : null,
    buttonUrl: button ? row.button_url : null,
    wifi: readWifiNetwork({ ssid: row.wifi_ssid, password: row.wifi_password, security: row.wifi_security }),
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
  const commissioner = commissionerOf(row)
  return {
    ...sharedFields(row, supabaseUrl),
    voucher: shown,
    scratchVoucher: Boolean(row.scratch_voucher) && Boolean(shown),
    giveaway: hasGiveaway && social.giveawayOpen !== false
      ? { requiredLinks: links.filter(link => required.has(link.uuid.toLowerCase())) }
      : null,
    commissionerUuid: commissioner?.uuid ?? null,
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
    commissioner: commissionerOf(row),
    showSocialLinks: Boolean(row.show_social_links),
    isActive: Boolean(row.is_active),
    disabledAt: row.disabled_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}
