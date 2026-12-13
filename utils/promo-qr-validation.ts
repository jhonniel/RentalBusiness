import { z } from 'zod'
import type { PromoQrButtonShape, PromoQrTextAlign, PromoQrTheme } from '~/types/promo-qr'
import {
  PROMO_QR_BUTTON_SHAPES,
  PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS,
  PROMO_QR_GIVEAWAY_MAX_VOUCHERS,
  PROMO_QR_HIGHLIGHT_MAX_LENGTH,
  PROMO_QR_MAX_HIGHLIGHTS,
  PROMO_QR_TEXT_ALIGNS,
  PROMO_QR_THEMES,
  isPromoQrButtonUrl,
  promoQrChanceTotal,
  roundPromoQrChance,
} from './promo-qr'
import type { WifiSecurity } from './wifi'
import {
  WIFI_PASSWORD_MAX_LENGTH,
  WIFI_SECURITIES,
  WIFI_SSID_MAX_BYTES,
  wifiPasswordProblem,
  wifiSsidByteLength,
} from './wifi'

/** Public giveaway requests: the visitor id is a random id kept in the visitor's browser. */
export const promoQrGiveawayVisitorSchema = z.object({
  visitorId: z.string().uuid(),
}).strict()

export const promoQrGiveawayDrawSchema = z.object({
  visitorId: z.string().uuid(),
  openedLinkUuids: z.array(z.string().uuid()).max(PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS).default([]),
}).strict()

export type PromoQrGiveawayDrawInput = z.infer<typeof promoQrGiveawayDrawSchema>

const hexColor = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, 'Choose a color like #12201a.')
const themeKeys = PROMO_QR_THEMES.map(item => item.key) as [PromoQrTheme, ...PromoQrTheme[]]
const alignKeys = PROMO_QR_TEXT_ALIGNS.map(item => item.key) as [PromoQrTextAlign, ...PromoQrTextAlign[]]
const shapeKeys = PROMO_QR_BUTTON_SHAPES.map(item => item.key) as [PromoQrButtonShape, ...PromoQrButtonShape[]]
const wifiSecurityKeys = WIFI_SECURITIES.map(item => item.key) as [WifiSecurity, ...WifiSecurity[]]

function optionalText(max: number, message: string) {
  return z.string().trim().max(max, message).nullable().optional()
    .transform(value => (!value ? null : value))
}

