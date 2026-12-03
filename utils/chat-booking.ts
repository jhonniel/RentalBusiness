import type { MaintenanceChatAction } from '~/types/maintenance'
import type { PublicRental } from '~/types/rental'
import { formatMoney } from './currency'
import { formatBookingDate } from './datetime'
import {
  canCustomerPayRental,
  canSubmitRentalRequest,
  customerRentalNextLabel,
  customerRentalNextPath,
  isRentalCode,
} from './rental'

export type ChatBookingHandoffKind = 'none' | 'create' | 'next_steps'

export interface ChatBookingHandoffIntent {
  kind: ChatBookingHandoffKind
  code: string | null
  wantsWaiver: boolean
  wantsId: boolean
  wantsPay: boolean
}

const CREATE_RE = /\b(book (this|it|now)|confirm (the )?booking|create (the )?booking|go ahead and book|yes[, ]?book|save (the |my )?booking)\b/i
const NEXT_STEPS_RE = /\b(waiver|upload id|id (link|photo|photos)|identity|verify|verification|payment link|pay (link|now|booking)|send (me )?(the )?(waiver|id|payment|links?)|my booking|booking (code|link|details)|next step)\b/i
const WAIVER_RE = /\bwaiver\b/i
const ID_RE = /\b(upload id|id (link|photo|photos)|identity|verify|verification)\b/i
const PAY_RE = /\b(payment link|pay (link|now|booking)|final payment)\b/i
const CODE_RE = /\b((?:JRY|LUM)-\d{8}-\d+)\b/i
const EMAIL_RE = /\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i
const CONFIRM_ACCOUNT_EMAIL_RE = /\b(use (that|my|the) (email|account)|yes[, ]?(use|confirm)|that('s| is) (fine|correct|right)|confirm( that)? email)\b/i

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function extractRentalCodeFromText(text: string) {
  const match = text.match(CODE_RE)
  const code = match?.[1]?.toUpperCase() ?? null
  return code && isRentalCode(code) ? code : null
}

export function extractEmailFromText(text: string) {
  const match = text.match(EMAIL_RE)
  return match?.[1]?.trim().toLowerCase() ?? null
}

export function confirmsAccountEmail(text: string) {
  return CONFIRM_ACCOUNT_EMAIL_RE.test(normalize(text))
}

export function parseChatBookingHandoffIntent(lastMessage: string, conversation = lastMessage): ChatBookingHandoffIntent {
  const last = normalize(lastMessage)
  const all = normalize(conversation)
  const code = extractRentalCodeFromText(lastMessage) || extractRentalCodeFromText(conversation)
  const emailInLast = Boolean(extractEmailFromText(lastMessage))
  const priorCreate = CREATE_RE.test(all)
  const wantsCreate = CREATE_RE.test(last)
    || (priorCreate && (emailInLast || confirmsAccountEmail(lastMessage)))
  const wantsNext = NEXT_STEPS_RE.test(last) || Boolean(code)

  if (!wantsCreate && !wantsNext) {
    return {
      kind: 'none',
      code,
      wantsWaiver: false,
      wantsId: false,
      wantsPay: false,
    }
  }

  return {
    kind: wantsCreate ? 'create' : 'next_steps',
    code,
    wantsWaiver: WAIVER_RE.test(last) || WAIVER_RE.test(all),
    wantsId: ID_RE.test(last),
    wantsPay: PAY_RE.test(last),
  }
}

function primaryActionLabel(rental: Pick<PublicRental, 'code' | 'status' | 'waiver' | 'identity'>) {
  const label = customerRentalNextLabel(rental)
  if (label === 'Sign the waiver') {
    return 'Sign waiver'
  }
  if (label === 'Take ID photos') {
    return 'Upload ID'
  }
  if (label === 'Pay now') {
    return 'Pay booking'
  }
  if (label === 'Submit request') {
    return 'Open booking'
  }
  if (customerRentalNextPath(rental).endsWith('/pay')) {
    return 'Pay booking'
  }
  return 'Open booking'
}

/** One primary next-step button for the signed-in customer rental. */
export function chatRentalHandoffActions(
  rental: Pick<PublicRental, 'code' | 'status' | 'waiver' | 'identity'>,
): MaintenanceChatAction[] {
  return [{
    kind: 'view',
    label: primaryActionLabel(rental),
    to: customerRentalNextPath(rental),
  }]
}

/** All useful step paths for copy / link mode (public code only). */
export function chatRentalStepPaths(rental: Pick<PublicRental, 'code'>) {
  const code = rental.code
  return {
    waiver: `/rentals/${code}/waiver`,
    verify: `/rentals/${code}/verify`,
    pay: `/rentals/${code}/pay`,
    hub: `/rentals/${code}`,
  }
}

export function chatRentalHandoffReply(
  rental: Pick<PublicRental, 'code' | 'status' | 'waiver' | 'identity' | 'startsOn' | 'endsOn' | 'pickupTime' | 'totalAmount' | 'depositAmount' | 'items'>,
  options: { justCreated?: boolean, credentialsEmail?: string | null } = {},
) {
  const item = rental.items[0]
  const name = item?.product?.name || 'your kit'
  const qty = item && item.quantity > 1 ? `${item.quantity} × ` : ''
  const paths = chatRentalStepPaths(rental)
  const opening = options.justCreated
    ? `I saved draft booking ${rental.code} for ${qty}${name} from ${formatBookingDate(rental.startsOn)} to ${formatBookingDate(rental.endsOn)} (pickup ${rental.pickupTime}). Total ${formatMoney(rental.totalAmount)}${rental.depositAmount > 0 ? ` plus ${formatMoney(rental.depositAmount)} deposit` : ''}.`
    : `Booking ${rental.code}: ${qty}${name}, ${formatBookingDate(rental.startsOn)} to ${formatBookingDate(rental.endsOn)}, pickup ${rental.pickupTime}.`
  const credentials = options.credentialsEmail
    ? `Kit login credentials will be sent to ${options.credentialsEmail}.`
    : null

  const steps: string[] = []
  if (rental.status === 'draft' && !rental.waiver) {
    steps.push(`1) Sign the waiver: ${paths.waiver}`)
  }
  if (rental.status === 'draft' && !rental.identity) {
    steps.push(`${steps.length + 1}) Upload your ID and selfie: ${paths.verify}`)
  }
  if (canSubmitRentalRequest(rental)) {
    steps.push(`${steps.length + 1}) Submit the request from your booking: ${paths.hub}`)
  }
  if (canCustomerPayRental(rental)) {
    steps.push(`${steps.length + 1}) Pay: ${paths.pay}`)
  }
  else if (rental.status === 'pending') {
    steps.push(`${steps.length + 1}) Waiting for shop confirmation. After that, pay here: ${paths.pay}`)
  }
  else if (rental.status === 'draft') {
    steps.push(`${steps.length + 1}) Final payment opens after the shop confirms: ${paths.pay}`)
  }

  const primary = customerRentalNextLabel(rental)
  const nudge = primary
    ? `Next: ${primary.toLowerCase()}.`
    : rental.status === 'pending'
      ? 'Next: wait for the shop to confirm, then pay.'
      : 'Open your booking for the latest status.'

  return [opening, credentials, nudge, steps.length ? steps.join(' ') : null].filter(Boolean).join(' ')
}

export function chatSignInToBookReply() {
  return 'Sign in or create an account first so I can save the booking on your account and send the waiver, ID, and payment links.'
}

export function chatBookingSignInActions(bookPath?: string | null): MaintenanceChatAction[] {
  const actions: MaintenanceChatAction[] = [
    { kind: 'view', label: 'Sign in', to: '/login' },
    { kind: 'view', label: 'Create account', to: '/register' },
  ]
  if (bookPath) {
    actions.push({ kind: 'book', label: 'Open booking form', to: bookPath })
  }
  return actions.slice(0, 3)
}

export function chatMissingNameReply() {
  return 'I need your first and last name on your account before I can save the booking. Open your profile, add your name, then tell me to book again.'
}

export function chatAskEmailReply(accountEmail?: string | null) {
  if (accountEmail) {
    return `What email should receive the kit login credentials? Reply with ${accountEmail} to confirm that address, or type a different email.`
  }
  return 'What email should receive the kit login credentials? Reply with the full address (for example you@gmail.com).'
}

export function chatMissingEmailReply() {
  return chatAskEmailReply(null)
}

/** Resolve credentials email from this chat turn, earlier messages, or a confirmed account email. */
export function resolveChatCredentialsEmail(input: {
  lastMessage: string
  conversation: string
  accountEmail?: string | null
}) {
  const fromLast = extractEmailFromText(input.lastMessage)
  if (fromLast) {
    return fromLast
  }
  const fromConversation = extractEmailFromText(input.conversation)
  if (fromConversation) {
    return fromConversation
  }
  const account = input.accountEmail?.trim().toLowerCase() || null
  if (account && confirmsAccountEmail(input.lastMessage)) {
    return account
  }
  return null
}
