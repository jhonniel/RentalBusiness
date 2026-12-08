import { describe, expect, it } from 'vitest'
import type { ShowcaseFeedback } from '../../utils/feedback-showcase'
import { feedbackCustomerKey, pickShowcaseChange, pickShowcaseSlots } from '../../utils/feedback-showcase'

function entry(uuid: string, customerUuid: string | null, displayName = 'J**n') {
  return { uuid, customerUuid, displayName }
}

/** A repeatable stand-in for Math.random, so every run of a test picks the same way. */
function seeded(seed: number) {
  // mulberry32: small, and good enough that picks do not follow a pattern.
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function customers(list: Array<ShowcaseFeedback | null>) {
  return list.flatMap(item => item ? [feedbackCustomerKey(item)] : [])
}

function hasRepeat(list: string[]) {
  return new Set(list).size !== list.length
}

// Like the live homepage: five feedback entries from four customers, one of them wrote two.
const ana1 = entry('f1', 'ana')
const ana2 = entry('f2', 'ana')
const ben = entry('f3', 'ben')
const cara = entry('f4', 'cara')
const dan = entry('f5', 'dan')
const live = [ana1, ana2, ben, cara, dan]

describe('homepage customer feedback: one card per customer', () => {
  it('tells customers apart by their account, or by name when there is no account', () => {
    expect(feedbackCustomerKey(ana1)).toBe(feedbackCustomerKey(ana2))
    expect(feedbackCustomerKey(entry('f9', 'ANA'))).toBe(feedbackCustomerKey(ana1))
    expect(feedbackCustomerKey(ana1)).not.toBe(feedbackCustomerKey(ben))
    expect(feedbackCustomerKey(entry('g1', null, 'M**a C.'))).toBe(feedbackCustomerKey(entry('g2', null, ' m**a c. ')))
    expect(feedbackCustomerKey(entry('g1', null, 'M**a C.'))).not.toBe(feedbackCustomerKey(entry('g3', null, 'R*y D.')))
    // An account and a guest are never mixed up, even with the same text.
    expect(feedbackCustomerKey(entry('g4', null, 'ana'))).not.toBe(feedbackCustomerKey(ana1))
  })

  it('never starts with two cards from the same customer', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const slots = pickShowcaseSlots(live, 4, seeded(seed))
      expect(slots).toHaveLength(4)
      expect(hasRepeat(customers(slots))).toBe(false)
    }
  })

  it('shows fewer cards instead of repeating a customer', () => {
    const mostlyAna = [ana1, ana2, entry('f6', 'ana'), entry('f7', 'ana'), ben]
    for (let seed = 1; seed <= 50; seed += 1) {
      const slots = pickShowcaseSlots(mostlyAna, 4, seeded(seed))
      expect(slots).toHaveLength(2)
      expect(hasRepeat(customers(slots))).toBe(false)
    }
    expect(pickShowcaseSlots([ana1, ana2], 4)).toHaveLength(1)
    expect(pickShowcaseSlots([], 4)).toEqual([])
  })

  it('does not show one entry twice when the list repeats it', () => {
    expect(pickShowcaseSlots([ben, ben, ben], 4)).toEqual([ben])
  })

  function entriesOf(list: Array<ShowcaseFeedback | null>) {
    return list.flatMap(item => item ? [item.uuid] : [])
  }

  it('shows every customer over time, on the phone too', () => {
    const random = seeded(7)
    const shown: Array<ShowcaseFeedback | null> = pickShowcaseSlots(live, 1, random)
    const seen = new Set(shown.map(item => item!.uuid))
    for (let step = 0; step < 60; step += 1) {
      const before = feedbackCustomerKey(shown[0]!)
      const change = pickShowcaseChange(live, shown, 0, random)!
      // One card on the phone: the next one is from somebody else while there is somebody else.
      expect(feedbackCustomerKey(change.next)).not.toBe(before)
      shown[change.slotIndex] = change.next
      seen.add(change.next.uuid)
    }
    expect(seen.size).toBe(live.length)
  })

  it('keeps one card per customer when there are enough customers', () => {
    const more = [...live, entry('f6', 'ben'), entry('f7', 'eve'), entry('f8', 'fay'), entry('f9', 'fay')]
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seeded(seed)
      const shown: Array<ShowcaseFeedback | null> = pickShowcaseSlots(more, 4, random)
      let last: number | null = null
      for (let step = 0; step < 80; step += 1) {
        const change: ReturnType<typeof pickShowcaseChange> = pickShowcaseChange(more, shown, last, random)
        shown[change!.slotIndex] = change!.next
        last = change!.slotIndex
        expect(hasRepeat(customers(shown))).toBe(false)
        expect(hasRepeat(entriesOf(shown))).toBe(false)
      }
    }
  })

  it('never leaves a spot empty and never shows one entry twice, with five entries from four customers', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const random = seeded(seed)
      const shown: Array<ShowcaseFeedback | null> = pickShowcaseSlots(live, 4, random)
      let last: number | null = null
      for (let step = 0; step < 100; step += 1) {
        const change: ReturnType<typeof pickShowcaseChange> = pickShowcaseChange(live, shown, last, random)
        // The change is one card, replaced straight away by another entry.
        expect(shown[change!.slotIndex]).not.toBeNull()
        expect(shown.map(item => item?.uuid)).not.toContain(change!.next.uuid)
        shown[change!.slotIndex] = change!.next
        last = change!.slotIndex
        expect(shown.every(Boolean)).toBe(true)
        expect(hasRepeat(entriesOf(shown))).toBe(false)
      }
    }
  })

  it('lets every card change, and a repeated customer is cleared by the very next change', () => {
    const random = seeded(3)
    const shown: Array<ShowcaseFeedback | null> = pickShowcaseSlots(live, 4, random)
    const picked = new Set<number>()
    let repeatsInARow = 0
    let repeats = 0
    let last: number | null = null
    for (let step = 0; step < 200; step += 1) {
      const change: ReturnType<typeof pickShowcaseChange> = pickShowcaseChange(live, shown, last, random)
      picked.add(change!.slotIndex)
      shown[change!.slotIndex] = change!.next
      last = change!.slotIndex
      if (hasRepeat(customers(shown))) {
        repeats += 1
        repeatsInARow += 1
        expect(repeatsInARow).toBeLessThan(2)
      }
      else {
        repeatsInARow = 0
      }
    }
    expect(picked).toEqual(new Set([0, 1, 2, 3]))
    // The same customer is on two cards only now and then, never most of the time.
    expect(repeats).toBeLessThan(100)
  })

  it('swaps a customer\'s card for their other feedback when that is the only change', () => {
    // Ana's other entry is waiting and nobody else is. Her card takes it on its own.
    expect(pickShowcaseChange([ben, ana1, ana2], [ben, ana1], 0)).toEqual({ slotIndex: 1, next: ana2 })
  })

  it('picks a change that clears a repeated customer first', () => {
    // Ana is on two cards. Ben is waiting: either Ana card takes him, a card of someone else does not.
    for (let seed = 1; seed <= 30; seed += 1) {
      const change = pickShowcaseChange([ana1, ana2, cara, dan, ben], [ana1, ana2, cara, dan], null, seeded(seed))!
      expect([0, 1]).toContain(change.slotIndex)
      expect(change.next).toBe(ben)
    }
  })

  it('changes the cards in a random order, not left to right', () => {
    const many = Array.from({ length: 12 }, (_, index) => entry(`m${index}`, `customer-${index}`))
    const random = seeded(11)
    const shown: Array<ShowcaseFeedback | null> = pickShowcaseSlots(many, 4, random)
    const order: number[] = []
    let last: number | null = null
    for (let step = 0; step < 200; step += 1) {
      const change: ReturnType<typeof pickShowcaseChange> = pickShowcaseChange(many, shown, last, random)
      shown[change!.slotIndex] = change!.next
      // Never the card that just changed while another one can.
      expect(change!.slotIndex).not.toBe(last)
      last = change!.slotIndex
      order.push(change!.slotIndex)
    }
    // Every card takes part, and the next one is not simply the neighbour on the right.
    expect(new Set(order)).toEqual(new Set([0, 1, 2, 3]))
    const neighbourSteps = order.filter((slot, index) => index > 0 && slot === (order[index - 1]! + 1) % 4).length
    expect(neighbourSteps).toBeGreaterThan(30)
    expect(neighbourSteps).toBeLessThan(110)
  })

  it('prefers a different customer when there is one', () => {
    const shown = [ana1, ben]
    const list = [ana1, ana2, ben, cara]
    for (let seed = 1; seed <= 30; seed += 1) {
      // Ben's card has just changed, so it is Ana's turn: Cara comes in, not Ana's other feedback.
      expect(pickShowcaseChange(list, shown, 1, seeded(seed))).toEqual({ slotIndex: 0, next: cara })
    }
  })

  it('changes nothing when every entry is already on screen', () => {
    expect(pickShowcaseChange([ben, cara], [ben, cara])).toBeNull()
    expect(pickShowcaseChange([ben], [ben])).toBeNull()
    expect(pickShowcaseChange(live, [])).toBeNull()
  })
})