export const promoQrInputSchema = z.object({
  name: z.string().trim().min(1, 'Name this QR code so you can find it later.').max(80, 'Keep the name under 80 characters.'),
  badge: optionalText(40, 'Keep the small label under 40 characters.'),
  voucherLabel: optionalText(40, 'Keep the voucher ticket text under 40 characters.'),
  headline: z.string().trim().min(1, 'Add a headline.').max(120, 'Keep the headline under 120 characters.'),
  message: optionalText(600, 'Keep the message under 600 characters.'),
  highlights: z.array(
    z.string().trim().min(1).max(PROMO_QR_HIGHLIGHT_MAX_LENGTH, `Keep each highlight under ${PROMO_QR_HIGHLIGHT_MAX_LENGTH} characters.`),
  ).max(PROMO_QR_MAX_HIGHLIGHTS, `Add up to ${PROMO_QR_MAX_HIGHLIGHTS} highlights.`).default([]),
  buttonLabel: optionalText(40, 'Keep the button text under 40 characters.'),
  buttonUrl: z.string().trim().max(500, 'Keep the button link under 500 characters.').nullable().optional()
    .transform(value => (!value ? null : value))
    .refine(value => value === null || isPromoQrButtonUrl(value), 'Use a full link starting with https:// or a page on this site like /products.'),
  voucherUuid: z.union([
    z.literal(''),
    z.string().uuid('Choose a voucher.'),
  ]).nullable().optional().transform(value => (!value ? null : value)),
  /** Optional commissioner credited when someone books with a voucher from this QR. */
  commissionerUuid: z.union([
    z.literal(''),
    z.string().uuid('Choose a commissioner.'),
  ]).nullable().optional().transform(value => (!value ? null : value)),
  scratchVoucher: z.boolean().default(false),
  giveawayVouchers: z.array(z.object({
    voucherUuid: z.string().uuid('Choose a voucher for every giveaway row.'),
    chancePercent: z.number({ error: 'Give every giveaway voucher a chance in percent.' })
      .gt(0, 'Give every giveaway voucher a chance above 0%.')
      .max(100, 'A chance cannot be more than 100%.')
      .transform(roundPromoQrChance),
  }).strict()).max(PROMO_QR_GIVEAWAY_MAX_VOUCHERS, `A giveaway can hold up to ${PROMO_QR_GIVEAWAY_MAX_VOUCHERS} vouchers.`).default([]),
  giveawayRequiredLinkUuids: z.array(z.string().uuid('Choose social buttons from the list.'))
    .max(PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS, `Choose up to ${PROMO_QR_GIVEAWAY_MAX_REQUIRED_LINKS} social buttons.`)
    .default([]),
  theme: z.enum(themeKeys, { error: 'Choose a style from the list.' }),
  accentColor: hexColor,
  textAlign: z.enum(alignKeys, { error: 'Choose how the text lines up.' }),
  buttonShape: z.enum(shapeKeys, { error: 'Choose a button shape.' }),
  showSocialLinks: z.boolean().default(false),
  // Join Wi-Fi button. No network name: no button.
  wifiSsid: optionalText(WIFI_SSID_MAX_BYTES, `Keep the Wi-Fi name under ${WIFI_SSID_MAX_BYTES} characters.`),
  wifiPassword: optionalText(WIFI_PASSWORD_MAX_LENGTH, `A Wi-Fi password has up to ${WIFI_PASSWORD_MAX_LENGTH} characters.`),
  wifiSecurity: z.enum(wifiSecurityKeys, { error: 'Choose the kind of Wi-Fi from the list.' }).default('wpa'),
}).strict().superRefine((value, context) => {
  if (value.wifiSsid) {
    // Letters with accents and emoji take more than one of the 32 bytes a network name can hold.
    if (wifiSsidByteLength(value.wifiSsid) > WIFI_SSID_MAX_BYTES) {
      context.addIssue({ code: 'custom', path: ['wifiSsid'], message: 'That Wi-Fi name is too long. Check it against your router.' })
    }
    const problem = wifiPasswordProblem(value.wifiSecurity, value.wifiPassword)
    if (problem) {
      context.addIssue({ code: 'custom', path: ['wifiPassword'], message: problem })
    }
  }
  else if (value.wifiPassword) {
    context.addIssue({ code: 'custom', path: ['wifiSsid'], message: 'Add the Wi-Fi name that goes with the password.' })
  }

  if (value.buttonLabel && !value.buttonUrl) {
    context.addIssue({ code: 'custom', path: ['buttonUrl'], message: 'Add the link the button opens.' })
  }
  if (value.scratchVoucher && !value.voucherUuid) {
    context.addIssue({ code: 'custom', path: ['scratchVoucher'], message: 'Choose a voucher to hide under the scratch card.' })
  }
  if (value.buttonUrl && !value.buttonLabel) {
    context.addIssue({ code: 'custom', path: ['buttonLabel'], message: 'Add the text shown on the button.' })
  }

  if (!value.giveawayVouchers.length) {
    if (value.giveawayRequiredLinkUuids.length) {
      context.addIssue({ code: 'custom', path: ['giveawayVouchers'], message: 'Add at least one voucher to the giveaway.' })
    }
    return
  }
  if (value.voucherUuid) {
    context.addIssue({ code: 'custom', path: ['voucherUuid'], message: 'Use either one voucher for everyone or the random giveaway, not both.' })
  }
  const uuids = value.giveawayVouchers.map(entry => entry.voucherUuid.toLowerCase())
  if (new Set(uuids).size !== uuids.length) {
    context.addIssue({ code: 'custom', path: ['giveawayVouchers'], message: 'Each voucher can be in the giveaway only once.' })
  }
  const total = promoQrChanceTotal(value.giveawayVouchers)
  if (total !== 100) {
    context.addIssue({
      code: 'custom',
      path: ['giveawayVouchers'],
      message: `The chances must add up to 100%. They add up to ${total}% now.`,
    })
  }
})

export type PromoQrInput = z.infer<typeof promoQrInputSchema>

export const promoQrStatusSchema = z.object({
  isActive: z.boolean(),
}).strict()

export type PromoQrStatusInput = z.infer<typeof promoQrStatusSchema>
