import { describe, expect, it } from 'vitest'
import { chatBookHereActions, isChatPriceReply, isGuidedReviewPrompt, parseGuidedChatBookIntent } from '../../utils/chat-booking'
import type { ChatMemory } from '../../utils/chat-memory'
import { parseChatQuoteIntent } from '../../utils/chat-quote'
import {
  applyChatUnderstanding,
  chatUnderstandingNameIn,
  chatUnderstandingPrompt,
  chatUnderstandingTranscript,
  overlayChatUnderstanding,
  parseChatUnderstanding,
  reconcileChatUnderstanding,
  shouldUnderstandChat,
  type ChatUnderstanding,
} from '../../utils/chat-understanding'

const today = '2026-12-08'
const kits = [
  { slug: 'starlink-mini', name: 'Starlink Mini', hint: 'Internet; portable satellite internet' },
  { slug: 'dji-air-3', name: 'DJI Air 3', comingSoon: true },
]

function memory(overrides: Partial<ChatMemory> = {}): ChatMemory {
  return {
    productSlug: null,
    kitName: null,
    startsOn: null,
    endsOn: null,
    quantity: null,
    email: null,
    phone: null,
    firstName: null,
    lastName: null,
    rentalCode: null,
    waiverUrl: null,
    ...overrides,
  }
}

function understanding(overrides: Partial<ChatUnderstanding> = {}): ChatUnderstanding {
  return {
    intent: 'book',
    productSlug: null,
    startsOn: null,
    endsOn: null,
    days: null,
    quantity: null,
    firstName: null,
    lastName: null,
    ...overrides,
  }
}

describe('chat AI understanding: when it runs', () => {
  it('reads messages with rental or date wording, in any language', () => {
    expect(shouldUnderstandChat('pwede mag rent ug starlink ugma hangtod sabado?')).toBe(true)
    expect(shouldUnderstandChat('I need internet for a beach trip, can you set that up?')).toBe(true)
    expect(shouldUnderstandChat('pagkahuman sa pasko', 'Which pickup and return dates for Starlink Mini?')).toBe(true)
  })

  it('skips replies the guided steps already understand and plain questions', () => {
    expect(shouldUnderstandChat('yes, all correct')).toBe(false)
    expect(shouldUnderstandChat('I want to change something')).toBe(false)
    expect(shouldUnderstandChat('guest@example.com 09181234567')).toBe(false)
    expect(shouldUnderstandChat('Juan Dela Cruz', 'What is your first and last name?')).toBe(false)
    expect(shouldUnderstandChat('where are you located?')).toBe(false)
    expect(shouldUnderstandChat('how do I book?')).toBe(false)
  })
})

describe('chat AI understanding: what is sent', () => {
  it('gives the AI a calendar to look dates up in and marks kits that are not open yet', () => {
    const prompt = chatUnderstandingPrompt({ today, kits })
    expect(prompt).toContain('Today is Tuesday 2026-12-08')
    expect(prompt).toContain('This week: Tue 2026-12-08 (today), Wed 2026-12-09 (tomorrow)')
    expect(prompt).toContain('Next week: Mon 2026-12-14')
    expect(prompt).toContain('- starlink-mini: Starlink Mini (Internet; portable satellite internet)')
    expect(prompt).toContain('Not open for booking yet:\n- dji-air-3: DJI Air 3')
  })

  it('leaves links and waiver tokens out of the transcript', () => {
    const transcript = chatUnderstandingTranscript([
      { role: 'assistant', content: 'Waiver link: https://jryrentals.online/waivers/sign/abc?token=secret-token' },
      { role: 'user', content: 'thanks, book another one bukas' },
    ])
    expect(transcript).toContain('Assistant: Waiver link: [link]')
    expect(transcript).toContain('Visitor: thanks, book another one bukas')
    expect(transcript).not.toContain('secret-token')
  })
})

