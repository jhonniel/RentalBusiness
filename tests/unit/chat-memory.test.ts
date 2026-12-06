import { describe, expect, it } from 'vitest'
import {
  extractChatMemory,
  formatChatMemoryFacts,
  isShortChatFollowUp,
  mergeChatMemoryIntoQuestion,
} from '../../utils/chat-memory'

const catalog = [
  { slug: 'starlink-mini', name: 'Starlink Mini' },
  { slug: 'dji-air-3', name: 'DJI Air 3' },
]

describe('chat memory', () => {
  it('remembers kit dates contact and booking id from user and assistant turns', () => {
    const memory = extractChatMemory([
      { role: 'user', content: 'Is Starlink Mini free tomorrow?' },
      { role: 'assistant', content: 'Yes, Starlink Mini is free tomorrow.' },
      { role: 'user', content: 'I want to book email ada@example.com' },
      { role: 'assistant', content: 'Booking ID: JRY-20261210-12345 — send this code to Facebook. Waiver link: https://jryrentals.online/waivers/sign/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa?token=secret' },
      { role: 'user', content: 'send my waiver link' },
    ], catalog, '2026-12-09')

    expect(memory.productSlug).toBe('starlink-mini')
    expect(memory.kitName).toBe('Starlink Mini')
    expect(memory.startsOn).toBe('2026-12-10')
    expect(memory.email).toBe('ada@example.com')
    expect(memory.rentalCode).toBe('JRY-20261210-12345')
    expect(memory.waiverUrl).toContain('/waivers/sign/')
    expect(formatChatMemoryFacts(memory)).toContain('booking ID: JRY-20261210-12345')
    expect(formatChatMemoryFacts(memory)).toContain('Starlink Mini')
  })

  it('merges remembered kit dates and booking id into short follow-ups', () => {
    expect(isShortChatFollowUp('send my waiver')).toBe(true)
    expect(isShortChatFollowUp('Is the DJI Air 3 free next weekend for a wedding shoot?')).toBe(false)

    const memory = extractChatMemory([
      { role: 'user', content: 'Starlink Mini from 2026-12-10 to 2026-12-12 email guest@example.com' },
      { role: 'assistant', content: 'Booking ID: JRY-20261210-99999 is ready.' },
      { role: 'user', content: 'send my waiver' },
    ], catalog, '2026-12-09')

    const merged = mergeChatMemoryIntoQuestion('send my waiver', memory, 'send my waiver')
    expect(merged).toContain('Starlink Mini')
    expect(merged).toContain('JRY-20261210-99999')
    expect(merged).toContain('guest@example.com')
  })

  it('keeps a long new question unchanged', () => {
    const memory = extractChatMemory([
      { role: 'user', content: 'Starlink Mini tomorrow' },
    ], catalog, '2026-12-09')
    const last = 'Can I rent the DJI Air 3 next month for a full week in Davao City?'
    expect(mergeChatMemoryIntoQuestion(last, memory, last)).toBe(last)
  })

  it('lets guests replace or clear a remembered email mid-booking', () => {
    const replaced = extractChatMemory([
      { role: 'user', content: 'book starlink email old@gmail.com' },
      { role: 'assistant', content: 'Thanks — I have old@gmail.com. What is your name?' },
      { role: 'user', content: 'change my email to welinktoany@gmail.com' },
    ], catalog, '2026-12-09')
    expect(replaced.email).toBe('welinktoany@gmail.com')

    const cleared = extractChatMemory([
      { role: 'user', content: 'book starlink email old@gmail.com' },
      { role: 'user', content: 'can i change the email?' },
    ], catalog, '2026-12-09')
    expect(cleared.email).toBeNull()

    const memory = extractChatMemory([
      { role: 'user', content: 'Starlink Mini email guest@example.com' },
    ], catalog, '2026-12-09')
    const merged = mergeChatMemoryIntoQuestion('can i change the email?', memory, 'can i change the email?')
    expect(merged).not.toContain('guest@example.com')
  })
})
