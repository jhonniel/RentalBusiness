import { describe, expect, it } from 'vitest'
import type { PromoQrRow } from '../../utils/promo-qr'
import {
  PROMO_QR_MAX_HIGHLIGHTS,
  PROMO_QR_THEMES,
  buildPromoQrStats,
  createPromoQrCode,
  isPromoQrButtonUrl,
  isPromoQrCode,
  isPromoQrInternalUrl,
  isPromoQrVoucherAvailable,
  normalizePromoQrTheme,
  parsePromoQrHighlights,
  pickPromoQrGiveawayEntry,
  promoQrButtonRadius,
  promoQrChanceTotal,
  promoQrPalette,
  promoQrPath,
  promoQrRequiredLinksOpened,
  promoQrScratchedToken,
  readPromoQrGiveawayPool,
  readPromoQrRequiredLinkUuids,
  splitPromoQrChancesEvenly,
  toAdminPromoQr,
  toPublicPromoQr,
} from '../../utils/promo-qr'
import {
  promoQrGiveawayDrawSchema,
  promoQrGiveawayVisitorSchema,
  promoQrInputSchema,
  promoQrStatusSchema,
} from '../../utils/promo-qr-validation'

const row: PromoQrRow = {
  uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  code: 'jry-k7m2p9xq4n',
  name: 'Flyer at the surf shop',
  badge: 'Limited offer',
  headline: 'Rent 3 days, get 10% off',
  message: 'Show this page when you book.',
  highlights: ['Free delivery in town', ' ', 'Valid until 31 December'],
  image_storage_path: 'promo-qr/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo.jpg',
  voucher_logo_storage_path: 'promo-qr/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/voucher-logo/logo.png',
  button_label: 'Book now',
  button_url: '/products',
  theme: 'night',
  accent_color: '#F59E0B',
  text_align: 'left',
  button_shape: 'rounded',
  show_social_links: true,
  is_active: true,
  disabled_at: null,
  created_at: '2026-12-07T02:00:00.000Z',
  updated_at: '2026-12-07T02:00:00.000Z',
  voucher_id: 7,
  voucher: {
    uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    code: 'SURF10',
    name: 'Surf shop promo',
    discount_type: 'percent',
    discount_value: 10,
    status: 'active',
  },
}

const input = {
  name: 'Flyer at the surf shop',
  badge: 'Limited offer',
  headline: 'Rent 3 days, get 10% off',
  message: 'Show this page when you book.',
  highlights: ['Free delivery in town'],
  buttonLabel: 'Book now',
  buttonUrl: '/products',
  voucherUuid: null,
  theme: 'clean',
  accentColor: '#12201a',
  textAlign: 'center',
  buttonShape: 'pill',
  showSocialLinks: false,
}

