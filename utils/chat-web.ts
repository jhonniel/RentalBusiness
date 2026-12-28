const EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi
const PHONE_RE = /(?:\+?63|0)?9\d{2}[-.\s]?\d{3}[-.\s]?\d{4}/g
const URL_RE = /https?:\/\/\S+/gi
const CODE_RE = /\b(?:JRY|LUM)-\d{8}-\d+\b/gi
const SUGGEST_RE = /\b(suggest\w*|suggestion|recommend\w*|advice|advise|what should i|which (kit|one|gear|should)|best (for|kit)|tips?|ideas?|help me (choose|pick)|what (kit|gear|equipment) (for|should))\b/i
const SHOP_ONLY_RE = /\b(cancel\w*|refund\w*|pay|payment|gcash|maya|waiver|deposit|late fee|booking code|password)\b/i

/** Suggestion questions can use a public web search. Shop payments, cancels, and policies stay on shop facts. */
export function wantsChatWebSuggestion(question: string) {
  const text = question.trim()
  return Boolean(text) && SUGGEST_RE.test(text) && !SHOP_ONLY_RE.test(text)
}

/** Removes contact details, links, and booking codes before a suggestion question is searched. */
export function chatWebSearchQuestion(question: string) {
  return question
    .replace(EMAIL_RE, ' ')
    .replace(PHONE_RE, ' ')
    .replace(URL_RE, ' ')
    .replace(CODE_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400)
}

export function chatWebSuggestionPrompt(shopFacts: string) {
  return [
    'You help a visitor choose rental gear from JRY Rentals in Davao City.',
    'Search the public web before you answer. Use that public knowledge only for general advice about the activity they described, such as what kind of footage or internet a trip usually needs.',
    'Shop prices, deposits, availability, included items, and booking rules come only from SHOP FACTS. Never replace those with a web price or a shop that is not JRY Rentals.',
    'Recommend only kits named in SHOP FACTS. If a kit is marked available soon, say it cannot be booked yet and name a bookable kit instead.',
    'Do not include URLs, booking codes, emails, phone numbers, or payment details.',
    'Answer in 2 to 4 plain sentences. Lead with the kit, then why it fits, then invite them to share dates.',
    shopFacts ? `SHOP FACTS:\n${shopFacts}` : 'SHOP FACTS: use only Starlink Mini, DJI Air 3, and DJI Osmo 360 when those are the kits you were given.',
  ].join(' ')
}
