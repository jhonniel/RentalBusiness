import { describe, expect, it } from 'vitest'
import {
  chatAskEmailReply,
  chatBookingSignInActions,
  chatRentalHandoffActions,
  chatRentalHandoffReply,
  chatRentalStepPaths,
  extractEmailFromText,
  extractRentalCodeFromText,
  parseChatBookingHandoffIntent,
  resolveChatCredentialsEmail,
} from '../../utils/chat-booking'
import type { PublicRental } from '../../types/rental'

function rental(overrides: Partial<PublicRental> = {}): PublicRental {
  return {
    uuid: '11111111-1111-4111-8111-111111111111',
    code: 'JRY-20261203-12345',
    status: 'draft',
    startsOn: '2026-12-10',
    endsOn: '2026-12-12',
    pickupTime: '09:00',
    pickupAt: '2026-12-10T01:00:00.000Z',
    returnAt: '2026-12-12T01:00:00.000Z',
    subtotal: 3000,
    depositAmount: 500,
    discountAmount: 0,
    taxAmount: 0,
    totalAmount: 3000,
    notes: null,
    voucher: null,
    items: [{
      uuid: '22222222-2222-4222-8222-222222222222',
      quantity: 1,
      dailyPrice: 1500,
      lineTotal: 3000,
      product: {
        uuid: '33333333-3333-4333-8333-333333333333',
        slug: 'starlink-mini',
        name: 'Starlink Mini',
        sku: 'SL-MINI',
        depositAmount: 500,
        lateFee: 300,
        replacementValue: null,
      },
    }],
    addons: [],
    waiver: null,
    identity: null,
    payments: [],
    receipts: [],
    customer: null,
    createdAt: '2026-12-03T00:00:00.000Z',
    ...overrides,
  }
}

describe('chat booking handoff', () => {
  it('detects create and next-step intents plus booking codes', () => {
    expect(parseChatBookingHandoffIntent('book this').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('confirm the booking').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('send my waiver link').kind).toBe('next_steps')
    expect(parseChatBookingHandoffIntent('Send payment link').wantsPay).toBe(true)
    expect(extractRentalCodeFromText('open JRY-20261203-12345 please')).toBe('JRY-20261203-12345')
    expect(parseChatBookingHandoffIntent('Is Starlink free tomorrow?').kind).toBe('none')
  })

  it('builds next-step paths and a primary action without internal ids', () => {
    const draft = rental()
    expect(chatRentalStepPaths(draft)).toEqual({
      waiver: '/rentals/JRY-20261203-12345/waiver',
      verify: '/rentals/JRY-20261203-12345/verify',
      pay: '/rentals/JRY-20261203-12345/pay',
      hub: '/rentals/JRY-20261203-12345',
    })
    expect(chatRentalHandoffActions(draft)).toEqual([{
      kind: 'view',
      label: 'Sign waiver',
      to: '/rentals/JRY-20261203-12345/waiver',
    }])
    expect(chatRentalHandoffReply(draft, { justCreated: true })).toContain('JRY-20261203-12345')
    expect(chatRentalHandoffReply(draft, { justCreated: true })).toContain('/rentals/JRY-20261203-12345/waiver')
    expect(chatRentalHandoffReply(draft, { justCreated: true })).not.toContain(draft.uuid)

    const withWaiver = rental({
      waiver: {
        uuid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        signerName: 'Test User',
        signerEmail: null,
        signerPhone: null,
        acceptedAt: '2026-12-03T00:00:00.000Z',
        privacyPolicyVersion: null,
        termsVersion: null,
        version: {
          uuid: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          version: 'v1',
          title: 'Equipment Rental Agreement',
          body: 'Terms',
        },
      },
    })
    expect(chatRentalHandoffActions(withWaiver)[0]?.to).toBe('/rentals/JRY-20261203-12345/verify')
  })

  it('offers sign-in actions when guests try to finish in chat', () => {
    expect(chatBookingSignInActions('/rentals/new?product=starlink-mini').map(action => action.to)).toEqual([
      '/login',
      '/register',
      '/rentals/new?product=starlink-mini',
    ])
  })

  it('asks for and resolves the credentials email before create', () => {
    expect(extractEmailFromText('send to Ada.Lovelace@Example.com please')).toBe('ada.lovelace@example.com')
    expect(chatAskEmailReply('you@jryrentals.com')).toContain('you@jryrentals.com')
    expect(chatAskEmailReply(null)).toContain('kit login credentials')
    expect(resolveChatCredentialsEmail({
      lastMessage: 'you@jryrentals.com',
      conversation: 'book this\nyou@jryrentals.com',
      accountEmail: 'account@jryrentals.com',
    })).toBe('you@jryrentals.com')
    expect(resolveChatCredentialsEmail({
      lastMessage: 'use that email',
      conversation: 'book this',
      accountEmail: 'account@jryrentals.com',
    })).toBe('account@jryrentals.com')
    expect(resolveChatCredentialsEmail({
      lastMessage: 'book this',
      conversation: 'book this',
      accountEmail: 'account@jryrentals.com',
    })).toBeNull()
    expect(parseChatBookingHandoffIntent('you@jryrentals.com', 'book this\nyou@jryrentals.com').kind).toBe('create')
    expect(chatRentalHandoffReply(rental(), {
      justCreated: true,
      credentialsEmail: 'you@jryrentals.com',
    })).toContain('Kit login credentials will be sent to you@jryrentals.com')
  })
})
