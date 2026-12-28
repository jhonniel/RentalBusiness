import type { CatalogProduct } from '~/types/catalog'

export type ChatTopic
  = | 'quote-available'
    | 'quote-unavailable'
    | 'past-date'
    | 'ask-dates'
    | 'ask-kit'
    | 'coming-soon'
    | 'booking-handoff'
    | 'booking-manage'
    | 'admin-shop-book'
    | 'guided-book'
    | 'general'

export const CHAT_MAX_SUGGESTIONS = 3

export function chatStarterSuggestions(live: boolean) {
  return live
    ? ['What equipment is available?', 'Recommend a kit for my wedding', 'How do I book?']
    : ['When will the site be back?', 'What equipment is available?', 'How do I book?']
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim()
}

function mentionedProduct(question: string, products: CatalogProduct[]) {
  const query = ` ${normalize(question)} `
  return products.find(product => query.includes(` ${normalize(product.name)} `))
    ?? products.find(product => normalize(product.name).split(' ')
      .some(word => word.length >= 4 && query.includes(` ${word} `)))
}

function topicOf(question: string, fallback: ChatTopic): ChatTopic | 'pay' | 'late' | 'deposit' | 'book' | 'list' | 'location' | 'product' {
  if (fallback !== 'general') {
    return fallback
  }
  const query = normalize(question)
  if (/\b(late|overdue)\b/.test(query)) {
    return 'late'
  }
  if (/\b(pay|payment|gcash|maya|bank|qr)\b/.test(query)) {
    return 'pay'
  }
  if (/\bdeposit\b/.test(query)) {
    return 'deposit'
  }
  if (/\bhow (do|can|to) i? ?(book|rent|reserve)\b|\bbooking steps\b/.test(query)) {
    return 'book'
  }
  if (/\b(what|which) (gear|equipment|items|kits)\b|\bdo you (rent|have)\b|\bavailable (items|equipment|gear)\b/.test(query)) {
    return 'list'
  }
  if (/\b(where|location|address|pickup|delivery|deliver|meetup)\b/.test(query)) {
    return 'location'
  }
  return 'general'
}

export function chatFollowUpSuggestions(input: {
  topic: ChatTopic
  question: string
  asked: string[]
  products: CatalogProduct[]
  productName?: string | null
  faqQuestions?: string[]
  isAdmin?: boolean
}) {
  const bookable = input.products.filter(product => !product.comingSoon)
  const mentioned = mentionedProduct(input.question, input.products)
  const focus = input.productName || mentioned?.name || bookable[0]?.name || null
  const others = bookable.map(product => product.name).filter(name => name !== focus)
  let topic = topicOf(input.question, input.topic)
  if (topic === 'general' && mentioned) {
    topic = mentioned.comingSoon ? 'coming-soon' : 'product'
  }
  const about = (template: (name: string) => string) => focus ? template(focus) : null

  const byTopic: Record<string, Array<string | null>> = {
    'quote-available': input.isAdmin
      ? ['Book for a customer', about(name => `Book ${name} for a customer tomorrow`), 'Yes, create the booking']
      : ['I want to book', 'Book this', about(name => `Book ${name} tomorrow for 1 day`)].filter(Boolean),
    'quote-unavailable': [about(name => `Is ${name} free this weekend?`), about(name => `Is ${name} free tomorrow?`), others[0] ? `Is ${others[0]} free on those dates?` : 'What equipment is available?'],
    'past-date': [about(name => `Is ${name} free tomorrow?`), about(name => `${name} for 3 days from tomorrow`), about(name => `Is ${name} free this weekend?`)],
    'ask-dates': [about(name => `${name} tomorrow for 1 day`), about(name => `${name} for 3 days from tomorrow`), about(name => `${name} this weekend`)],
    'ask-kit': bookable.slice(0, 3).map(product => `Is ${product.name} free tomorrow?`),
    'coming-soon': ['What equipment is available?', ...bookable.slice(0, 2).map(product => `Tell me about ${product.name}`)],
    'booking-handoff': ['Send my waiver link', 'Change my booking dates', 'Cancel my booking'],
    'booking-manage': ['Change my booking dates', 'Cancel my booking', 'Send my waiver link'],
    'guided-book': [
      'yes, all correct',
      'I want to change something',
      'change my email',
    ],
    'admin-shop-book': [
      about(name => `Book ${name} for a customer tomorrow for 1 day`),
      'Yes, create the booking',
      'Customer is Juan Dela Cruz email juan@gmail.com phone 09181234567',
    ],
    'pay': ['How do I book?', 'Is the deposit refundable?', 'What if I return it late?'],
    'late': ['Is the deposit refundable?', 'How do I pay?', 'How do I book?'],
    'deposit': ['What if I return it late?', 'How do I pay?', 'How do I book?'],
    'book': input.isAdmin
      ? ['Book for a customer', about(name => `Is ${name} free tomorrow?`), 'What equipment is available?']
      : ['I want to book', ...bookable.slice(0, 2).map(product => product.name)],
    'list': [...bookable.slice(0, 2).map(product => `Tell me about ${product.name}`), 'How do I book?'],
    'product': [about(name => `Is ${name} free tomorrow?`), about(name => `How much is ${name} for 3 days?`), about(name => `Book ${name} tomorrow for 1 day`)],
    'location': ['How do I book?', 'What equipment is available?', about(name => `Is ${name} free tomorrow?`)],
    'general': input.isAdmin
      ? ['Book for a customer', 'What equipment is available?', about(name => `Is ${name} free tomorrow?`)]
      : input.faqQuestions?.length
        ? ['What equipment is available?', 'I want to book', ...input.faqQuestions]
        : ['What equipment is available?', 'I want to book', about(name => `Is ${name} free tomorrow?`)],
  }

  const asked = new Set(input.asked.map(normalize))
  return [...new Set((byTopic[topic] ?? byTopic.general).filter((item): item is string => Boolean(item)))]
    .filter(item => !asked.has(normalize(item)))
    .slice(0, CHAT_MAX_SUGGESTIONS)
}
