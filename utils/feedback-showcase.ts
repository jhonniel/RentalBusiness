import type { PublicLandingFeedback } from '~/types/feedback'

/** What the homepage feedback section needs to tell entries and customers apart. */
export type ShowcaseFeedback = Pick<PublicLandingFeedback, 'uuid' | 'customerUuid' | 'displayName'>

/**
 * Who wrote a feedback entry. Entries with the same key are from the same customer.
 * A booking without an account has no customer uuid, so its (masked) name is used instead:
 * two cards with the same name read as one person either way.
 */
export function feedbackCustomerKey(item: ShowcaseFeedback) {
  return item.customerUuid
    ? `customer:${item.customerUuid.toLowerCase()}`
    : `name:${item.displayName.trim().toLowerCase()}`
}

function shuffle<T>(list: T[], random: () => number) {
  const next = [...list]
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1))
    const left = next[i]!
    next[i] = next[j]!
    next[j] = left
  }
  return next
}

function pickOne<T>(list: T[], random: () => number) {
  return list[Math.floor(random() * list.length)] ?? null
}

/**
 * The entries to start with: up to `size`, in random order, one per customer.
 * Fewer customers than `size` means fewer cards, never two cards from one customer.
 */
export function pickShowcaseSlots<T extends ShowcaseFeedback>(items: T[], size: number, random: () => number = Math.random): T[] {
  const customers = new Set<string>()
  const entries = new Set<string>()
  const picked: T[] = []
  for (const item of shuffle(items, random)) {
    if (picked.length >= size) {
      break
    }
    const customer = feedbackCustomerKey(item)
    if (entries.has(item.uuid) || customers.has(customer)) {
      continue
    }
    entries.add(item.uuid)
    customers.add(customer)
    picked.push(item)
  }
  return picked
}

/** The card that changes next, and what it changes to. */
export interface ShowcaseChange<T> {
  slotIndex: number
  next: T
}

function hasRepeatedCustomer(items: ShowcaseFeedback[]) {
  const keys = items.map(feedbackCustomerKey)
  return new Set(keys).size !== keys.length
}

/**
 * What happens next: one card, picked at random, changes to an entry that is not on screen.
 * A card is always replaced straight away, so no spot is ever left empty. Null when every entry is
 * already on screen.
 *
 * - The card is not the one that changed last, while another can change.
 * - The new entry is from a customer who is not on another card whenever there is one, and from
 *   somebody other than the card's own customer when there is one.
 * - When every waiting entry belongs to a customer who is already on screen (for example four
 *   customers, one of them with two entries), the same customer may show on two cards for a
 *   moment. The next change then goes to a card that clears the repeat, so it never lasts.
 */
export function pickShowcaseChange<T extends ShowcaseFeedback>(
  items: T[],
  shown: Array<T | null>,
  lastSlotIndex: number | null = null,
  random: () => number = Math.random,
): ShowcaseChange<T> | null {
  const shownEntries = new Set(shown.flatMap(item => item ? [item.uuid] : []))
  const waiting = items.filter(item => !shownEntries.has(item.uuid))
  if (!waiting.length) {
    return null
  }

  const repeatOnScreen = hasRepeatedCustomer(shown.flatMap(item => item ? [item] : []))
  const options: Array<{ slotIndex: number, tidy: boolean, pool: T[] }> = []
  shown.forEach((current, slotIndex) => {
    if (!current) {
      return
    }
    const others = shown.flatMap((item, index) => item && index !== slotIndex ? [item] : [])
    const otherCustomers = new Set(others.map(feedbackCustomerKey))
    const tidyEntries = waiting.filter(item => !otherCustomers.has(feedbackCustomerKey(item)))
    const candidates = tidyEntries.length ? tidyEntries : waiting
    const someoneElse = candidates.filter(item => feedbackCustomerKey(item) !== feedbackCustomerKey(current))
    options.push({
      slotIndex,
      tidy: tidyEntries.length > 0 && !hasRepeatedCustomer(others),
      pool: someoneElse.length ? someoneElse : candidates,
    })
  })

  // A repeat is on screen: only a card whose change clears it will do, when there is one.
  const wanted = repeatOnScreen && options.some(option => option.tidy)
    ? options.filter(option => option.tidy)
    : options
  const fresh = wanted.filter(option => option.slotIndex !== lastSlotIndex)
  const chosen = pickOne(fresh.length ? fresh : wanted, random)
  const next = chosen ? pickOne(chosen.pool, random) : null
  return chosen && next ? { slotIndex: chosen.slotIndex, next } : null
}