describe('promotion QR codes', () => {
  it('creates codes that match the public page format', () => {
    const code = createPromoQrCode()
    expect(isPromoQrCode(code)).toBe(true)
    expect(promoQrPath(code.toUpperCase())).toBe(`/promo/${code}`)
    expect(isPromoQrCode('12')).toBe(false)
    expect(isPromoQrCode('jry-../../admin')).toBe(false)
  })

  it('accepts site pages and full links for the button, nothing else', () => {
    expect(isPromoQrButtonUrl('/products')).toBe(true)
    expect(isPromoQrButtonUrl('https://www.facebook.com/jryrentals/')).toBe(true)
    expect(isPromoQrButtonUrl('//evil.example')).toBe(false)
    expect(isPromoQrButtonUrl('/\\evil.example')).toBe(false)
    expect(isPromoQrButtonUrl('javascript:alert(1)')).toBe(false)
    expect(isPromoQrButtonUrl('products')).toBe(false)
    expect(isPromoQrInternalUrl('/products')).toBe(true)
    expect(isPromoQrInternalUrl('https://example.com')).toBe(false)
  })

  it('reads one highlight per line', () => {
    expect(parsePromoQrHighlights('- Free delivery\n\n  • Valid   until 31 December \r\nNo deposit')).toEqual([
      'Free delivery',
      'Valid until 31 December',
      'No deposit',
    ])
  })

  it('validates the admin form', () => {
    expect(promoQrInputSchema.parse(input).headline).toBe('Rent 3 days, get 10% off')
    expect(promoQrInputSchema.parse({ ...input, badge: '', message: '', buttonLabel: '', buttonUrl: '' })).toMatchObject({
      badge: null,
      message: null,
      buttonLabel: null,
      buttonUrl: null,
    })
    expect(promoQrInputSchema.parse(input).commissionerUuid).toBeNull()
    expect(promoQrInputSchema.parse({
      ...input,
      commissionerUuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    }).commissionerUuid).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
    expect(promoQrInputSchema.parse({ ...input, commissionerUuid: '' }).commissionerUuid).toBeNull()
    expect(promoQrInputSchema.safeParse({ ...input, commissionerUuid: 'not-a-uuid' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, headline: ' ' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, theme: 'rainbow' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, accentColor: 'red' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, buttonUrl: 'javascript:alert(1)' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({
      ...input,
      highlights: Array.from({ length: PROMO_QR_MAX_HIGHLIGHTS + 1 }, (_, index) => `Line ${index}`),
    }).success).toBe(false)
  })

  it('maps an optional commissioner on public and admin promotion payloads', () => {
    expect(toPublicPromoQr(row).commissionerUuid).toBeNull()
    expect(toAdminPromoQr(row).commissioner).toBeNull()

    const withCommissioner: PromoQrRow = {
      ...row,
      commissioner_id: 42,
      commissioner: {
        uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        first_name: 'Ana',
        last_name: 'Cruz',
        referral_code: 'ANA12',
        role: 'commissioner',
      },
    }
    expect(toPublicPromoQr(withCommissioner).commissionerUuid).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
    expect(toAdminPromoQr(withCommissioner).commissioner).toEqual({
      uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      firstName: 'Ana',
      lastName: 'Cruz',
      referralCode: 'ANA12',
    })
    expect(toPublicPromoQr({
      ...withCommissioner,
      commissioner: { ...withCommissioner.commissioner as object, role: 'customer' } as PromoQrRow['commissioner'],
    }).commissionerUuid).toBeNull()
  })

  it('needs both the button text and its link', () => {
    expect(promoQrInputSchema.safeParse({ ...input, buttonUrl: null }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, buttonLabel: null }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, buttonLabel: null, buttonUrl: null }).success).toBe(true)
  })

  it('only hides a voucher under the scratch card when there is a voucher', () => {
    const voucherUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    expect(promoQrInputSchema.parse(input).scratchVoucher).toBe(false)
    expect(promoQrInputSchema.parse({ ...input, voucherUuid, scratchVoucher: true }).scratchVoucher).toBe(true)
    expect(promoQrInputSchema.safeParse({ ...input, scratchVoucher: true }).success).toBe(false)

    expect(toPublicPromoQr(row).scratchVoucher).toBe(false)
    expect(toPublicPromoQr({ ...row, scratch_voucher: true }).scratchVoucher).toBe(true)
    expect(toAdminPromoQr({ ...row, scratch_voucher: true }).scratchVoucher).toBe(true)
    // Nothing to scratch for once the voucher is gone or switched off.
    expect(toPublicPromoQr({ ...row, scratch_voucher: true, voucher: null }).scratchVoucher).toBe(false)
    expect(toPublicPromoQr({
      ...row,
      scratch_voucher: true,
      voucher: { ...(row.voucher as object), status: 'disabled' } as PromoQrRow['voucher'],
    }).scratchVoucher).toBe(false)
    expect(promoQrScratchedToken('JRY-K7M2P9XQ4N', voucherUuid)).toBe(`jry-k7m2p9xq4n:${voucherUuid}`)
  })

  it('never lets the form set the code or the on/off switch', () => {
    expect(promoQrInputSchema.safeParse({ ...input, code: 'jry-aaaaaaaaaa' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, isActive: false }).success).toBe(false)
    expect(promoQrStatusSchema.parse({ isActive: false })).toEqual({ isActive: false })
    expect(promoQrStatusSchema.safeParse({ isActive: false, code: 'jry-aaaaaaaaaa' }).success).toBe(false)
  })

  it('maps a row for the public page without admin-only fields', () => {
    const page = toPublicPromoQr(row, 'https://project.supabase.co', {
      links: [{ uuid: 'l1', label: 'Facebook', url: 'https://facebook.com/jryrentals', sortOrder: 10, isActive: true, buttonColor: null, icon: 'facebook', updatedAt: null }],
      buttonColor: '#0F766E',
    })
    expect(page).toMatchObject({
      code: 'jry-k7m2p9xq4n',
      headline: 'Rent 3 days, get 10% off',
      highlights: ['Free delivery in town', 'Valid until 31 December'],
      imageUrl: 'https://project.supabase.co/storage/v1/object/public/social-ad-images/promo-qr/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/photo.jpg',
      voucherLogoUrl: 'https://project.supabase.co/storage/v1/object/public/social-ad-images/promo-qr/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/voucher-logo/logo.png',
      buttonLabel: 'Book now',
      buttonUrl: '/products',
      theme: 'night',
      accentColor: '#f59e0b',
      textAlign: 'left',
      buttonShape: 'rounded',
      socialButtonColor: '#0f766e',
    })
    expect(page.voucher?.code).toBe('SURF10')
    expect(page.socialLinks).toHaveLength(1)
    expect(page).not.toHaveProperty('name')
    expect(page).not.toHaveProperty('uuid')
    expect(JSON.stringify(page)).not.toContain('voucher_id')
  })

  it('hides a voucher that is no longer active and social buttons that were not asked for', () => {
    const page = toPublicPromoQr(
      { ...row, show_social_links: false, voucher: { ...(row.voucher as object), status: 'disabled' } as PromoQrRow['voucher'] },
      '',
      { links: [{ uuid: 'l1', label: 'Facebook', url: 'https://facebook.com/jryrentals', sortOrder: 10, isActive: true, buttonColor: null, icon: null, updatedAt: null }] },
    )
    expect(page.voucher).toBeNull()
    expect(page.socialLinks).toEqual([])
  })

  it('falls back to safe style values and drops a broken button', () => {
    const page = toPublicPromoQr({
      ...row,
      theme: 'rainbow',
      accent_color: 'red',
      text_align: 'right',
      button_shape: 'star',
      button_url: 'javascript:alert(1)',
    })
    expect(page).toMatchObject({
      theme: 'clean',
      accentColor: '#12201a',
      textAlign: 'center',
      buttonShape: 'pill',
      buttonLabel: null,
      buttonUrl: null,
    })
  })

  it('maps a row for the admin list with its permanent link', () => {
    const item = toAdminPromoQr({ ...row, is_active: false, disabled_at: '2026-12-08T00:00:00.000Z' }, {
      origin: 'https://jryrentals.com/',
    })
    expect(item).toMatchObject({
      uuid: row.uuid,
      name: 'Flyer at the surf shop',
      pageUrl: 'https://jryrentals.com/promo/jry-k7m2p9xq4n',
      isActive: false,
      disabledAt: '2026-12-08T00:00:00.000Z',
      showSocialLinks: true,
    })
    expect(JSON.stringify(item)).not.toContain('voucher_id')
  })

  it('keeps text readable in every style', () => {
    const clean = promoQrPalette('clean', '#fef9c3')
    expect(clean.dark).toBe(false)
    expect(clean.buttonBackground).toBe('#fef9c3')
    expect(clean.buttonText).toBe('#1c1917')
    // A pale color would vanish on the white card, so small accents use the brand dark.
    expect(clean.accent).toBe('#12201a')

    const night = promoQrPalette('night', '#12201a')
    expect(night.dark).toBe(true)
    // A dark color would vanish on the dark page, so the button turns white.
    expect(night.buttonBackground).toBe('#ffffff')
    expect(night.buttonText).toBe('#12201a')
    expect(promoQrPalette('night', '#f59e0b').buttonBackground).toBe('#f59e0b')

    const bold = promoQrPalette('bold', '#f59e0b')
    expect(bold.pageBackground).toBe('#f59e0b')
    expect(bold.text).toBe('#1c1917')
    expect(bold.buttonBackground).toBe('#1c1917')
    expect(bold.buttonText).toBe('#f59e0b')
    expect(promoQrPalette('bold', '#0f766e').text).toBe('#ffffff')
  })

  it('uses the photo as the poster background and a gradient without one', () => {
    const withPhoto = promoQrPalette('poster', '#f59e0b', 'https://project.supabase.co/a")/b.jpg')
    expect(withPhoto.pageBackground).toContain('url("https://project.supabase.co/a%22%29/b.jpg")')
    expect(withPhoto.text).toBe('#ffffff')
    expect(promoQrPalette('poster', '#f59e0b').pageBackground).toContain('linear-gradient(160deg, #f59e0b')
  })

  it('offers the extra styles and keeps their text readable', () => {
    for (const theme of ['aesthetic', 'modern', 'pixel', 'coffee', 'y2k', 'art', 'christmas', 'indie', 'valentine', 'easter', 'halloween', 'summer'] as const) {
      expect(PROMO_QR_THEMES.map(item => item.key)).toContain(theme)
      expect(normalizePromoQrTheme(theme)).toBe(theme)
      expect(promoQrInputSchema.safeParse({ ...input, theme }).success).toBe(true)
      // Their own look comes with every color the admin can pick, including the default dark green.
      for (const color of ['#12201a', '#ffffff', '#f59e0b']) {
        const palette = promoQrPalette(theme, color)
        expect(palette.look.skin).toBe(theme)
        expect(palette.buttonBackground).not.toBe(palette.buttonText)
        expect(palette.text).not.toBe(palette.pageBackground)
      }
    }
    // The default dark green gives way to the style's own color; a color the admin picked stays.
    expect(promoQrPalette('coffee', '#12201a').buttonBackground).toBe('#6b4226')
    expect(promoQrPalette('coffee', '#f59e0b').buttonBackground).toBe('#f59e0b')
    expect(promoQrPalette('pixel', '#12201a').buttonBackground).toBe('#ffd166')
    // Only Pixel needs its own font and square buttons; Coffee and Aesthetic load a serif.
    expect(promoQrPalette('pixel', '#f59e0b').look.squareButtons).toBe(true)
    expect(promoQrPalette('pixel', '#f59e0b').look.fontUrl).toContain('Press+Start+2P')
    expect(promoQrPalette('pixel', '#f59e0b').look.highlightIcon).toBe('i-lucide-square-check')
    expect(promoQrPalette('clean', '#f59e0b').look.highlightIcon).toBe('i-lucide-circle-check')
    expect(promoQrPalette('modern', '#f59e0b').look.fontUrl).toBe('')
    // Y2K: its own tech font, glossy buttons, and pink as the signature color.
    const y2k = promoQrPalette('y2k', '#12201a')
    expect(y2k.buttonBackground).toBe('#ff3fb4')
    expect(y2k.look.fontUrl).toContain('Orbitron')
    expect(y2k.look.headingFamily).toContain('Orbitron')
    expect(y2k.look.buttonImage).toContain('linear-gradient')
    expect(promoQrPalette('y2k', '#22d3ee').buttonBackground).toBe('#22d3ee')
    // Art has a marker headline and a flat shadow; Christmas has a festive headline and a gift for each bullet.
    expect(promoQrPalette('art', '#12201a').buttonBackground).toBe('#ef476f')
    expect(promoQrPalette('art', '#12201a').look.headingFamily).toContain('Permanent Marker')
    expect(promoQrPalette('art', '#12201a').look.cardShadow).toMatch(/^8px 8px 0/)
    expect(promoQrPalette('christmas', '#12201a').buttonBackground).toBe('#c1121f')
    expect(promoQrPalette('christmas', '#12201a').look.fontUrl).toContain('Mountains+of+Christmas')
    expect(promoQrPalette('christmas', '#12201a').look.highlightIcon).toBe('i-lucide-gift')
    // Seasonal styles: signature color, headline font, and highlight icon.
    expect(promoQrPalette('valentine', '#12201a').buttonBackground).toBe('#e11d48')
    expect(promoQrPalette('valentine', '#12201a').look.fontUrl).toContain('Great+Vibes')
    expect(promoQrPalette('valentine', '#12201a').look.highlightIcon).toBe('i-lucide-heart')
    expect(promoQrPalette('easter', '#12201a').buttonBackground).toBe('#7c3aed')
    expect(promoQrPalette('easter', '#12201a').look.highlightIcon).toBe('i-lucide-egg')
    expect(promoQrPalette('halloween', '#12201a').buttonBackground).toBe('#f97316')
    expect(promoQrPalette('halloween', '#12201a').look.fontUrl).toContain('Creepster')
    expect(promoQrPalette('halloween', '#12201a').look.highlightIcon).toBe('i-lucide-ghost')
    expect(promoQrPalette('halloween', '#12201a').dark).toBe(true)
    expect(promoQrPalette('summer', '#12201a').buttonBackground).toBe('#0ea5e9')
    expect(promoQrPalette('summer', '#12201a').look.fontUrl).toContain('Fredoka')
    expect(promoQrPalette('summer', '#12201a').look.highlightIcon).toBe('i-lucide-sun')
    // Indie: typewriter fonts, paper grain on page and card, ink red as the signature color.
    const indie = promoQrPalette('indie', '#12201a')
    expect(indie.buttonBackground).toBe('#d1432f')
    expect(indie.look.headingFamily).toContain('Special Elite')
    expect(indie.look.fontFamily).toContain('Courier Prime')
    expect(indie.look.cardImage).toContain('feTurbulence')
    expect(indie.pageBackground).toContain('feTurbulence')
    expect(promoQrPalette('clean', '#f59e0b').look.cardImage).toBe('')
    expect(promoQrPalette('clean', '#f59e0b').look.buttonImage).toBe('')
    expect(promoQrPalette('clean', '#f59e0b').look.skin).toBe('plain')
    expect(promoQrButtonRadius('pill', promoQrPalette('pixel', '#f59e0b').look)).toBe('0')
    expect(promoQrButtonRadius('pill', promoQrPalette('coffee', '#f59e0b').look)).toBe('9999px')
  })

  it('maps button shapes to corner sizes', () => {
    expect(promoQrButtonRadius('pill')).toBe('9999px')
    expect(promoQrButtonRadius('rounded')).toBe('0.875rem')
    expect(promoQrButtonRadius('square')).toBe('0.25rem')
  })
})