describe('chat AI understanding: checking the reply', () => {
  const userText = 'Hi this is Maria Santos, pa-reserve ko ug internet pagkahuman sa pasko, 3 ka adlaw'

  it('keeps a catalog kit, valid future dates, and a name the visitor typed', () => {
    const parsed = parseChatUnderstanding(
      'Sure! {"intent":"book","kit":"starlink-mini","startsOn":"2026-12-26","endsOn":null,"days":3,"quantity":1,"firstName":"Maria","lastName":"Santos"}',
      { today, kits, userText },
    )
    expect(parsed).toEqual({
      intent: 'book',
      productSlug: 'starlink-mini',
      startsOn: '2026-12-26',
      endsOn: '2026-12-29',
      days: null,
      quantity: 1,
      firstName: 'Maria',
      lastName: 'Santos',
    })
  })

  it('drops unknown kits, past or impossible dates, and names the visitor never wrote', () => {
    const parsed = parseChatUnderstanding(
      '{"intent":"rent","kit":"gopro-hero","startsOn":"2026-12-01","endsOn":"2026-12-03","days":400,"quantity":500,"firstName":"Juan","lastName":"Starlink"}',
      { today, kits, userText },
    )
    expect(parsed).toEqual({
      intent: 'other',
      productSlug: null,
      startsOn: null,
      endsOn: null,
      days: null,
      quantity: null,
      firstName: null,
      lastName: null,
    })
    expect(parseChatUnderstanding('{"startsOn":"2026-02-30"}', { today, kits, userText })?.startsOn).toBeNull()
    expect(parseChatUnderstanding('I cannot help with that.', { today, kits, userText })).toBeNull()
    expect(parseChatUnderstanding('{"intent":"book"', { today, kits, userText })).toBeNull()
  })
})

