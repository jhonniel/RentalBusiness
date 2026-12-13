import { z } from 'zod'
import type { PromoQrTheme } from '../types/promo-qr'
import { PROMO_QR_THEMES } from './promo-qr'

const themeKeys = PROMO_QR_THEMES.map(item => item.key) as [PromoQrTheme, ...PromoQrTheme[]]
const hexColor = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/, 'Use a color like #34d399.')

export const deviceLookupPageAppearanceSchema = z.object({
  theme: z.enum(themeKeys, { error: 'Choose a style from the list.' }),
  accentColor: hexColor,
}).strict()

export type DeviceLookupPageAppearanceInput = z.infer<typeof deviceLookupPageAppearanceSchema>
