import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isSafeRedirectPath } from '../../utils/auth'
import { chatGuidedCreatedReply } from '../../utils/chat-booking'
import { toCsv } from '../../utils/csv'
import { loggedErrorText } from '../../utils/errors'
import { isSandboxCheckoutEnabled } from '../../utils/payment'
import {
  isBodyTooLarge,
  isCrossSiteRequest,
  isServerToServerApiPath,
  loggablePath,
  MAX_JSON_BODY_BYTES,
  safeRequestId,
  sanitizeSearchTerm,
} from '../../utils/request-security'
import { serializeJsonLd } from '../../utils/seo'
import { assertRateLimit } from '../../server/utils/rate-limit'
import { readPublicMemoryCache, writePublicMemoryCache, clearPublicMemoryCache } from '../../server/utils/public-cache'
import { signPaymentPayload, verifyPaymentSignature } from '../../server/utils/payment-signature'

describe('security hardening', () => {
  it('keeps sandbox checkout off unless local development turns it on', () => {
    expect(isSandboxCheckoutEnabled({})).toBe(false)
    expect(isSandboxCheckoutEnabled({ PAYMENT_SANDBOX_ENABLED: 'true', NODE_ENV: 'production' })).toBe(false)
    expect(isSandboxCheckoutEnabled({ PAYMENT_SANDBOX_ENABLED: 'true', VERCEL: '1' })).toBe(false)
    expect(isSandboxCheckoutEnabled({ PAYMENT_SANDBOX_ENABLED: 'true', NODE_ENV: 'development' })).toBe(true)
  })

  it('accepts only same-site redirect paths', () => {
    expect(isSafeRedirectPath('/rentals/new?product=starlink-mini')).toBe(true)
    expect(isSafeRedirectPath('//example.com')).toBe(false)
    expect(isSafeRedirectPath('/\\example.com')).toBe(false)
    expect(isSafeRedirectPath('/\t/example.com')).toBe(false)
    expect(isSafeRedirectPath('https://example.com')).toBe(false)
  })

  it('rejects writes sent from another site', () => {
    const hosts = ['jryrentals.online']
    expect(isCrossSiteRequest({ origin: 'https://jryrentals.online', hosts })).toBe(false)
    expect(isCrossSiteRequest({ origin: 'https://example.com', hosts })).toBe(true)
    expect(isCrossSiteRequest({ origin: 'null', hosts })).toBe(true)
    expect(isCrossSiteRequest({ fetchSite: 'cross-site', hosts })).toBe(true)
    expect(isCrossSiteRequest({ hosts })).toBe(false)
    expect(isServerToServerApiPath('/api/cron/daily')).toBe(true)
    expect(isServerToServerApiPath('/api/rentals')).toBe(false)
  })

  it('limits request body size and request ids', () => {
    expect(isBodyTooLarge(String(MAX_JSON_BODY_BYTES + 1), 'application/json')).toBe(true)
    expect(isBodyTooLarge(String(MAX_JSON_BODY_BYTES + 1), 'multipart/form-data; boundary=x')).toBe(false)
    expect(isBodyTooLarge(undefined, 'application/json')).toBe(false)
    expect(safeRequestId('abc-123')).toBe('abc-123')
    expect(safeRequestId('a'.repeat(100))).toBeNull()
    expect(safeRequestId('<script>')).toBeNull()
  })

  it('keeps tokens out of logs', () => {
    expect(loggablePath('/api/waivers/invites/abc?token=secret')).toBe('/api/waivers/invites/abc')
    expect(loggedErrorText(new Error('failed /confirm?token_hash=secret&type=signup'))).not.toContain('secret')
  })

  it('neutralizes spreadsheet formulas in CSV exports', () => {
    const csv = toCsv(['Name', 'Amount'], [['=SUM(A1)', -25], ['+cmd', '-12.50'], ['Juan', 10]])
    expect(csv).toContain('\'=SUM(A1),-25')
    expect(csv).toContain('\'+cmd,-12.50')
    expect(csv).toContain('Juan,10')
  })

  it('cleans search terms and escapes embedded JSON', () => {
    expect(sanitizeSearchTerm('star,link(mini)')).toBe('starlinkmini')
    expect(serializeJsonLd({ text: '</script>' })).not.toContain('<')
  })

  it('rejects malformed webhook signatures', () => {
    const signature = signPaymentPayload('secret', '{}')
    expect(verifyPaymentSignature('secret', '{}', `sha256=${signature}`)).toBe(true)
    expect(verifyPaymentSignature('secret', '{}', `${signature}zz`)).toBe(false)
  })

  it('bounds rate limits and the public cache', () => {
    assertRateLimit('security-test', 1, 1_000)
    expect(() => assertRateLimit('security-test', 1, 1_000)).toThrow()
    clearPublicMemoryCache()
    for (let index = 0; index <= 500; index += 1) {
      writePublicMemoryCache(`key-${index}`, index)
    }
    expect(readPublicMemoryCache('key-0')).toBeNull()
    expect(readPublicMemoryCache('key-500')).toBe(500)
    clearPublicMemoryCache()
  })

  it('tells an existing customer their waiver link was emailed', () => {
    const reply = chatGuidedCreatedReply({
      code: 'JRY-20261228-12345',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-29',
      endsOn: '2026-12-30',
      pickupTime: '09:00',
      waiverUrl: null,
      waiverEmailedOnly: true,
      emailSent: true,
      loginEmailSent: true,
      loginKind: 'magic_link',
      email: 'guest@example.com',
    })
    expect(reply).toContain('I emailed it to guest@example.com')
  })

  it('removes direct customer writes in the hardening migration', () => {
    const sql = readFileSync(resolve(process.cwd(), 'supabase/migrations/20261228160000_security_hardening.sql'), 'utf8')
    expect(sql).toContain('revoke insert, update, delete, truncate on public.rental_requests from anon, authenticated')
    expect(sql).toContain('revoke all on function public.write_audit_log')
    expect(sql).toContain('revoke all on function public.sync_rental_request_totals(bigint) from public, anon, authenticated')
    expect(sql).toContain('drop policy if exists private_documents_own_or_admin_write on storage.objects')
  })
})
