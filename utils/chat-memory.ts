import {
  asksForGuestName,
  extractEmailFromText,
  extractGuidedGivenName,
  extractPersonNameFromText,
  extractPhoneFromText,
  extractRentalCodeFromText,
  parseGuidedChangeRequest,
  wantsChangeGuidedEmail,
  wantsChangeGuidedPhone,
} from './chat-booking'
import type { ChatKit } from './chat-quote'
import { calendarDateInZone, formatBookingDate } from './datetime'
import { CHAT_QUOTE_MAX_DAYS, parseChatQuoteIntent } from './chat-quote'
import { addCalendarDays } from './expense'

export interface ChatMemory {
  productSlug: string | null
  kitName: string | null
  startsOn: string | null
  endsOn: string | null
  quantity: number | null
  email: string | null
  phone: string | null
  firstName: string | null
  lastName: string | null
  rentalCode: string | null
  waiverUrl: string | null
}

const WAIVER_URL_RE = /(https?:\/\/[^\s]+\/waivers\/sign\/[a-f0-9-]+\?token=[^\s]+|\/waivers\/sign\/[a-f0-9-]+\?token=[^\s]+|\/rentals\/(?:JRY|LUM)-\d{8}-\d+\/waiver)/i
const SHORT_FOLLOW_UP_RE = /^(yes|yep|yeah|ok|okay|sure|thanks|thank you|please|go ahead|book (this|it|now|for me)|send (me )?(the )?(waiver|id|payment|links?|code)|what('s| is) my (booking )?id|my booking|next step|tomorrow|tmrw|bukas|for \d+ days?|how much|what'?s included|and then|continue)$/i

function emptyMemory(): ChatMemory {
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
  }
}

function kitNameForSlug(catalog: ChatKit[], slug: string | null) {
  if (!slug) {
    return null
  }
  return catalog.find(kit => kit.slug === slug)?.name ?? null
}

function extractWaiverUrl(text: string) {
  const match = text.match(WAIVER_URL_RE)
  return match?.[1]?.trim() ?? null
}

/** Walk full chat (user + assistant) and keep the latest known booking facts. */
export function extractChatMemory(
  messages: Array<{ role: string, content: string }>,
  catalog: ChatKit[] = [],
  today = calendarDateInZone(),
): ChatMemory {
  const memory = emptyMemory()
  const dialogue = messages.map(message => message.content).join('\n')

  // Quote/kit/date cues from the joined transcript (newest wins inside parseChatQuoteIntent).
  const intent = parseChatQuoteIntent(dialogue, today, catalog)
  if (intent.slugs[0]) {
    memory.productSlug = intent.slugs[0]
    memory.kitName = kitNameForSlug(catalog, intent.slugs[0])
  }
  if (intent.startsOn) {
    memory.startsOn = intent.startsOn
  }
  if (intent.endsOn) {
    memory.endsOn = intent.endsOn
  }
  else if (intent.startsOn && intent.days) {
    // "Friday for 2 days": keep the whole window, so a later short reply does not shrink it to one day.
    memory.endsOn = addCalendarDays(intent.startsOn, Math.min(CHAT_QUOTE_MAX_DAYS, intent.days))
  }
  if (intent.quantity > 1) {
    memory.quantity = intent.quantity
  }

  // Contact only from visitor turns (assistant examples must not become "their" email/name).
  // Booking ID / waiver may come from assistant replies.
  let previousAssistant = ''
  for (const message of messages) {
    if (message.role === 'user') {
      const email = extractEmailFromText(message.content)
      if (wantsChangeGuidedEmail(message.content)) {
        memory.email = email
      }
      else if (email) {
        memory.email = email
      }
      const phone = extractPhoneFromText(message.content)
      if (wantsChangeGuidedPhone(message.content)) {
        memory.phone = phone
      }
      else if (phone) {
        memory.phone = phone
      }
      const changeField = parseGuidedChangeRequest(message.content)
      if (changeField === 'name') {
        memory.firstName = null
        memory.lastName = null
      }
      // An unlabelled name only counts when it answers the name question or comes with contact details.
      const answersName = asksForGuestName(previousAssistant)
      const name = extractPersonNameFromText(message.content, { bare: answersName || Boolean(email || phone) })
      if (name) {
        memory.firstName = name.firstName
        memory.lastName = name.lastName
      }
      else if (memory.firstName && !memory.lastName) {
        const lastOnly = answersName ? extractGuidedGivenName(message.content) : null
        if (lastOnly) {
          memory.lastName = lastOnly
        }
      }
      else {
        const given = answersName ? extractGuidedGivenName(message.content) : null
        if (given && !memory.firstName) {
          memory.firstName = given
        }
      }
    }
    else {
      previousAssistant = message.content
    }
    const code = extractRentalCodeFromText(message.content)
    if (code) {
      memory.rentalCode = code
    }
    const waiver = extractWaiverUrl(message.content)
    if (waiver) {
      memory.waiverUrl = waiver
    }
  }

  return memory
}