describe('promotion QR random voucher giveaway', () => {
  const voucherA = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const voucherB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
  const voucherC = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
  const linkUuid = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
  const pool = [
    { voucherUuid: voucherA, chancePercent: 70 },
    { voucherUuid: voucherB, chancePercent: 25 },
    { voucherUuid: voucherC, chancePercent: 5 },
  ]
  const facebook = { uuid: linkUuid, label: 'Facebook', url: 'https://facebook.com/jryrentals', sortOrder: 10, isActive: true, buttonColor: null, icon: 'facebook', updatedAt: null }
  const instagram = { ...facebook, uuid: 'ffffffff-ffff-4fff-8fff-ffffffffffff', label: 'Instagram' }

  it('picks a voucher by its chance', () => {
    expect(pickPromoQrGiveawayEntry(pool, 0)?.voucherUuid).toBe(voucherA)
    expect(pickPromoQrGiveawayEntry(pool, 0.6999)?.voucherUuid).toBe(voucherA)
    expect(pickPromoQrGiveawayEntry(pool, 0.7)?.voucherUuid).toBe(voucherB)
    expect(pickPromoQrGiveawayEntry(pool, 0.9499)?.voucherUuid).toBe(voucherB)
    expect(pickPromoQrGiveawayEntry(pool, 0.95)?.voucherUuid).toBe(voucherC)
    expect(pickPromoQrGiveawayEntry(pool, 0.999999)?.voucherUuid).toBe(voucherC)
    // A roll outside 0–1 never falls off the list.
    expect(pickPromoQrGiveawayEntry(pool, 1)?.voucherUuid).toBe(voucherC)
    expect(pickPromoQrGiveawayEntry(pool, -1)?.voucherUuid).toBe(voucherA)
    expect(pickPromoQrGiveawayEntry([], 0.5)).toBeNull()
  })

  it('hands out vouchers close to the chances the admin set', () => {
    const counts: Record<string, number> = { [voucherA]: 0, [voucherB]: 0, [voucherC]: 0 }
    const rolls = 10000
    for (let index = 0; index < rolls; index += 1) {
      const picked = pickPromoQrGiveawayEntry(pool, index / rolls)
      counts[picked!.voucherUuid]! += 1
    }
    expect(counts).toEqual({ [voucherA]: 7000, [voucherB]: 2500, [voucherC]: 500 })
  })

  it('shares the chance of a left-out voucher between the others', () => {
    // Without the 70% voucher, 25% and 5% become 5 in 6 and 1 in 6.
    const left = pool.slice(1)
    expect(pickPromoQrGiveawayEntry(left, 0.83)?.voucherUuid).toBe(voucherB)
    expect(pickPromoQrGiveawayEntry(left, 0.84)?.voucherUuid).toBe(voucherC)
  })

  it('splits chances evenly to exactly 100', () => {
    expect(splitPromoQrChancesEvenly(1)).toEqual([100])
    expect(splitPromoQrChancesEvenly(4)).toEqual([25, 25, 25, 25])
    expect(splitPromoQrChancesEvenly(3)).toEqual([33.34, 33.33, 33.33])
    expect(promoQrChanceTotal(splitPromoQrChancesEvenly(7).map(chancePercent => ({ chancePercent })))).toBe(100)
    expect(splitPromoQrChancesEvenly(0)).toEqual([])
  })

  it('reads the stored giveaway list and drops anything broken', () => {
    expect(readPromoQrGiveawayPool(pool)).toEqual(pool)
    expect(readPromoQrGiveawayPool([
      { voucherUuid: voucherA.toUpperCase(), chancePercent: '60' },
      { voucherUuid: voucherA, chancePercent: 40 },
      { voucherUuid: 'not-a-uuid', chancePercent: 10 },
      { voucherUuid: voucherB, chancePercent: 0 },
      { voucherUuid: voucherC, chancePercent: 101 },
      null,
      'text',
    ])).toEqual([{ voucherUuid: voucherA, chancePercent: 60 }])
    expect(readPromoQrGiveawayPool(null)).toEqual([])
    expect(readPromoQrGiveawayPool('[]')).toEqual([])
    expect(readPromoQrRequiredLinkUuids([linkUuid, linkUuid.toUpperCase(), 'starter-facebook', 5])).toEqual([linkUuid])
  })

  it('needs every required button opened, and nothing when there is no rule', () => {
    expect(promoQrRequiredLinksOpened([], [])).toBe(true)
    expect(promoQrRequiredLinksOpened([linkUuid], [])).toBe(false)
    expect(promoQrRequiredLinksOpened([linkUuid, instagram.uuid], [linkUuid])).toBe(false)
    expect(promoQrRequiredLinksOpened([linkUuid, instagram.uuid], [instagram.uuid, linkUuid.toUpperCase()])).toBe(true)
  })

  it('only hands out vouchers that are active, not expired, and not used up', () => {
    const today = '2026-12-08'
    expect(isPromoQrVoucherAvailable({ status: 'active' }, today)).toBe(true)
    expect(isPromoQrVoucherAvailable({ status: 'active', ends_on: today, max_redemptions: 5, redeemed_count: 4 }, today)).toBe(true)
    expect(isPromoQrVoucherAvailable({ status: 'disabled' }, today)).toBe(false)
    expect(isPromoQrVoucherAvailable({ status: 'active', ends_on: '2026-12-07' }, today)).toBe(false)
    expect(isPromoQrVoucherAvailable({ status: 'active', max_redemptions: 5, redeemed_count: 5 }, today)).toBe(false)
  })

  it('validates the giveaway in the admin form', () => {
    const giveaway = { ...input, giveawayVouchers: pool }
    expect(promoQrInputSchema.parse(giveaway).giveawayVouchers).toEqual(pool)
    expect(promoQrInputSchema.parse(input)).toMatchObject({ giveawayVouchers: [], giveawayRequiredLinkUuids: [] })
    expect(promoQrInputSchema.parse({ ...giveaway, giveawayRequiredLinkUuids: [linkUuid] }).giveawayRequiredLinkUuids).toEqual([linkUuid])
    // Thirds are rounded to two decimals and still add up.
    expect(promoQrInputSchema.safeParse({
      ...input,
      giveawayVouchers: [
        { voucherUuid: voucherA, chancePercent: 33.34 },
        { voucherUuid: voucherB, chancePercent: 33.33 },
        { voucherUuid: voucherC, chancePercent: 33.33 },
      ],
    }).success).toBe(true)

    const tooLow = promoQrInputSchema.safeParse({ ...input, giveawayVouchers: pool.slice(0, 2) })
    expect(tooLow.success).toBe(false)
    expect(tooLow.error?.issues[0]?.message).toBe('The chances must add up to 100%. They add up to 95% now.')
    expect(promoQrInputSchema.safeParse({
      ...input,
      giveawayVouchers: [{ voucherUuid: voucherA, chancePercent: 50 }, { voucherUuid: voucherA, chancePercent: 50 }],
    }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({
      ...input,
      giveawayVouchers: [{ voucherUuid: voucherA, chancePercent: 100 }, { voucherUuid: voucherB, chancePercent: 0 }],
    }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({
      ...input,
      giveawayVouchers: [{ voucherUuid: voucherA, chancePercent: Number.NaN }],
    }).success).toBe(false)
    // One voucher for everyone and the random giveaway do not mix.
    expect(promoQrInputSchema.safeParse({ ...giveaway, voucherUuid: voucherA }).success).toBe(false)
    // The follow rule belongs to a giveaway.
    expect(promoQrInputSchema.safeParse({ ...input, giveawayRequiredLinkUuids: [linkUuid] }).success).toBe(false)
  })

  it('validates what the public page sends', () => {
    const visitorId = '11111111-1111-4111-8111-111111111111'
    expect(promoQrGiveawayDrawSchema.parse({ visitorId })).toEqual({ visitorId, openedLinkUuids: [] })
    expect(promoQrGiveawayDrawSchema.safeParse({ visitorId, openedLinkUuids: ['starter-facebook'] }).success).toBe(false)
    expect(promoQrGiveawayDrawSchema.safeParse({ visitorId: 'me' }).success).toBe(false)
    expect(promoQrGiveawayDrawSchema.safeParse({ visitorId, voucherUuid: voucherA }).success).toBe(false)
    expect(promoQrGiveawayVisitorSchema.safeParse({ visitorId }).success).toBe(true)
  })

  it('never puts a giveaway voucher in the public page', () => {
    const page = toPublicPromoQr(
      { ...row, show_social_links: false, giveaway_pool: pool, giveaway_required_link_uuids: [linkUuid] },
      '',
      { links: [facebook, instagram], giveawayOpen: true },
    )
    expect(page.voucher).toBeNull()
    expect(page.scratchVoucher).toBe(false)
    expect(page.giveaway?.requiredLinks.map(link => link.label)).toEqual(['Facebook'])
    // The other social buttons stay off because the admin did not ask to show them.
    expect(page.socialLinks).toEqual([])
    const text = JSON.stringify(page)
    for (const secret of [voucherA, voucherB, voucherC, 'SURF10', 'chancePercent']) {
      expect(text).not.toContain(secret)
    }
  })

  it('leaves the giveaway out when it has nothing to hand out, and for promotions without one', () => {
    expect(toPublicPromoQr({ ...row, giveaway_pool: pool }, '', { giveawayOpen: false })).toMatchObject({ giveaway: null, voucher: null })
    expect(toPublicPromoQr(row).giveaway).toBeNull()
    expect(toPublicPromoQr({ ...row, giveaway_pool: [] }).voucher?.code).toBe('SURF10')
    // A required button that is no longer shown on Social Media is not asked for.
    expect(toPublicPromoQr({ ...row, giveaway_pool: pool, giveaway_required_link_uuids: [linkUuid] }, '', { links: [instagram] }).giveaway)
      .toEqual({ requiredLinks: [] })
  })

  it('shows the admin each giveaway voucher, its chance, and whether it can be handed out', () => {
    const vouchers = new Map([
      [voucherA, { uuid: voucherA, code: 'SURF10', name: 'Surf shop promo', discount_type: 'percent' as const, discount_value: 10, status: 'active' }],
      [voucherB, { uuid: voucherB, code: 'BIG500', name: 'Big prize', discount_type: 'fixed' as const, discount_value: 500, status: 'disabled' }],
    ])
    const item = toAdminPromoQr(
      { ...row, giveaway_pool: pool, giveaway_required_link_uuids: [linkUuid] },
      { vouchers, today: '2026-12-08' },
    )
    expect(item.voucher).toBeNull()
    expect(item.giveaway?.requiredLinkUuids).toEqual([linkUuid])
    expect(item.giveaway?.vouchers).toMatchObject([
      { voucherUuid: voucherA, chancePercent: 70, code: 'SURF10', available: true },
      { voucherUuid: voucherB, chancePercent: 25, code: 'BIG500', available: false },
      { voucherUuid: voucherC, chancePercent: 5, code: null, name: null, available: false },
    ])
    expect(toAdminPromoQr(row).giveaway).toBeNull()
  })

  it('shows the admin the visits and the vouchers given per promotion', () => {
    const otherPromo = '77777777-7777-4777-8777-777777777777'
    const stats = buildPromoQrStats(
      [
        { promo_qr_uuid: row.uuid.toUpperCase(), visits: '120', visitors: 95 },
        { promo_qr_uuid: otherPromo, visits: 3, visitors: 3 },
      ],
      [
        { promo_qr_uuid: row.uuid, voucher_uuid: voucherA.toUpperCase(), given: '30' },
        { promo_qr_uuid: row.uuid, voucher_uuid: voucherB, given: 4 },
        // A voucher that was taken out of the giveaway later still counts in the total.
        { promo_qr_uuid: row.uuid, voucher_uuid: '88888888-8888-4888-8888-888888888888', given: 2 },
        { promo_qr_uuid: otherPromo, voucher_uuid: voucherA, given: 9 },
      ],
    )
    const item = toAdminPromoQr({ ...row, giveaway_pool: pool }, { stats })
    expect(item.stats).toEqual({ visits: 120, visitors: 95, vouchersGiven: 36 })
    expect(item.giveaway?.vouchers.map(entry => entry.given)).toEqual([30, 4, 0])

    // A promotion nobody opened yet shows zeros, not blanks.
    const quiet = toAdminPromoQr({ ...row, uuid: '66666666-6666-4666-8666-666666666666', giveaway_pool: pool }, { stats })
    expect(quiet.stats).toEqual({ visits: 0, visitors: 0, vouchersGiven: 0 })
    expect(quiet.giveaway?.vouchers.map(entry => entry.given)).toEqual([0, 0, 0])

    // Before the tracking SQL is applied there are no numbers at all.
    const untracked = toAdminPromoQr({ ...row, giveaway_pool: pool }, { stats: null })
    expect(untracked.stats).toBeNull()
    expect(untracked.giveaway?.vouchers.map(entry => entry.given)).toEqual([null, null, null])
    expect(toAdminPromoQr(row).stats).toBeNull()

    // Odd values from the database never turn into negative or broken numbers.
    const odd = buildPromoQrStats([{ promo_qr_uuid: row.uuid, visits: null, visitors: '-4' }], [])
    expect(toAdminPromoQr(row, { stats: odd }).stats).toEqual({ visits: 0, visitors: 0, vouchersGiven: 0 })
  })
})

describe('Join Wi-Fi on a promotion QR', () => {
  const wifiRow: PromoQrRow = { ...row, wifi_ssid: 'JRY Guest', wifi_password: 'surfsup2026', wifi_security: 'wpa' }

  it('shows the network on the public page and to the admin', () => {
    const wifi = { ssid: 'JRY Guest', password: 'surfsup2026', security: 'wpa' }
    expect(toPublicPromoQr(wifiRow).wifi).toEqual(wifi)
    expect(toAdminPromoQr(wifiRow).wifi).toEqual(wifi)
    expect(toPublicPromoQr({ ...wifiRow, wifi_password: null, wifi_security: 'open' }).wifi)
      .toEqual({ ssid: 'JRY Guest', password: null, security: 'open' })
  })

  it('shows no Wi-Fi when none is set, when it is not complete, or before the SQL is applied', () => {
    expect(toPublicPromoQr(row).wifi).toBeNull()
    expect(toPublicPromoQr({ ...wifiRow, wifi_ssid: null }).wifi).toBeNull()
    expect(toPublicPromoQr({ ...wifiRow, wifi_password: null }).wifi).toBeNull()
  })

  it('validates the Wi-Fi fields in the admin form', () => {
    const wifi = { wifiSsid: ' JRY Guest ', wifiPassword: 'surfsup2026', wifiSecurity: 'wpa' }
    expect(promoQrInputSchema.parse(input)).toMatchObject({ wifiSsid: null, wifiPassword: null, wifiSecurity: 'wpa' })
    expect(promoQrInputSchema.parse({ ...input, ...wifi })).toMatchObject({ wifiSsid: 'JRY Guest', wifiPassword: 'surfsup2026' })
    expect(promoQrInputSchema.parse({ ...input, wifiSsid: 'Free Wi-Fi', wifiSecurity: 'open' }).wifiSecurity).toBe('open')
    expect(promoQrInputSchema.parse({ ...input, wifiSsid: 'Old Router', wifiPassword: 'abcde', wifiSecurity: 'wep' }).wifiSecurity).toBe('wep')

    // A network with a password needs one of the right length.
    expect(promoQrInputSchema.safeParse({ ...input, wifiSsid: 'JRY Guest' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiPassword: 'short' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiPassword: 'x'.repeat(64) }).success).toBe(false)
    // A password belongs to a network name.
    expect(promoQrInputSchema.safeParse({ ...input, wifiPassword: 'surfsup2026' }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiSecurity: 'wpa9' }).success).toBe(false)
    // 32 bytes at most: eleven three-byte letters do not fit.
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiSsid: 'x'.repeat(33) }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiSsid: '海'.repeat(11) }).success).toBe(false)
    expect(promoQrInputSchema.safeParse({ ...input, ...wifi, wifiSsid: '海'.repeat(10) }).success).toBe(true)
  })
})
