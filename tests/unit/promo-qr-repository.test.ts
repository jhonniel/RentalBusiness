import { describe, expect, it } from 'vitest'
import type { PromoQrContent } from '../../server/repositories/promo-qr.repository'
import {
  PROMO_QR_GIVEAWAY_SETUP_MESSAGE,
  PROMO_QR_WIFI_SETUP_MESSAGE,
  createPromoQr,
  findPromoQrByCode,
  listPromoQrs,
} from '../../server/repositories/promo-qr.repository'

type Client = Parameters<typeof listPromoQrs>[0]

const WIFI_COLUMNS = ['wifi_ssid', 'wifi_password', 'wifi_security']
const VOUCHER_LOGO_COLUMN = ['voucher_logo_storage_path', 'voucher_label']
const GIVEAWAY_COLUMNS = ['giveaway_pool', 'giveaway_required_link_uuids']

/**
 * A stand-in database that only knows some columns. Asking for any other column, to read or to
 * write, answers "column does not exist", the way Supabase does before a newer SQL file is pasted.
 */
function fakeClient(missing: string[]) {
  const attempts: Array<{ written: Record<string, unknown> | null, select: string }> = []
  const client = {
    from() {
      let written: Record<string, unknown> | null = null
      let select = ''
      const answer = () => {
        attempts.push({ written, select })
        const unknown = missing.some(column => select.includes(column) || (written !== null && column in written))
        return unknown
          ? { data: null, error: { code: '42703' } }
          : { data: written ? { uuid: 'saved', ...written } : [], error: null }
      }
      const builder: Record<string, unknown> = {
        insert(values: Record<string, unknown>) {
          written = values
          return builder
        },
        select(columns: string) {
          select = columns
          return builder
        },
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve(answer()).then(resolve)
        },
      }
      for (const method of ['order', 'limit', 'eq', 'single', 'maybeSingle']) {
        builder[method] = () => builder
      }
      return builder
    },
  }
  return { client: client as unknown as Client, attempts }
}

const content: PromoQrContent = {
  name: 'Summer promo',
  badge: null,
  headline: 'Summer sale',
  message: null,
  highlights: [],
  buttonLabel: null,
  buttonUrl: null,
  voucherLabel: null,
  voucherId: null,
  scratchVoucher: false,
  giveawayPool: [],
  giveawayRequiredLinkUuids: [],
  wifiSsid: null,
  wifiPassword: null,
  wifiSecurity: 'wpa',
  theme: 'clean',
  accentColor: '#12201a',
  textAlign: 'center',
  buttonShape: 'pill',
  showSocialLinks: false,
}
const withWifi: PromoQrContent = { ...content, wifiSsid: 'JRY Guest', wifiPassword: 'surfsup2026' }

describe('promotion QR codes before the Join Wi-Fi SQL is pasted', () => {
  it('still lists promotions, and says Wi-Fi is not ready', async () => {
    const { client, attempts } = fakeClient([...VOUCHER_LOGO_COLUMN, ...WIFI_COLUMNS])
    expect(await listPromoQrs(client)).toEqual({
      rows: [],
      scratchReady: true,
      giveawayReady: true,
      wifiReady: false,
      voucherLogoReady: false,
      commissionerReady: false,
    })
    expect(attempts).toHaveLength(4)
    expect(attempts[3]?.select).not.toContain('wifi_')
    expect(attempts[3]?.select).toContain('giveaway_pool')
  })

  it('still opens the public promotion page', async () => {
    const { client } = fakeClient([...VOUCHER_LOGO_COLUMN, ...WIFI_COLUMNS])
    await expect(findPromoQrByCode(client, 'jry-k7m2p9xq4n')).resolves.toBeDefined()
  })

  it('still saves a promotion that has no Wi-Fi', async () => {
    const { client, attempts } = fakeClient([...VOUCHER_LOGO_COLUMN, ...WIFI_COLUMNS])
    const saved = await createPromoQr(client, 'jry-k7m2p9xq4n', content)
    expect(saved).toMatchObject({ code: 'jry-k7m2p9xq4n', name: 'Summer promo', giveaway_pool: [] })
    expect(saved).not.toHaveProperty('wifi_ssid')
    expect(attempts).toHaveLength(4)
  })

  it('refuses to save Wi-Fi it cannot store, and names the SQL file', async () => {
    const { client, attempts } = fakeClient([...VOUCHER_LOGO_COLUMN, ...WIFI_COLUMNS])
    await expect(createPromoQr(client, 'jry-k7m2p9xq4n', withWifi)).rejects.toMatchObject({
      statusCode: 409,
      message: PROMO_QR_WIFI_SETUP_MESSAGE,
    })
    expect(PROMO_QR_WIFI_SETUP_MESSAGE).toContain('20261208140000_promo_qr_wifi.sql')
    // Full select fails, voucher logo select fails, then Wi-Fi select fails with the Wi-Fi the admin asked for.
    expect(attempts).toHaveLength(3)
  })

  it('lists with Wi-Fi ready when only the voucher logo SQL is missing', async () => {
    const { client, attempts } = fakeClient(VOUCHER_LOGO_COLUMN)
    expect(await listPromoQrs(client)).toMatchObject({
      scratchReady: true,
      giveawayReady: true,
      wifiReady: true,
      voucherLogoReady: false,
      commissionerReady: false,
    })
    expect(attempts).toHaveLength(3)
    expect(attempts[2]?.select).toContain('wifi_')
    expect(attempts[2]?.select).not.toContain('voucher_logo_storage_path')
  })
})

describe('promotion QR codes once every SQL file is pasted', () => {
  it('reads and writes the Wi-Fi columns in one go', async () => {
    const { client, attempts } = fakeClient([])
    expect(await listPromoQrs(client)).toMatchObject({
      scratchReady: true,
      giveawayReady: true,
      wifiReady: true,
      voucherLogoReady: true,
    })
    const saved = await createPromoQr(client, 'jry-k7m2p9xq4n', withWifi)
    expect(saved).toMatchObject({ wifi_ssid: 'JRY Guest', wifi_password: 'surfsup2026', wifi_security: 'wpa' })
    expect(attempts).toHaveLength(2)
  })
})

describe('promotion QR codes on an older database', () => {
  it('keeps the earlier setup messages', async () => {
    const { client } = fakeClient([...VOUCHER_LOGO_COLUMN, ...WIFI_COLUMNS, ...GIVEAWAY_COLUMNS])
    expect(await listPromoQrs(client)).toMatchObject({
      scratchReady: true,
      giveawayReady: false,
      wifiReady: false,
      voucherLogoReady: false,
    })
    await expect(createPromoQr(client, 'jry-k7m2p9xq4n', {
      ...content,
      giveawayPool: [{ voucherUuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', chancePercent: 100 }],
    })).rejects.toMatchObject({ statusCode: 409, message: PROMO_QR_GIVEAWAY_SETUP_MESSAGE })
    await expect(createPromoQr(client, 'jry-k7m2p9xq4n', content)).resolves.toMatchObject({ name: 'Summer promo' })
  })
})