describe('chat AI understanding: which reading wins', () => {
  const catalog = kits.map(kit => ({ slug: kit.slug, name: kit.name }))
  const ai = understanding({ productSlug: 'starlink-mini', startsOn: '2026-12-16', endsOn: '2026-12-18' })

  it('keeps the built-in reading when it found the kit and the pickup date', () => {
    const lastMessage = 'book me starlink next friday for 3 days'
    const result = reconcileChatUnderstanding(ai, { lastMessage, userText: lastMessage, memory: memory(), today, catalog })
    expect(result).toMatchObject({ productSlug: null, startsOn: null, endsOn: null })
    const intent = overlayChatUnderstanding(parseChatQuoteIntent(lastMessage, today, catalog), result)
    expect(intent).toMatchObject({ action: 'quote', slugs: ['starlink-mini'], startsOn: '2026-12-18', days: 3 })
  })

  it('uses the AI reading for wording the built-in reader cannot read, with the length the visitor typed', () => {
    const lastMessage = 'pa-reserve ko sa internet pagkahuman sa pasko, 3 days'
    const result = reconcileChatUnderstanding(
      understanding({ productSlug: 'starlink-mini', startsOn: '2026-12-26', endsOn: '2026-12-27' }),
      { lastMessage, userText: lastMessage, memory: memory(), today, catalog },
    )
    expect(result).toMatchObject({ productSlug: 'starlink-mini', startsOn: '2026-12-26', endsOn: '2026-12-29' })
    expect(overlayChatUnderstanding(parseChatQuoteIntent(lastMessage, today, catalog), result)).toMatchObject({
      action: 'quote',
      slugs: ['starlink-mini'],
      startsOn: '2026-12-26',
      endsOn: '2026-12-29',
    })
  })

  it('never takes AI dates the visitor did not mention, or ones that differ from what the chat settled', () => {
    const noDates = 'I want to book the internet one'
    expect(reconcileChatUnderstanding(ai, { lastMessage: noDates, userText: noDates, memory: memory(), today, catalog }))
      .toMatchObject({ productSlug: 'starlink-mini', startsOn: null, endsOn: null })

    const followUp = 'sige, i-book na please'
    const earlier = `starlink pagkahuman sa pasko 2 ka adlaw\n${followUp}`
    const settled = memory({ productSlug: 'starlink-mini', startsOn: '2026-12-26', endsOn: '2026-12-28' })
    expect(reconcileChatUnderstanding(ai, { lastMessage: followUp, userText: earlier, memory: settled, today, catalog }).startsOn).toBeNull()
    expect(reconcileChatUnderstanding(
      understanding({ startsOn: '2026-12-26', endsOn: '2026-12-28' }),
      { lastMessage: followUp, userText: earlier, memory: settled, today, catalog },
    )).toMatchObject({ startsOn: '2026-12-26', endsOn: '2026-12-28' })
  })

  it('leaves the built-in reading alone when the AI says the turn is not about renting', () => {
    const intent = parseChatQuoteIntent('what is included?', today, catalog)
    expect(overlayChatUnderstanding(intent, understanding({ intent: 'other', productSlug: 'starlink-mini', startsOn: '2026-12-26' }))).toEqual(intent)
    expect(overlayChatUnderstanding(intent, null)).toEqual(intent)
  })

  it('asks for the missing kit or dates when the AI only hears a wish to rent', () => {
    const none = parseChatQuoteIntent('pa-reserve ko', today, catalog)
    expect(overlayChatUnderstanding(none, understanding()).action).toBe('ask-kit')
    expect(overlayChatUnderstanding(none, understanding({ productSlug: 'starlink-mini' })).action).toBe('ask-dates')
    expect(overlayChatUnderstanding(none, understanding({ intent: 'quote', productSlug: 'starlink-mini' })).action).toBe('calendar')
  })

  it('remembers the AI reading for later short replies without replacing a name already given', () => {
    const next = applyChatUnderstanding(
      memory({ firstName: 'Ana', lastName: 'Guest' }),
      understanding({ productSlug: 'starlink-mini', startsOn: '2026-12-26', endsOn: '2026-12-29', quantity: 2, firstName: 'Maria', lastName: 'Santos' }),
      catalog,
    )
    expect(next).toMatchObject({
      productSlug: 'starlink-mini',
      kitName: 'Starlink Mini',
      startsOn: '2026-12-26',
      endsOn: '2026-12-29',
      quantity: 2,
      firstName: 'Ana',
      lastName: 'Guest',
    })
  })

  it('treats an AI-read name as new only when it was typed in this message', () => {
    const named = understanding({ firstName: 'Maria', lastName: 'Santos' })
    expect(chatUnderstandingNameIn(named, 'Hi this is Maria Santos.')).toEqual({ firstName: 'Maria', lastName: 'Santos' })
    expect(chatUnderstandingNameIn(named, 'book it please')).toBeNull()
    expect(chatUnderstandingNameIn(null, 'Maria Santos')).toBeNull()
  })
})

describe('chat booking safeguards', () => {
  it('offers to finish the booking in chat with a reply that starts the guided steps', () => {
    const [action] = chatBookHereActions()
    expect(action).toEqual({ kind: 'reply', label: 'Book here in chat', to: 'Book this for me' })
    expect(parseGuidedChatBookIntent(action!.to, `how much is starlink dec 20 to 23\n${action!.to}`, false).active).toBe(true)
  })

  it('recognises the review and a price reply', () => {
    expect(isGuidedReviewPrompt('Please review your booking details before I save it:\n\nKit: Starlink Mini')).toBe(true)
    expect(isGuidedReviewPrompt('If you want to proceed, reply with your email address.')).toBe(false)
    expect(isChatPriceReply('Rental: ₱2,700.00\n\nDeposit: ₱500.00\n\nTotal to pay: ₱3,200.00')).toBe(true)
    expect(isChatPriceReply('Which dates do you want?')).toBe(false)
  })
})
