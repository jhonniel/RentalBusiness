import type { PublicRental, RentalReschedulePreview } from '~/types/rental'
import type { ChatBookingAction } from './chat-quote'
import { extractRentalCodeFromText } from './chat-booking'
import { formatMoney } from './currency'
import { formatBookingDate } from './datetime'
import { addCalendarDays } from './expense'
import { formatPickupClock, isShopPickupTime, normalizePickupTime } from './rental-window'

export const CHAT_UPDATE_CONFIRM = 'Yes, update the booking'
export const CHAT_CANCEL_CONFIRM = 'Yes, cancel the booking'

export type ChatManageKind = 'none' | 'cancel' | 'update' | 'confirm-cancel' | 'confirm-update' | 'decline' | 'stop'

export interface ChatManageIntent {
  kind: ChatManageKind
  code: string | null
}

export interface ChatPendingUpdate {
  code: string
  startsOn: string
  pickupTime: string
  endsOn: string
}

const CANCEL_RE = /\b(cancel\w*|don'?t want to (proceed|continue|book)|do not want to (proceed|continue|book)|no longer (want|need)|never ?mind.{0,24}(book|booking)|stop (the |my )?booking|i (changed|change) my mind)\b/i
const UPDATE_RE = /\b((change|update|edit|move|reschedule|shift)\b.{0,40}\b(booking|dates?|schedule|pickup|return|time)\b|\b(booking|dates?|schedule|pickup|return)\b.{0,24}\b(change|update|edit|move|reschedule)\b|\breschedule\b|\bnew (pickup|return|dates?)\b)/i
const BOOKING_REF_RE = /\b(my booking|this booking|the booking|existing booking|booking i (made|saved)|ongoing booking)\b/i
const DECLINE_RE = /\b(no|nope|keep (it|the booking)|don'?t cancel|do not cancel|never ?mind|leave it)\b/i
const YES_RE = /^(yes|yep|yeah|ok|okay|sure|confirm|confirmed|go ahead|do it|please)\b/i
const UPDATE_PENDING_RE = /Please confirm the booking update for ((?:JRY|LUM)-\d{8}-\d+): pickup (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}), return (\d{4}-\d{2}-\d{2})\./
const CANCEL_PENDING_RE = /Please confirm cancellation of booking ((?:JRY|LUM)-\d{8}-\d+)\./
const TIME_RE = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i

const CANCELABLE = new Set(['draft', 'pending', 'awaiting_payment'])
const OPEN = new Set(['draft', 'pending', 'awaiting_payment', 'paid', 'approved', 'ready_for_pickup', 'active', 'overdue'])

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function chatPickupTimeOnBooking(value: string) {
  return normalizePickupTime(value.slice(0, 5))
}

export function parseChatPickupTime(text: string) {
  const match = text.match(TIME_RE)
  if (!match) {
    return null
  }
  let hour = Number(match[1])
  const minute = match[2] ?? '00'
  const suffix = match[3]?.toLowerCase()
  if (!Number.isFinite(hour) || hour < 1 || hour > 12 || (minute !== '00' && minute !== '30')) {
    return null
  }
  if (suffix === 'pm' && hour < 12) {
    hour += 12
  }
  if (suffix === 'am' && hour === 12) {
    hour = 0
  }
  const time = `${String(hour).padStart(2, '0')}:${minute}`
  return isShopPickupTime(time) ? time : null
}

export function parsePendingChatUpdate(lastAssistant: string): ChatPendingUpdate | null {
  const match = lastAssistant.match(UPDATE_PENDING_RE)
  if (!match?.[1] || !match[2] || !match[3] || !match[4]) {
    return null
  }
  return { code: match[1], startsOn: match[2], pickupTime: match[3], endsOn: match[4] }
}

export function parsePendingChatCancel(lastAssistant: string) {
  return lastAssistant.match(CANCEL_PENDING_RE)?.[1] ?? null
}

export function parseChatManageIntent(lastMessage: string, lastAssistant = '', memoryCode: string | null = null): ChatManageIntent {
  const code = extractRentalCodeFromText(lastMessage) || memoryCode
  const pendingUpdate = parsePendingChatUpdate(lastAssistant)
  const pendingCancel = parsePendingChatCancel(lastAssistant)
  const text = normalize(lastMessage)

  if (pendingCancel || pendingUpdate) {
    if (DECLINE_RE.test(text) && !YES_RE.test(text)) {
      return { kind: 'decline', code: pendingCancel || pendingUpdate?.code || code }
    }
    if (pendingCancel && (text === normalize(CHAT_CANCEL_CONFIRM) || YES_RE.test(text))) {
      return { kind: 'confirm-cancel', code: pendingCancel }
    }
    if (pendingUpdate && (text === normalize(CHAT_UPDATE_CONFIRM) || YES_RE.test(text))) {
      return { kind: 'confirm-update', code: pendingUpdate.code }
    }
  }

  if (CANCEL_RE.test(lastMessage)) {
    return { kind: code || BOOKING_REF_RE.test(lastMessage) ? 'cancel' : 'stop', code }
  }
  if (UPDATE_RE.test(lastMessage) && (code || BOOKING_REF_RE.test(lastMessage) || /\b(my|the) (dates?|schedule|pickup|return)\b/i.test(lastMessage))) {
    return { kind: 'update', code }
  }
  return { kind: 'none', code }
}

export function chatBookingIsOpen(status: string) {
  return OPEN.has(status)
}

export function chatBookingCanCancel(status: string) {
  return CANCELABLE.has(status)
}

export function chatManageSignInReply(action: 'change' | 'cancel') {
  return action === 'cancel'
    ? 'Sign in with the email on the booking, then ask me again to cancel it. I only cancel a booking for the signed-in customer who owns it.'
    : 'Sign in with the email on the booking, then ask me again to change it. I only update a booking for the signed-in customer who owns it.'
}

export function chatManageSignInActions(): ChatBookingAction[] {
  return [
    { kind: 'view', label: 'Sign in', to: '/login' },
    { kind: 'view', label: 'Create account', to: '/register' },
  ]
}

export function chatManageStopReply() {
  return 'Okay. I have not saved or cancelled a booking. Tell me if you want to book later.'
}

export function chatManageDeclineReply(code: string | null) {
  return code
    ? `Okay, I left booking ${code} as it is.`
    : 'Okay, I left the booking as it is.'
}

export function chatManageMissingReply(kind: 'cancel' | 'update') {
  return kind === 'cancel'
    ? 'I could not find an open booking on this account. Send the booking code if you want me to cancel one.'
    : 'I could not find a draft booking on this account. Send the booking code if you want me to change the dates.'
}

export function chatManageChooseReply(codes: string[], kind: 'cancel' | 'update') {
  const verb = kind === 'cancel' ? 'cancel' : 'change'
  return `You have more than one open booking: ${codes.join(', ')}. Reply with the booking code you want to ${verb}.`
}

export function chatBookingSummary(rental: Pick<PublicRental, 'code' | 'status' | 'startsOn' | 'endsOn' | 'pickupTime' | 'items'>) {
  const kit = rental.items[0]?.product.name || 'the kit'
  const clock = formatPickupClock(chatPickupTimeOnBooking(rental.pickupTime))
  return `${rental.code} · ${kit} · ${formatBookingDate(rental.startsOn)} ${clock} to ${formatBookingDate(rental.endsOn)} ${clock} · ${rental.status.replaceAll('_', ' ')}`
}

export function chatCancelBlockedReply(rental: Pick<PublicRental, 'code' | 'status'>) {
  if (rental.status === 'cancelled') {
    return `Booking ${rental.code} is already cancelled.`
  }
  return `Booking ${rental.code} can no longer be cancelled here because it is ${rental.status.replaceAll('_', ' ')}. Message us on Facebook with the booking code if you need the shop to review it. A paid down payment is not refundable once the rental is booked.`
}

export function chatCancelAskReply(rental: Pick<PublicRental, 'code' | 'status' | 'startsOn' | 'endsOn' | 'pickupTime' | 'items'>) {
  return `${chatBookingSummary(rental)}. Cancelling releases those dates. Please confirm cancellation of booking ${rental.code}. Reply ${CHAT_CANCEL_CONFIRM} to cancel, or say no to keep it.`
}

export function chatCancelledReply(code: string) {
  return `Booking ${code} is cancelled. Those dates are free again. Tell me if you want to book a different kit or dates.`
}

export function chatUpdateBlockedReply(rental: Pick<PublicRental, 'code' | 'status'>) {
  return `I can change dates on a draft booking. ${rental.code} is ${rental.status.replaceAll('_', ' ')}, so the shop has to change a submitted booking. Message us on Facebook with the booking code.`
}

export function chatUpdateAskDatesReply(rental: Pick<PublicRental, 'code' | 'status' | 'startsOn' | 'endsOn' | 'pickupTime' | 'items'>) {
  return `${chatBookingSummary(rental)}. Reply with the new pickup and return dates. You can also name a pickup time, such as 2:00 PM.`
}

export function chatUpdateUnavailableReply(preview: Pick<RentalReschedulePreview, 'startsOn' | 'endsOn' | 'pickupTime'>) {
  const clock = formatPickupClock(preview.pickupTime)
  return `${formatBookingDate(preview.startsOn)} ${clock} to ${formatBookingDate(preview.endsOn)} ${clock} is not free for this kit. Reply with other dates.`
}

export function chatUpdateAskConfirmReply(
  rental: Pick<PublicRental, 'code' | 'startsOn' | 'endsOn' | 'pickupTime'>,
  preview: Pick<RentalReschedulePreview, 'startsOn' | 'endsOn' | 'pickupTime' | 'days' | 'totalAmount' | 'depositAmount'>,
) {
  const fromClock = formatPickupClock(chatPickupTimeOnBooking(rental.pickupTime))
  const toClock = formatPickupClock(preview.pickupTime)
  const dayLabel = preview.days === 1 ? '1 day' : `${preview.days} days`
  const due = formatMoney(preview.totalAmount + preview.depositAmount)
  return [
    `Booking ${rental.code} is now ${formatBookingDate(rental.startsOn)} ${fromClock} to ${formatBookingDate(rental.endsOn)} ${fromClock}.`,
    `The new window is ${formatBookingDate(preview.startsOn)} ${toClock} to ${formatBookingDate(preview.endsOn)} ${toClock}, ${dayLabel}. Total to pay would be ${due}.`,
    `Please confirm the booking update for ${rental.code}: pickup ${preview.startsOn} ${preview.pickupTime}, return ${preview.endsOn}. Reply ${CHAT_UPDATE_CONFIRM} to save it, or send other dates.`,
  ].join(' ')
}

export function chatUpdatedReply(rental: Pick<PublicRental, 'code' | 'startsOn' | 'endsOn' | 'pickupTime' | 'totalAmount' | 'depositAmount'>) {
  const clock = formatPickupClock(chatPickupTimeOnBooking(rental.pickupTime))
  const due = formatMoney(rental.totalAmount + rental.depositAmount)
  return `Booking ${rental.code} is updated to ${formatBookingDate(rental.startsOn)} ${clock} to ${formatBookingDate(rental.endsOn)} ${clock}. Total to pay is ${due}.`
}

export function chatUpdateRange(input: {
  startsOn: string | null
  endsOn: string | null
  days: number | null
  bookingStartsOn: string
  bookingEndsOn: string
}) {
  if (!input.startsOn && !input.endsOn && !input.days) {
    return null
  }
  const startsOn = input.startsOn || input.bookingStartsOn
  let endsOn = input.endsOn
  if (!endsOn && input.days) {
    endsOn = addCalendarDays(startsOn, Math.max(1, input.days))
  }
  if (!endsOn) {
    endsOn = input.startsOn ? addCalendarDays(startsOn, 1) : input.bookingEndsOn
  }
  if (endsOn <= startsOn) {
    endsOn = addCalendarDays(startsOn, 1)
  }
  return { startsOn, endsOn }
}

export function chatManageActions(rental: Pick<PublicRental, 'code' | 'status'>): ChatBookingAction[] {
  return [
    { kind: 'view', label: 'Open booking', to: `/rentals/${rental.code}` },
    ...(rental.status === 'draft' ? [{ kind: 'reply' as const, label: 'Change dates', to: 'Change my booking dates' }] : []),
    ...(chatBookingCanCancel(rental.status) ? [{ kind: 'reply' as const, label: 'Cancel booking', to: 'Cancel my booking' }] : []),
  ].slice(0, 3)
}
