import type { PromoQrTheme } from '../types/promo-qr'
import { PROMO_QR_THEMES, normalizePromoQrTheme } from './promo-qr'
import { normalizeSocialButtonColor } from './social-link'

/** Settings key for the public `/devices/lookup` page look. */
export const DEVICE_LOOKUP_PAGE_SETTING_KEY = 'device_lookup_page'

/** Matches the existing emerald-on-dark device page until the shop picks another style. */
export const DEFAULT_DEVICE_LOOKUP_THEME: PromoQrTheme = 'night'
export const DEFAULT_DEVICE_LOOKUP_ACCENT = '#34d399'

export interface DeviceLookupPageAppearance {
  theme: PromoQrTheme
  accentColor: string
}

export function normalizeDeviceLookupPageAppearance(value: unknown): DeviceLookupPageAppearance {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const known = typeof record.theme === 'string' && PROMO_QR_THEMES.some(item => item.key === record.theme)
  return {
    theme: known ? normalizePromoQrTheme(record.theme) : DEFAULT_DEVICE_LOOKUP_THEME,
    accentColor: normalizeSocialButtonColor(
      record.accentColor ?? DEFAULT_DEVICE_LOOKUP_ACCENT,
      DEFAULT_DEVICE_LOOKUP_ACCENT,
    ),
  }
}

export function deviceLookupAccentOrDefault(accentColor?: string | null) {
  return normalizeSocialButtonColor(accentColor || DEFAULT_DEVICE_LOOKUP_ACCENT, DEFAULT_DEVICE_LOOKUP_ACCENT)
}
