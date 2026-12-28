import { describe, expect, it } from 'vitest'
import { chatWebSearchQuestion, chatWebSuggestionPrompt, wantsChatWebSuggestion } from '../../utils/chat-web'

describe('chat web suggestions', () => {
  it('searches the web for gear suggestions and keeps shop actions local', () => {
    expect(wantsChatWebSuggestion('Suggest a kit for a beach trip')).toBe(true)
    expect(wantsChatWebSuggestion('Which kit should I rent for a wedding?')).toBe(true)
    expect(wantsChatWebSuggestion('How do I pay?')).toBe(false)
    expect(wantsChatWebSuggestion('Cancel my booking')).toBe(false)
    expect(wantsChatWebSuggestion('What is the Starlink price?')).toBe(false)
  })

  it('strips contact details and booking codes before a web search', () => {
    const cleaned = chatWebSearchQuestion('Suggest a kit for Ana, ana@example.com, 09171234567, booking JRY-20261217-51753 https://example.com')
    expect(cleaned).toContain('Suggest a kit for Ana')
    expect(cleaned).not.toContain('ana@example.com')
    expect(cleaned).not.toContain('09171234567')
    expect(cleaned).not.toContain('JRY-20261217-51753')
    expect(cleaned).not.toContain('https://')
    expect(chatWebSuggestionPrompt('Starlink Mini — ₱500 per day')).toContain('SHOP FACTS')
    expect(chatWebSuggestionPrompt('Starlink Mini — ₱500 per day')).toContain('Never replace those with a web price')
    expect(chatWebSuggestionPrompt('Starlink Mini — ₱500 per day')).toContain('Search the public web')
  })
})
