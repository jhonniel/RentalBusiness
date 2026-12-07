import { beforeEach, describe, expect, it, vi } from 'vitest'

// The database layer is replaced, so these tests cover the giveaway rules only.
const db = vi.hoisted(() => ({
  findPromoQrGiveawayByCode: vi.fn(),
  findPromoQrDrawVoucher: vi.fn(),
  insertPromoQrDraw: vi.fn(),
  findPromoQrGiveawayVouchers: vi.fn(),
  listSocialLinks: vi.fn(),
}))

vi.mock('../../server/utils/supabase', () => ({ getSupabaseAdminClient: () => ({}) }))
vi.mock('../../server/repositories/promo-qr-draw.repository', () => ({
  findPromoQrGiveawayByCode: db.findPromoQrGiveawayByCode,
  findPromoQrDrawVoucher: db.findPromoQrDrawVoucher,
  insertPromoQrDraw: db.insertPromoQrDraw,
}))
vi.mock('../../server/repositories/promo-qr.repository', () => ({
  findPromoQrGiveawayVouchers: db.findPromoQrGiveawayVouchers,
}))
vi.mock('../../server/repositories/social-link.repository', () => ({
  listSocialLinks: db.listSocialLinks,
}))

const { drawPromoQrGiveaway, getPromoQrGiveawayState } = await import('../../server/services/promo-qr-giveaway.service')

const code = 'jry-k7m2p9xq4n'
const visitorId = '11111111-1111-4111-8111-111111111111'
const otherVisitorId = '22222222-2222-4222-8222-222222222222'
const facebook = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const instagram = 'ffffffff-ffff-4fff-8fff-ffffffffffff'

const small = { id: 11, uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', code: 'SMALL5', name: 'Small prize', discount_type: 'percent' as const, discount_value: 5, status: 'active' }
const big = { id: 12, uuid: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', code: 'BIG500', name: 'Big prize', discount_type: 'fixed' as const, discount_value: 500, status: 'active' }

function promo(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    code,
    is_active: true,
    giveaway_pool: [
      { voucherUuid: small.uuid, chancePercent: 90 },
      { voucherUuid: big.uuid, chancePercent: 10 },
    ],
    giveaway_required_link_uuids: [],
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  db.findPromoQrGiveawayByCode.mockResolvedValue(promo())
  db.findPromoQrDrawVoucher.mockResolvedValue(null)
  db.insertPromoQrDraw.mockResolvedValue(true)
  db.findPromoQrGiveawayVouchers.mockResolvedValue([small, big])
  db.listSocialLinks.mockResolvedValue([{ uuid: facebook }, { uuid: instagram }])
})

describe('promotion QR giveaway draw', () => {
  it('gives a voucher from the giveaway and records it', async () => {
    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
    expect(result.status).toBe('drawn')
    expect([small.code, big.code]).toContain(result.voucher?.code)
    expect(db.insertPromoQrDraw).toHaveBeenCalledTimes(1)
    const saved = db.insertPromoQrDraw.mock.calls[0]![1]
    expect(saved.promoQrId).toBe(7)
    expect([small.id, big.id]).toContain(saved.voucherId)
    // The visitor id is stored as a hash, and internal ids never reach the visitor.
    expect(saved.visitorKey).toMatch(/^[0-9a-f]{64}$/)
    expect(saved.visitorKey).not.toContain(visitorId)
    expect(result.voucher).not.toHaveProperty('id')
  })

  it('gives the same voucher back to a visitor who already has one', async () => {
    db.findPromoQrDrawVoucher.mockResolvedValue(big)
    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
    expect(result).toMatchObject({ status: 'drawn', voucher: { code: 'BIG500' } })
    expect(db.insertPromoQrDraw).not.toHaveBeenCalled()
    expect(await getPromoQrGiveawayState(code, visitorId)).toMatchObject({ status: 'drawn', voucher: { code: 'BIG500' } })
  })

  it('keeps one voucher per visitor per promotion', async () => {
    await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
    await drawPromoQrGiveaway(code, { visitorId: visitorId.toUpperCase(), openedLinkUuids: [] })
    await drawPromoQrGiveaway(code, { visitorId: otherVisitorId, openedLinkUuids: [] })
    const keys = db.insertPromoQrDraw.mock.calls.map(call => call[1].visitorKey)
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('does not draw before the visitor asks, only reports', async () => {
    expect(await getPromoQrGiveawayState(code, visitorId)).toEqual({ status: 'none', voucher: null })
    expect(db.insertPromoQrDraw).not.toHaveBeenCalled()
  })

  it('needs every required social button opened first', async () => {
    db.findPromoQrGiveawayByCode.mockResolvedValue(promo({ giveaway_required_link_uuids: [facebook, instagram] }))
    await expect(drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] }))
      .rejects.toMatchObject({ statusCode: 400 })
    await expect(drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [facebook] }))
      .rejects.toMatchObject({ statusCode: 400 })
    expect(db.insertPromoQrDraw).not.toHaveBeenCalled()

    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [instagram, facebook] })
    expect(result.status).toBe('drawn')
  })

  it('does not ask for a button that is no longer shown on Social Media', async () => {
    db.findPromoQrGiveawayByCode.mockResolvedValue(promo({ giveaway_required_link_uuids: [facebook, instagram] }))
    db.listSocialLinks.mockResolvedValue([{ uuid: facebook }])
    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [facebook] })
    expect(result.status).toBe('drawn')
  })

  it('skips vouchers that cannot be handed out', async () => {
    db.findPromoQrGiveawayVouchers.mockResolvedValue([{ ...small, status: 'disabled' }, big])
    for (let index = 0; index < 20; index += 1) {
      const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
      expect(result.voucher?.code).toBe('BIG500')
    }
  })

  it('says so when nothing can be handed out', async () => {
    db.findPromoQrGiveawayVouchers.mockResolvedValue([
      { ...small, max_redemptions: 3, redeemed_count: 3 },
      { ...big, ends_on: '2000-01-01' },
    ])
    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
    expect(result).toMatchObject({ status: 'unavailable', voucher: null })
    expect(db.insertPromoQrDraw).not.toHaveBeenCalled()
  })

  it('stops showing a voucher the admin has disabled since', async () => {
    db.findPromoQrDrawVoucher.mockResolvedValue({ ...small, status: 'disabled' })
    expect(await getPromoQrGiveawayState(code, visitorId)).toMatchObject({ status: 'unavailable', voucher: null })
  })

  it('lets the first of two simultaneous requests decide', async () => {
    db.insertPromoQrDraw.mockResolvedValue(false)
    db.findPromoQrDrawVoucher.mockResolvedValueOnce(null).mockResolvedValueOnce(small)
    const result = await drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })
    expect(result).toMatchObject({ status: 'drawn', voucher: { code: 'SMALL5' } })
  })

  it('answers 404 for an unknown code or a promotion without a giveaway, and 410 once disabled', async () => {
    db.findPromoQrGiveawayByCode.mockResolvedValue(null)
    await expect(drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })).rejects.toMatchObject({ statusCode: 404 })

    db.findPromoQrGiveawayByCode.mockResolvedValue(promo({ giveaway_pool: [] }))
    await expect(getPromoQrGiveawayState(code, visitorId)).rejects.toMatchObject({ statusCode: 404 })

    db.findPromoQrGiveawayByCode.mockResolvedValue(promo({ is_active: false }))
    await expect(drawPromoQrGiveaway(code, { visitorId, openedLinkUuids: [] })).rejects.toMatchObject({ statusCode: 410 })
    expect(db.insertPromoQrDraw).not.toHaveBeenCalled()
  })
})