export function formatChatMemoryFacts(memory: ChatMemory) {
  const bits: string[] = []
  if (memory.kitName || memory.productSlug) {
    bits.push(`kit: ${memory.kitName || memory.productSlug}`)
  }
  if (memory.startsOn && memory.endsOn) {
    bits.push(`dates: ${formatBookingDate(memory.startsOn)} to ${formatBookingDate(memory.endsOn)}`)
  }
  else if (memory.startsOn) {
    bits.push(`pickup: ${formatBookingDate(memory.startsOn)}`)
  }
  if (memory.quantity && memory.quantity > 1) {
    bits.push(`quantity: ${memory.quantity}`)
  }
  if (memory.email) {
    bits.push(`email: ${memory.email}`)
  }
  if (memory.phone) {
    bits.push(`phone: ${memory.phone}`)
  }
  if (memory.firstName && memory.lastName) {
    bits.push(`name: ${memory.firstName} ${memory.lastName}`)
  }
  if (memory.rentalCode) {
    bits.push(`booking ID: ${memory.rentalCode}`)
  }
  if (memory.waiverUrl) {
    bits.push(`waiver link already shared in this chat`)
  }
  return bits.join('; ')
}

export function isShortChatFollowUp(lastMessage: string) {
  const trimmed = lastMessage.trim()
  if (!trimmed) {
    return false
  }
  if (trimmed.length <= 40 && SHORT_FOLLOW_UP_RE.test(trimmed)) {
    return true
  }
  // Very short turns without a fresh kit name still inherit memory.
  return trimmed.length <= 28 && !extractEmailFromText(trimmed)
}

/** Append remembered kit/dates/code so existing parsers see continuity on short follow-ups. */
export function mergeChatMemoryIntoQuestion(question: string, memory: ChatMemory, lastMessage: string) {
  if (!isShortChatFollowUp(lastMessage) && lastMessage.trim().length >= 48) {
    return question
  }

  const extras: string[] = []
  if (memory.kitName && !question.toLowerCase().includes(memory.kitName.toLowerCase())) {
    extras.push(memory.kitName)
  }
  else if (memory.productSlug && !question.toLowerCase().includes(memory.productSlug)) {
    extras.push(memory.productSlug)
  }
  if (memory.startsOn && memory.endsOn && !question.includes(memory.startsOn)) {
    extras.push(`from ${memory.startsOn} to ${memory.endsOn}`)
  }
  else if (memory.startsOn && memory.endsOn && question.includes(memory.startsOn) && !question.includes(memory.endsOn)) {
    extras.push(`to ${memory.endsOn}`)
  }
  else if (memory.startsOn && !question.includes(memory.startsOn)) {
    extras.push(memory.startsOn)
  }
  if (
    memory.email
    && !question.toLowerCase().includes(memory.email)
    && !wantsChangeGuidedEmail(lastMessage)
  ) {
    extras.push(memory.email)
  }
  if (memory.rentalCode && !question.toUpperCase().includes(memory.rentalCode)) {
    extras.push(memory.rentalCode)
  }
  if (memory.firstName && memory.lastName) {
    const full = `${memory.firstName} ${memory.lastName}`
    if (!question.toLowerCase().includes(full.toLowerCase())) {
      extras.push(`customer is ${full}`)
    }
  }
  if (
    memory.phone
    && !question.includes(memory.phone)
    && !wantsChangeGuidedPhone(lastMessage)
  ) {
    extras.push(memory.phone)
  }

  if (!extras.length) {
    return question
  }
  return `${question}\n${extras.join('\n')}`
}
