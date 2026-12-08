import type { H3Event } from 'h3'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PROMO_QR_FEEDBACK_VOUCHER_MESSAGE,
  PROMO_QR_PERSONAL_VOUCHER_MESSAGE,
  promoQrVoucherBlockReason,
} from '../../utils/promo-qr'
import { promoQrInputSchema } from '../../utils/promo-qr-validation'

// The database layer is replaced, so these tests cover which vouchers a promotion may use.
const db = vi.hoisted(() => ({
  countPromoQrs: vi.fn(),
  createPromoQr: vi.fn(),
  findPromoQrGiveawayVouchers: vi.fn(),
  listPromoQrVoucherChoices: vi.fn(),
  listPromoQrs: vi.fn(),
  findSettingByKey: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('../../server/utils/supabase', () => ({ getSupabaseAdminClient: () => ({}) }))
vi.mock('../../server/utils/audit', () => ({ recordAudit: db.recordAudit }))
vi.mock('../../server/utils/image-compress', () => ({ compressImageForStorage: vi.fn() }))
vi.mock('../../server/services/social-link.service', () => ({
  getPublicSocialLinks: vi.fn(),
  loadSocialPageSettings: vi.fn(),
}))
vi.mock('../../server/repositories/social-link.repository', () => ({ listSocialLinks: vi.fn() }))
vi.mock('../../server/services/promo-qr-stats.service', () => ({ loadPromoQrStats: async () => null }))
vi.mock('../../server/repositories/setting.repository', () => ({ findSettingByKey: db.findSettingByKey }))
vi.mock('../../server/repositories/promo-qr.repository', () => ({
  countPromoQrs: db.countPromoQrs,
  createPromoQr: db.createPromoQr,
  findPromoQrByCode: vi.fn(),
  findPromoQrByUuid: vi.fn(),
  findPromoQrGiveawayVouchers: db.findPromoQrGiveawayVouchers,
  listPromoQrVoucherChoices: db.listPromoQrVoucherChoices,
  listPromoQrs: db.listPromoQrs,
  updatePromoQr: vi.fn(),
  updatePromoQrImagePath: vi.fn(),
  updatePromoQrStatus: vi.fn(),
}))
vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://jry.test', supabaseUrl: 'https://db.test' } }))

const { createAdminPromoQr, getAdminPromoQrs } = await import('../../server/services/promo-qr.service')

type Client = Parameters<typeof getAdminPromoQrs>[0]
const client = {} as Client
const event = {} as H3Event

const shop = { id: 1, uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', code: 'SURF10', name: 'Summer 10', discount_type: 'percent' as const, discount_value: 10, status: 'active', owner_profile_id: null }
const second = { ...shop, id: 5, uuid: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', code: 'SURF30', name: 'Summer 30', discount_value: 30 }
const feedbackTemplate = { ...shop, id: 2, uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', code: 'THANKS10', name: 'Thank you 10' }
const feedbackCode = { ...shop, id: 3, uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', code: 'JRY-AB12CD', name: 'Feedback · JRY-R-1001 (from THANKS10)', owner_profile_id: 44 }
const oldFeedbackCode = { ...feedbackCode, id: 6, uuid: 'ffffffff-ffff-4fff-8fff-ffffffffffff', code: 'JRY-OLD111', owner_profile_id: null }
const prizeCode = { ...shop, id: 4, uuid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', code: 'JRY-EF34GH', name: 'Giveaway · Summer 10', owner_profile_id: 45 }
const all = [shop, second, feedbackTemplate, feedbackCode, oldFeedbackCode, prizeCode]

const input = promoQrInputSchema.parse({
  name: 'Summer promo',
  headline: 'Summer sale',
  highlights: [],
  theme: 'clean',
  accentColor: '#12201a',
  textAlign: 'center',
  buttonShape: 'pill',
  showSocialLinks: false,
})

function savedRow(voucher: typeof shop | null) {
  return {
    uuid: '99999999-9999-4999-8999-999999999999',
    code: 'jry-k7m2p9xq4n',
    name: input.name,
    badge: null,
    headline: input.headline,
    message: null,
    highlights: [],
    image_storage_path: null,
    button_label: null,
    button_url: null,
    theme: 'clean',
    accent_color: '#12201a',
    text_align: 'center',
    button_shape: 'pill',
    show_social_links: false,
    is_active: true,
    disabled_at: null,
    created_at: null,
    updated_at: null,
    voucher,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  db.countPromoQrs.mockResolvedValue(0)
  db.createPromoQr.mockResolvedValue(savedRow(shop))
  db.listPromoQrs.mockResolvedValue({ rows: [], scratchReady: true, giveawayReady: true })
  db.listPromoQrVoucherChoices.mockResolvedValue([shop, second, feedbackTemplate, oldFeedbackCode])
  db.findPromoQrGiveawayVouchers.mockImplementation(async (_client: unknown, uuids: string[]) =>
    all.filter(voucher => uuids.includes(voucher.uuid)))
  db.findSettingByKey.mockResolvedValue({ value: { enabled: true, voucherUuid: feedbackTemplate.uuid } })
})

describe('vouchers a promotion QR may use', () => {
  it('tells feedback vouchers and personal codes apart from shop vouchers', () => {
    expect(promoQrVoucherBlockReason(shop, feedbackTemplate.uuid)).toBeNull()
    expect(promoQrVoucherBlockReason(shop, null)).toBeNull()
    expect(promoQrVoucherBlockReason(feedbackTemplate, feedbackTemplate.uuid.toUpperCase())).toBe(PROMO_QR_FEEDBACK_VOUCHER_MESSAGE)
    // The same voucher is free again once another one is chosen for feedback.
    expect(promoQrVoucherBlockReason(feedbackTemplate, shop.uuid)).toBeNull()
    expect(promoQrVoucherBlockReason(feedbackCode, null)).toBe(PROMO_QR_FEEDBACK_VOUCHER_MESSAGE)
    expect(promoQrVoucherBlockReason(oldFeedbackCode, null)).toBe(PROMO_QR_FEEDBACK_VOUCHER_MESSAGE)
    expect(promoQrVoucherBlockReason(prizeCode, null)).toBe(PROMO_QR_PERSONAL_VOUCHER_MESSAGE)
    expect(promoQrVoucherBlockReason({ ...shop, owner_profile_id: 9 }, null)).toBe(PROMO_QR_PERSONAL_VOUCHER_MESSAGE)
  })

  it('lists only shop vouchers for the admin to choose from', async () => {
    const list = await getAdminPromoQrs(client)
    expect(list.vouchers.map(voucher => voucher.code)).toEqual(['SURF10', 'SURF30'])
    expect(list.vouchers[0]).toEqual({
      uuid: shop.uuid,
      code: 'SURF10',
      name: 'Summer 10',
      discountType: 'percent',
      discountValue: 10,
      label: expect.any(String),
    })
    expect(list.vouchers[0]).not.toHaveProperty('id')
    expect(list.vouchers[0]).not.toHaveProperty('owner_profile_id')
  })

  it('lists the old feedback voucher again when no voucher is set for feedback', async () => {
    db.findSettingByKey.mockResolvedValue(null)
    const list = await getAdminPromoQrs(client)
    expect(list.vouchers.map(voucher => voucher.code)).toEqual(['SURF10', 'SURF30', 'THANKS10'])
  })

  it('saves a promotion with a shop voucher', async () => {
    const saved = await createAdminPromoQr(event, client, { ...input, voucherUuid: shop.uuid })
    expect(saved.voucher?.code).toBe('SURF10')
    expect(db.createPromoQr.mock.calls[0]?.[2]).toMatchObject({ voucherId: 1, giveawayPool: [] })
  })

  it('refuses a feedback voucher as the single voucher', async () => {
    for (const voucher of [feedbackTemplate, feedbackCode, oldFeedbackCode]) {
      await expect(createAdminPromoQr(event, client, { ...input, voucherUuid: voucher.uuid }))
        .rejects.toMatchObject({ statusCode: 422, message: PROMO_QR_FEEDBACK_VOUCHER_MESSAGE })
    }
    await expect(createAdminPromoQr(event, client, { ...input, voucherUuid: prizeCode.uuid }))
      .rejects.toMatchObject({ statusCode: 422, message: PROMO_QR_PERSONAL_VOUCHER_MESSAGE })
    expect(db.createPromoQr).not.toHaveBeenCalled()
  })

  it('refuses a feedback voucher inside a random giveaway', async () => {
    const giveaway = (uuid: string) => ({
      ...input,
      giveawayVouchers: [
        { voucherUuid: shop.uuid, chancePercent: 60 },
        { voucherUuid: uuid, chancePercent: 40 },
      ],
    })
    await expect(createAdminPromoQr(event, client, giveaway(feedbackTemplate.uuid)))
      .rejects.toMatchObject({ statusCode: 422, message: PROMO_QR_FEEDBACK_VOUCHER_MESSAGE })
    await expect(createAdminPromoQr(event, client, giveaway(feedbackCode.uuid)))
      .rejects.toMatchObject({ statusCode: 422, message: PROMO_QR_FEEDBACK_VOUCHER_MESSAGE })
    expect(db.createPromoQr).not.toHaveBeenCalled()

    await createAdminPromoQr(event, client, giveaway(second.uuid))
    expect(db.createPromoQr.mock.calls[0]?.[2]).toMatchObject({
      voucherId: null,
      giveawayPool: [
        { voucherUuid: shop.uuid, chancePercent: 60 },
        { voucherUuid: second.uuid, chancePercent: 40 },
      ],
    })
  })
})
