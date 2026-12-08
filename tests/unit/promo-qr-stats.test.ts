import { beforeEach, describe, expect, it, vi } from 'vitest'
import { promoQrVisitorKey } from '../../server/utils/promo-qr-visitor'

// The database layer is replaced, so these tests cover the visit and tracking rules only.
const db = vi.hoisted(() => ({
  findPromoQrVisitTarget: vi.fn(),
  insertPromoQrVisit: vi.fn(),
  loadPromoQrVisitStats: vi.fn(),
  loadPromoQrDrawStats: vi.fn(),
}))

vi.mock('../../server/utils/supabase', () => ({ getSupabaseAdminClient: () => ({}) }))
vi.mock('../../server/repositories/promo-qr-stats.repository', () => db)

const { loadPromoQrStats, recordPromoQrVisit } = await import('../../server/services/promo-qr-stats.service')

type Client = Parameters<typeof loadPromoQrStats>[0]
const client = {} as Client

const code = 'jry-k7m2p9xq4n'
const promoUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const visitorId = '11111111-1111-4111-8111-111111111111'
const otherVisitorId = '22222222-2222-4222-8222-222222222222'
const voucherUuid = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

beforeEach(() => {
  vi.clearAllMocks()
  db.findPromoQrVisitTarget.mockResolvedValue({ id: 7, uuid: promoUuid, is_active: true })
  db.insertPromoQrVisit.mockResolvedValue(true)
  db.loadPromoQrVisitStats.mockResolvedValue([{ promo_qr_uuid: promoUuid, visits: 12, visitors: 9 }])
  db.loadPromoQrDrawStats.mockResolvedValue([{ promo_qr_uuid: promoUuid, voucher_uuid: voucherUuid, given: 5 }])
})

describe('promotion QR visits', () => {
  it('records a visit under a hash of the visitor, for today in Manila', async () => {
    await expect(recordPromoQrVisit(code.toUpperCase(), visitorId)).resolves.toEqual({ ok: true })
    expect(db.findPromoQrVisitTarget).toHaveBeenCalledWith(expect.anything(), code)
    const saved = db.insertPromoQrVisit.mock.calls[0]?.[1]
    expect(saved.promoQrId).toBe(7)
    expect(saved.visitDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(saved.visitorKey).toMatch(/^[0-9a-f]{64}$/)
    expect(saved.visitorKey).not.toContain(visitorId)
    expect(JSON.stringify(saved)).not.toContain(visitorId)
  })

  it('gives the same answer for a repeat visit, so nothing about earlier visits leaks', async () => {
    db.insertPromoQrVisit.mockResolvedValue(false)
    await expect(recordPromoQrVisit(code, visitorId)).resolves.toEqual({ ok: true })
  })

  it('tells visitors and promotions apart', () => {
    const key = promoQrVisitorKey(promoUuid, visitorId)
    expect(promoQrVisitorKey(promoUuid.toUpperCase(), ` ${visitorId.toUpperCase()} `)).toBe(key)
    expect(promoQrVisitorKey(promoUuid, otherVisitorId)).not.toBe(key)
    // The same browser on another promotion gets another key, so visits cannot be linked across promotions.
    expect(promoQrVisitorKey(voucherUuid, visitorId)).not.toBe(key)
  })

  it('does not count a disabled promotion', async () => {
    db.findPromoQrVisitTarget.mockResolvedValue({ id: 7, uuid: promoUuid, is_active: false })
    await expect(recordPromoQrVisit(code, visitorId)).resolves.toEqual({ ok: true })
    expect(db.insertPromoQrVisit).not.toHaveBeenCalled()
  })

  it('answers 404 for a code that does not exist', async () => {
    db.findPromoQrVisitTarget.mockResolvedValue(null)
    await expect(recordPromoQrVisit(code, visitorId)).rejects.toMatchObject({ statusCode: 404 })
    expect(db.insertPromoQrVisit).not.toHaveBeenCalled()
  })
})

describe('promotion QR tracking numbers', () => {
  it('loads visits and vouchers given for every promotion in two calls', async () => {
    const stats = await loadPromoQrStats(client)
    expect(stats?.get(promoUuid)).toEqual({ visits: 12, visitors: 9, given: { [voucherUuid]: 5 } })
    expect(db.loadPromoQrVisitStats).toHaveBeenCalledTimes(1)
    expect(db.loadPromoQrDrawStats).toHaveBeenCalledTimes(1)
  })

  it('reports not ready until the tracking SQL is applied', async () => {
    db.loadPromoQrVisitStats.mockResolvedValue(null)
    await expect(loadPromoQrStats(client)).resolves.toBeNull()
    db.loadPromoQrVisitStats.mockResolvedValue([])
    db.loadPromoQrDrawStats.mockResolvedValue(null)
    await expect(loadPromoQrStats(client)).resolves.toBeNull()
  })
})
