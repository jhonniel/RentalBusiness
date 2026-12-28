import { describe, expect, it } from 'vitest'
import {
  chatAdminShopBookingActions,
  chatAdminShopConfirmReply,
  chatAdminShopCreatedReply,
  chatAskEmailReply,
  chatBookingSignInActions,
  chatFacebookHandoffLine,
  chatGuidedAskKitReply,
  chatGuidedAskNewEmailReply,
  chatGuidedAskWhatToChangeReply,
  chatGuidedAvailabilityProceedReply,
  chatGuidedConfirmActions,
  chatGuidedConfirmReply,
  chatGuidedCreatedReply,
  chatGuidedInvalidEmailReply,
  chatRentalHandoffActions,
  chatRentalHandoffReply,
  chatRentalStepPaths,
  extractAdminShopBookContact,
  extractEmailFromText,
  extractGuidedChatBookContact,
  extractGuidedGivenName,
  extractInvalidEmailAttempt,
  extractPersonNameFromText,
  extractPhoneFromText,
  extractRentalCodeFromText,
  sliceTextAfterLastChange,
  chatGuidedAskLastNameReply,
  guidedChatBookMissing,
  isAdminShopBookConversation,
  isGuidedChatBookConfirm,
  isGuidedChatBookConversation,
  isGuidedSideQuestion,
  isGuidedChatBookMemoryContinue,
  parseAdminShopBookIntent,
  parseChatBookingHandoffIntent,
  parseGuidedChangeRequest,
  parseGuidedChatBookIntent,
  resolveChatCredentialsEmail,
  wantsChangeGuidedEmail,
} from '../../utils/chat-booking'
import { FACEBOOK_URL } from '../../utils/constants'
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
    expect(parseChatBookingHandoffIntent('book for me').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('ok booked that for me').kind).toBe('create')
    expect(isGuidedChatBookConversation('ok booked that for me')).toBe(true)
    expect(parseChatBookingHandoffIntent('i want to book').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('reserve this').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('confirm the booking').kind).toBe('create')
    expect(parseChatBookingHandoffIntent('send my waiver link').kind).toBe('next_steps')
    expect(parseChatBookingHandoffIntent('finish my booking').kind).toBe('next_steps')
    expect(parseChatBookingHandoffIntent('Send payment link').wantsPay).toBe(true)
    expect(extractRentalCodeFromText('open JRY-20261203-12345 please')).toBe('JRY-20261203-12345')
    expect(parseChatBookingHandoffIntent('Is Starlink free tomorrow?').kind).toBe('none')
    expect(isAdminShopBookConversation('book for me')).toBe(false)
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
    const created = chatRentalHandoffReply(draft, { justCreated: true })
    expect(created).toContain('Booking ID: JRY-20261203-12345')
    expect(created).toContain('Waiver link to finish your booking: /rentals/JRY-20261203-12345/waiver')
    expect(created).toContain('the shop will confirm')
    expect(created).toContain(FACEBOOK_URL)
    expect(created).toContain('send your Booking ID on Facebook')
    expect(created).not.toContain(draft.uuid)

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
    expect(extractEmailFromText('Reply with the full address (for example you@gmail.com).')).toBeNull()
    expect(extractPersonNameFromText('yes book that for me')).toBeNull()
    expect(extractPersonNameFromText('my name is Ana Guest')).toEqual({ firstName: 'Ana', lastName: 'Guest' })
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

  it('detects admin shop-book intents and contact slots without treating customer book-this as shop book', () => {
    expect(isAdminShopBookConversation('book for a customer')).toBe(true)
    expect(isAdminShopBookConversation('create a booking for Juan tomorrow')).toBe(true)
    expect(isAdminShopBookConversation('book this')).toBe(false)
    expect(parseAdminShopBookIntent('book for a customer', 'book for a customer', false).kind).toBe('collect')
    expect(parseAdminShopBookIntent('book for a customer', 'Starlink Mini tomorrow\nbook for a customer', true).kind).toBe('confirm')
    expect(parseAdminShopBookIntent('yes create the booking', 'Starlink Mini tomorrow\nbook for a customer\nyes create the booking', true).kind).toBe('create')
    expect(parseAdminShopBookIntent('book this', 'book this', true).kind).toBe('none')

    expect(extractPhoneFromText('call 09171234567 please')).toBe('09171234567')
    expect(extractAdminShopBookContact('Customer is Ana Guest email ana@example.com phone 09171234567')).toEqual({
      firstName: 'Ana',
      lastName: 'Guest',
      phone: '09171234567',
      email: 'ana@example.com',
    })

    const confirm = chatAdminShopConfirmReply({
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      contact: { firstName: 'Ana', lastName: 'Guest', phone: '', email: 'ana@example.com' },
    })
    expect(confirm).toContain('Starlink Mini')
    expect(confirm).toContain('Ana Guest')
    expect(confirm).toContain('ana@example.com')

    const created = chatAdminShopCreatedReply({
      code: 'JRY-20261210-12345',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      waiverUrl: 'https://jryrentals.online/waivers/sign/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?token=secret',
      emailSent: false,
    })
    expect(created).toContain('JRY-20261210-12345')
    expect(created).toContain('/waivers/sign/')
    expect(created).not.toContain('guests.jryrentals.online')
    expect(chatAdminShopBookingActions('11111111-1111-4111-8111-111111111111')).toEqual([{
      kind: 'view',
      label: 'Open booking',
      to: '/admin/rentals/11111111-1111-4111-8111-111111111111',
    }])
  })

  it('guides guests: availability then email name phone then booking id and login email', () => {
    expect(isGuidedChatBookConversation('can u book me a starlink mini from dec 7 to 10')).toBe(true)

    const emptyContact = extractGuidedChatBookContact('can u book me a starlink mini from 2026-12-10 to 2026-12-12', null)
    expect(guidedChatBookMissing({
      contact: emptyContact,
      productSlug: 'starlink-mini',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      quantity: 1,
    })).toBe('email')

    const withEmail = extractGuidedChatBookContact('guest@example.com', null)
    expect(guidedChatBookMissing({
      contact: withEmail,
      productSlug: 'starlink-mini',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      quantity: 1,
    })).toBe('name')

    const withName = extractGuidedChatBookContact('my name is Ana Guest email guest@example.com', null)
    expect(withName.firstName).toBe('Ana')
    expect(guidedChatBookMissing({
      contact: withName,
      productSlug: 'starlink-mini',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      quantity: 1,
    })).toBe('phone')

    const ready = extractGuidedChatBookContact(
      'my name is Ana Guest email guest@example.com phone 09181234567',
      null,
    )
    expect(guidedChatBookMissing({
      contact: ready,
      productSlug: 'starlink-mini',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      quantity: 1,
    })).toBeNull()
    expect(parseGuidedChatBookIntent(
      '09181234567',
      'can u book me a starlink mini from dec 7 to 10\n09181234567',
      true,
    ).kind).toBe('confirm')
    expect(parseGuidedChatBookIntent(
      'yes, all correct',
      'can u book me a starlink mini from dec 7 to 10\nyes, all correct',
      true,
    ).kind).toBe('create')
    expect(isGuidedChatBookConfirm('ok')).toBe(true)
    expect(isGuidedChatBookConfirm('all correct')).toBe(true)
    expect(parseGuidedChangeRequest('I want to change something')).toBe('ask')
    expect(parseGuidedChangeRequest('change my email')).toBe('email')
    expect(parseGuidedChangeRequest('dates')).toBe('dates')
    expect(chatGuidedAskWhatToChangeReply()).toContain('kit, dates, email, name, or phone')

    const preview = chatGuidedConfirmReply({
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      contact: ready,
      lineTotal: 2700,
      depositAmount: 500,
      days: 3,
    })
    expect(preview).toContain('Please review your booking details')
    expect(preview).toContain('guest@example.com')
    expect(preview).toContain('Confirm details')
    expect(chatGuidedConfirmActions()).toEqual([
      { kind: 'reply', label: 'Confirm details', to: 'yes, all correct' },
      { kind: 'reply', label: 'Change something', to: 'I want to change something' },
    ])

    const avail = chatGuidedAvailabilityProceedReply({
      product: { uuid: 'u', slug: 'starlink-mini', name: 'Starlink Mini', sku: 'SL', depositAmount: 500, lateFee: 0, replacementValue: null },
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      days: 3,
      lineTotal: 2700,
      depositAmount: 500,
      canFulfill: true,
      quantity: 1,
      available: 1,
    } as never)
    expect(avail).toContain('available')
    expect(avail).toContain('deposit')
    expect(avail).toContain('reply with your email')
    expect(avail).not.toContain('one-time login')

    const created = chatGuidedCreatedReply({
      code: 'JRY-20261210-12345',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-10',
      endsOn: '2026-12-12',
      pickupTime: '09:00',
      waiverUrl: 'https://jryrentals.online/waivers/sign/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?token=secret',
      emailSent: true,
      loginEmailSent: true,
      loginKind: 'temp_password',
      email: 'guest@example.com',
    })
    expect(created).toContain('Booking ID: JRY-20261210-12345')
    expect(created).toContain('Waiver link')
    expect(created).toContain('one-time password')
    expect(created).toContain(FACEBOOK_URL)
    expect(created).toMatch(/Booking ID:[\s\S]*\n\nWaiver link/)
    expect(created.split('\n\n').length).toBeGreaterThanOrEqual(4)
    expect(chatFacebookHandoffLine('JRY-20261210-12345')).toContain('Booking ID: JRY-20261210-12345')
    expect(chatGuidedAskKitReply(['Starlink Mini'])).toContain('Starlink Mini')

    expect(extractEmailFromText('siygay@gmail..com')).toBeNull()
    expect(extractInvalidEmailAttempt('siygay@gmail..com')).toBe('siygay@gmail..com')
    expect(chatGuidedInvalidEmailReply('siygay@gmail..com')).toContain('siygay@gmail..com')
    expect(wantsChangeGuidedEmail('can i change the email?')).toBe(true)
    expect(wantsChangeGuidedEmail('change my email to welinktoany@gmail.com')).toBe(true)
    expect(extractEmailFromText(
      'siygay@gmail.com\nchange my email to welinktoany@gmail.com',
    )).toBe('welinktoany@gmail.com')
    expect(chatGuidedAskNewEmailReply()).toContain('email address you want to use')
    expect(extractPersonNameFromText('yes, all correct')).toBeNull()
    expect(extractPersonNameFromText('ok')).toBeNull()
    expect(isGuidedChatBookConversation(
      'yes, all correct',
      'Please review your booking details\nKit: Starlink Mini\nEmail: guest@example.com\nDeposit: ₱500.00',
    )).toBe(true)
    expect(isGuidedSideQuestion('where is your location')).toBe(true)
    expect(isGuidedChatBookConversation(
      'where is your location',
      'Please review your booking details\nKit: Starlink Mini\nDates: 2 Jan 2027 to 4 Jan 2027',
    )).toBe(false)
    expect(isGuidedChatBookConversation(
      'can you check a starlink mini on dec 30-1',
      'Please review your booking details\nKit: Starlink Mini\nDates: 2 Jan 2027 to 4 Jan 2027',
    )).toBe(false)
    expect(parseGuidedChangeRequest('change the name')).toBe('name')
    expect(isGuidedChatBookConversation(
      'change the name',
      'Yes — Starlink Mini is available.\nDates: 8 Dec 2026\nRental: ₱2,000.00\nDeposit: ₱500.00',
    )).toBe(true)
    expect(extractGuidedGivenName('jhan')).toBe('jhan')
    // Date wording is never a name; month and Filipino day names can be.
    expect(extractGuidedGivenName('friday')).toBeNull()
    expect(extractPersonNameFromText('a week from this friday, 2 days')).toBeNull()
    expect(extractPersonNameFromText('next week saturday')).toBeNull()
    expect(extractPersonNameFromText('April Domingo')).toEqual({ firstName: 'April', lastName: 'Domingo' })
    expect(extractPersonNameFromText('jhan')).toBeNull()
    expect(chatGuidedAskLastNameReply('jhan')).toContain('last name')
    expect(sliceTextAfterLastChange(
      'my name is Old Name\nchange the name\njhan',
      'name',
    ).trim()).toBe('jhan')
    expect(isGuidedChatBookConversation(
      'jhan',
      'Sure — what first and last name should I use?\nYes — Starlink Mini is available.\nDeposit: ₱500.00',
    )).toBe(true)
    expect(isGuidedChatBookMemoryContinue(
      'jhan',
      { productSlug: 'starlink-mini', startsOn: '2026-12-08', email: 'guest@example.com' },
      'change the name\njhan',
    )).toBe(true)
    expect(parseGuidedChatBookIntent(
      'jhan',
      'change the name\njhan',
      false,
      { forceActive: true },
    ).kind).toBe('collect')
  })
})
