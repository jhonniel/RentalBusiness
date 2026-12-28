import type { MaintenanceChatAction } from '~/types/maintenance'
import type { PublicRental, RentalQuote } from '~/types/rental'
import { FACEBOOK_URL } from './constants'
import { formatMoney } from './currency'
import { formatBookingDate } from './datetime'
import { formatPickupClock } from './rental-window'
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

const CREATE_RE = /\b((then |please )?book(ed)? (this|it|now|that|for me)|i want to book|reserve (this|it)|confirm (the )?booking|create (the )?booking|go ahead and book|yes[, ]?book(ed)?|ok[, ]?book(ed)?|okay[, ]?book(ed)?|save (the |my )?booking)\b/i
const NEXT_STEPS_RE = /\b(waiver|upload id|id (link|photo|photos)|identity|verify|verification|payment link|pay (link|now|booking)|send (me )?(the )?(waiver|id|payment|links?)|my booking|booking (code|link|details)|next step|finish (my |the )?booking)\b/i
const WAIVER_RE = /\bwaiver\b/i
const ID_RE = /\b(upload id|id (link|photo|photos)|identity|verify|verification)\b/i
const PAY_RE = /\b(payment link|pay (link|now|booking)|final payment)\b/i
const CODE_RE = /\b((?:JRY|LUM)-\d{8}-\d+)\b/i
const EMAIL_RE = /\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/i
const EMAIL_GLOBAL_RE = /\b([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})\b/gi
const CONFIRM_ACCOUNT_EMAIL_RE = /\b(use (that|my|the) (email|account)|yes[, ]?(use|confirm)|that('s| is) (fine|correct|right)|confirm( that)? email)\b/i
const CHANGE_EMAIL_RE = /\b((can|could|may) i )?(please )?(change|update|correct|switch|replace|edit) (my |the |that |this )?e-?mail\b|\b(new|different|another) e-?mail\b|\be-?mail (to|is|should be|as)\b/i
const CHANGE_PHONE_RE = /\b((can|could|may) i )?(please )?(change|update|correct|switch|replace|edit) (my |the |that |this )?(phone|number|mobile)\b|\b(new|different|another) (phone|number|mobile)\b/i

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim()
}

export function extractRentalCodeFromText(text: string) {
  const match = text.match(CODE_RE)
  const code = match?.[1]?.toUpperCase() ?? null
  return code && isRentalCode(code) ? code : null
}

/** Example addresses used in assistant prompts — never treat as the visitor's contact. */
const EXAMPLE_EMAILS = new Set([
  'you@gmail.com',
  'name@email.com',
  'customer@example.com',
])
/** Reserved demo numbers from older prompts — ignore if they still appear in history. */
const EXAMPLE_PHONES = new Set(['09170000000'])

export function isPlausibleEmail(email: string) {
  const value = email.trim().toLowerCase()
  if (!value || EXAMPLE_EMAILS.has(value) || value.includes('..')) {
    return false
  }
  const at = value.indexOf('@')
  if (at <= 0 || at !== value.lastIndexOf('@')) {
    return false
  }
  const local = value.slice(0, at)
  const domain = value.slice(at + 1)
  if (!local || !domain || !domain.includes('.')) {
    return false
  }
  if (local.startsWith('.') || local.endsWith('.') || domain.startsWith('.') || domain.endsWith('.')) {
    return false
  }
  return true
}

/** Latest valid email in the text (so corrections replace earlier typos). */
export function extractEmailFromText(text: string) {
  const matches = [...text.matchAll(EMAIL_GLOBAL_RE)]
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const email = matches[i]?.[1]?.trim().toLowerCase() ?? null
    if (email && isPlausibleEmail(email)) {
      return email
    }
  }
  return null
}

/** Raw email-shaped token that failed validation (e.g. gmail..com). */
export function extractInvalidEmailAttempt(text: string) {
  const matches = [...text.matchAll(EMAIL_GLOBAL_RE)]
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const email = matches[i]?.[1]?.trim().toLowerCase() ?? null
    if (email && !isPlausibleEmail(email)) {
      return email
    }
  }
  return null
}

export function wantsChangeGuidedEmail(text: string) {
  return CHANGE_EMAIL_RE.test(text)
}

export function wantsChangeGuidedPhone(text: string) {
  return CHANGE_PHONE_RE.test(text)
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

  // Unsigned draft: booking ID for Facebook + waiver link to finish.
  if (rental.status === 'draft' && !rental.waiver) {
    const waiverLead = options.justCreated
      ? `Waiver link to finish your booking: ${paths.waiver}`
      : `Sign the waiver here: ${paths.waiver}`
    const after: string[] = []
    if (!rental.identity) {
      after.push(`upload your ID and selfie (${paths.verify})`)
    }
    after.push('submit the request from your booking')
    after.push('the shop will confirm')
    after.push(`then you can pay (${paths.pay})`)
    return [
      opening,
      credentials,
      options.justCreated ? chatFacebookHandoffLine(rental.code) : null,
      waiverLead,
      `After you sign, ${after.join(', ')}.`,
      'Next: send your Booking ID on Facebook, then sign the waiver.',
    ].filter(Boolean).join(' ')
  }

  const steps: string[] = []
  if (rental.status === 'draft' && !rental.identity) {
    steps.push(`1) Upload your ID and selfie: ${paths.verify}`)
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
  return 'I can book this here in chat. Reply with your email, full name, and mobile number, then confirm and I will send the waiver link and Booking ID for Facebook.'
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
  return 'What email should receive the kit login credentials? Reply with your full email address.'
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

/** Admin shop chat: book a draft for a customer and return the guest waiver link. */
export type AdminShopBookKind = 'none' | 'collect' | 'confirm' | 'create'

export interface AdminShopBookIntent {
  kind: AdminShopBookKind
  active: boolean
}

export interface AdminShopBookContact {
  firstName: string
  lastName: string
  phone: string
  email: string
}

const SHOP_BOOK_RE = /\b(book for (them|the customer|a customer|the client|a client|this customer|walk[- ]?in)|create (a )?(booking|rental) for|shop book|walk[- ]?in booking|book (this |it )?(for|as) (a )?walk[- ]?in|send (them )?(the )?waiver (link|invite)?)\b/i
const SHOP_BOOK_CONFIRM_RE = /\b(yes|yep|yeah|go ahead|book it|create it|confirm|do it|save it|send (the )?waiver|create (the )?booking)\b/i
const PHONE_RE = /\b(?:\+?63|0)?9\d{2}[-.\s]?\d{3}[-.\s]?\d{4}\b/
/** Only explicit name labels — never bare "for …" (that matched "for me can i book"). */
const NAME_RE = /\b(?:(?:my name|full name|customer|client|renter|name)\s*(?:is|:)\s*|i am\s+|i'm\s+)([A-Za-z][A-Za-z'.-]*(?:\s+[A-Za-z][A-Za-z'.-]*){1,3})\b/i
const NAME_STOP = new Set([
  'email', 'phone', 'call', 'tomorrow', 'today', 'walk', 'in', 'customer', 'client',
  'me', 'my', 'i', 'can', 'book', 'that', 'this', 'want', 'rent', 'yes', 'please',
  'the', 'a', 'an', 'to', 'from', 'and', 'or', 'with', 'kit', 'mini', 'starlink',
  'save', 'draft', 'create', 'booking', 'waiver', 'link', 'facebook',
  'ok', 'okay', 'sure', 'yep', 'yeah', 'all', 'correct', 'good', 'right', 'confirm',
  'confirmed', 'change', 'something', 'details', 'proceed', 'agree', 'finish',
])
/**
 * Date wording is never a person's name ("a week from this Friday, 2 days").
 * Month names and Filipino day names stay out: April, May, June, Domingo, and Sabado are real names.
 */
const NAME_DATE_WORD_RE = /\b(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(tues?|wed|thur?s?|fri|sat|week|weeks|weekend|day|days|night|nights|month|months|next|until|till|tonight|tmrw|bukas|ugma|karon|ngayon|hangtod|hanggang|semana|sunod|susunod)\b/i

export function isAdminShopBookConversation(lastMessage: string, conversation = lastMessage) {
  return SHOP_BOOK_RE.test(lastMessage) || SHOP_BOOK_RE.test(conversation)
}

export function isAdminShopBookConfirm(text: string) {
  return SHOP_BOOK_CONFIRM_RE.test(normalize(text))
}

export function extractPhoneFromText(text: string) {
  const match = text.match(PHONE_RE)
  const phone = match?.[0]?.replace(/[-.\s]/g, '') ?? null
  if (!phone || EXAMPLE_PHONES.has(phone)) {
    return null
  }
  return phone
}

/** The assistant's question that a bare "Juan Dela Cruz" or "Jhan" answers. */
export function asksForGuestName(text: string) {
  return /\b(first and last name|your last name)\b/i.test(text)
}

/**
 * `bare: false` keeps only labelled names ("my name is …"), for replies that were not answering
 * the name question — otherwise "the internet one" would be read as a person.
 */
export function extractPersonNameFromText(
  text: string,
  options: { bare?: boolean } = {},
): { firstName: string, lastName: string } | null {
  // Confirm / change chips must never be scraped as a customer name ("yes, all correct" → all/correct).
  const trimmed = text.trim()
  if (
    trimmed.length <= 64
    && !NAME_RE.test(trimmed)
    && (isGuidedChatBookConfirm(trimmed) || wantsChangeGuidedEmail(trimmed) || wantsChangeGuidedPhone(trimmed) || wantsChangeGuidedDetails(trimmed))
  ) {
    return null
  }
  // Strip emails/phones first so local-parts are not treated as name tokens.
  const cleaned = text
    .replace(EMAIL_RE, ' ')
    .replace(PHONE_RE, ' ')
    .replace(/\b(?:email|phone|call)\b/gi, ' ')
  const match = cleaned.match(NAME_RE)
  const raw = match?.[1]?.trim()
  if (raw) {
    const parts = raw.split(/\s+/).filter(part => part && !NAME_STOP.has(part.toLowerCase()))
    if (parts.length >= 2) {
      return {
        firstName: parts[0]!,
        lastName: parts.slice(1).join(' '),
      }
    }
  }

  if (options.bare === false) {
    return null
  }

  // Bare "Juan Dela Cruz" reply when chat asked for a name (2–4 name tokens only).
  const loose = cleaned.replace(/[^a-zA-Z'.-\s]/g, ' ').replace(/\s+/g, ' ').trim()
  const looseParts = loose.split(/\s+/).filter(part => part && !NAME_STOP.has(part.toLowerCase()))
  if (
    looseParts.length >= 2
    && looseParts.length <= 4
    && looseParts.every(part => /^[A-Za-z][A-Za-z'.-]*$/.test(part))
    && !/\b(book|reserve|rent|tomorrow|today|starlink|drone)\b/i.test(loose)
    && !NAME_DATE_WORD_RE.test(loose)
    && !/\d/.test(cleaned)
  ) {
    return {
      firstName: looseParts[0]!,
      lastName: looseParts.slice(1).join(' '),
    }
  }

  return null
}

/** Single given name when the guest replies with only "Jhan" during the name step. */
export function extractGuidedGivenName(text: string): string | null {
  const trimmed = text.trim()
  if (!/^[A-Za-z][A-Za-z'.-]{0,39}$/.test(trimmed)) {
    return null
  }
  if (NAME_STOP.has(trimmed.toLowerCase()) || NAME_DATE_WORD_RE.test(trimmed)) {
    return null
  }
  if (isGuidedChatBookConfirm(trimmed) || wantsChangeGuidedDetails(trimmed)) {
    return null
  }
  return trimmed
}

/** Ignore contact typed before the latest "change my name/email/phone" request. */
export function sliceTextAfterLastChange(conversation: string, field: 'name' | 'email' | 'phone') {
  const pattern = field === 'name'
    ? /\bchange (the |my |that |this )?name\b/gi
    : field === 'email'
      ? /\bchange (the |my |that |this )?e-?mail\b/gi
      : /\bchange (the |my |that |this )?(phone|number|mobile)\b/gi
  const matches = [...conversation.matchAll(pattern)]
  const last = matches[matches.length - 1]
  if (last?.index == null) {
    return conversation
  }
  return conversation.slice(last.index + last[0].length)
}

export function chatGuidedAskLastNameReply(firstName: string) {
  return `Thanks ${firstName} — what is your last name?`
}

/** Prefer user turns only so assistant examples are not scraped as contact details. */
export function extractContactFromUserMessages(messages: Array<{ role: string, content: string }>): AdminShopBookContact {
  const userText = messages
    .filter(message => message.role === 'user')
    .map(message => message.content)
    .join('\n')
  return extractAdminShopBookContact(userText)
}

export function extractAdminShopBookContact(conversation: string): AdminShopBookContact {
  const name = extractPersonNameFromText(conversation)
  return {
    firstName: name?.firstName || '',
    lastName: name?.lastName || '',
    phone: extractPhoneFromText(conversation) || '',
    email: extractEmailFromText(conversation) || '',
  }
}

export function parseAdminShopBookIntent(
  lastMessage: string,
  conversation: string,
  slotsReady: boolean,
): AdminShopBookIntent {
  const active = isAdminShopBookConversation(lastMessage, conversation)
  if (!active) {
    return { kind: 'none', active: false }
  }
  if (!slotsReady) {
    return { kind: 'collect', active: true }
  }
  if (isAdminShopBookConfirm(lastMessage)) {
    return { kind: 'create', active: true }
  }
  return { kind: 'confirm', active: true }
}

export function chatAdminShopAskKitReply() {
  return 'Which kit should I book for the customer? Name the equipment (for example Starlink Mini), then the pickup and return dates.'
}

export function chatAdminShopAskDatesReply(kitName: string) {
  return `Which pickup and return dates for ${kitName}? You can also add the customer name, phone, or email — or say "walk-in" and I will create the draft without contact details.`
}

export function chatAdminShopConfirmReply(input: {
  kitName: string
  startsOn: string
  endsOn: string
  pickupTime: string
  contact: AdminShopBookContact
}) {
  const who = input.contact.firstName && input.contact.lastName
    ? `${input.contact.firstName} ${input.contact.lastName}`
    : 'a walk-in customer'
  const bits = [
    `Ready to create a draft for ${input.kitName} from ${formatBookingDate(input.startsOn)} to ${formatBookingDate(input.endsOn)} (pickup ${input.pickupTime}) for ${who}.`,
  ]
  if (input.contact.email) {
    bits.push(`Waiver invite will email ${input.contact.email} when possible.`)
  }
  else {
    bits.push('No customer email yet — I will give you the waiver link to copy.')
  }
  bits.push('Reply "yes" or "create the booking" to save it and get the waiver link.')
  return bits.join(' ')
}

export function chatAdminShopCreatedReply(input: {
  code: string
  kitName: string
  startsOn: string
  endsOn: string
  pickupTime: string
  waiverUrl: string | null
  emailSent: boolean
  email?: string | null
}) {
  const opening = `Draft booking ${input.code} is ready for ${input.kitName} from ${formatBookingDate(input.startsOn)} to ${formatBookingDate(input.endsOn)} (pickup ${input.pickupTime}).`
  if (!input.waiverUrl) {
    return `${opening} I could not mint a waiver link just now — open the booking in Admin to send one.`
  }
  if (input.emailSent && input.email) {
    return `${opening} I emailed the waiver link to ${input.email}. You can also copy it: ${input.waiverUrl}`
  }
  return `${opening} Send this waiver link to the customer (Messenger/SMS/email): ${input.waiverUrl}`
}

export function chatAdminShopBookingActions(rentalUuid: string): MaintenanceChatAction[] {
  return [{
    kind: 'view',
    label: 'Open booking',
    to: `/admin/rentals/${rentalUuid}`,
  }]
}

/** Guest + customer guided book: email required, bookable kits only, waiver + Facebook handoff. */
export type GuidedChatBookKind = 'none' | 'collect' | 'confirm' | 'create'

export interface GuidedChatBookIntent {
  kind: GuidedChatBookKind
  active: boolean
}

export interface GuidedChatBookContact {
  firstName: string
  lastName: string
  phone: string
  email: string
  nameFromProfile: boolean
  /** Guest chose to keep the name already on that email account. */
  nameDeferred: boolean
}

export interface GuidedChatBookSlots {
  contact: GuidedChatBookContact
  productSlug: string | null
  kitName: string | null
  startsOn: string | null
  endsOn: string | null
  pickupTime: string | null
  quantity: number
}

const GUIDED_BOOK_RE = /\b((can|could) (you|u) book|book me( a| an| the)?|(then |please )?book(ed)? (this|it|now|that|for me)|yes[, ]?book(ed)?|ok[, ]?book(ed)?|okay[, ]?book(ed)?|i want to book|i('d| would) like to book|reserve (this|it)|start (a |my )?booking|help me book)\b/i
const GUIDED_CONFIRM_RE = /\b(yes|yep|yeah|ok|okay|sure|confirmed|confirm|all correct|all good|all right|all ok|looks good|look good|thats correct|that is correct|thats right|that is right|thats fine|that is fine|everything is correct|everything correct|everything looks good|go ahead|book it|create it|do it|save it|create the booking|create booking|finish|proceed|agree)\b/i
const GUIDED_CHANGE_DETAILS_RE = /\b((can|could|may) i )?(please )?(change|update|edit|fix)( something| anything| details?| (my |the |that |this )?(kit|dates?|email|e-mail|name|phone|number|mobile|booking))?\b|\bcorrect (my|the|this|that)\b|\bi want to change\b|\b(wrong|incorrect|not (right|correct)|mistake)\b/i
const USE_NAME_ON_FILE_RE = /\b(use (the |my )?(existing )?name( on file)?|same as before|keep (my |the )?name|on file|skip name)\b/i

export type GuidedChangeField = 'kit' | 'dates' | 'email' | 'name' | 'phone' | 'ask'

export const GUIDED_CONFIRM_MESSAGE = 'yes, all correct'
export const GUIDED_CHANGE_MESSAGE = 'I want to change something'
export const GUIDED_BOOK_HERE_MESSAGE = 'Book this for me'

/** Shown under an available quote so the visitor can finish the booking inside the chat. */
export function chatBookHereActions(): MaintenanceChatAction[] {
  return [{ kind: 'reply', label: 'Book here in chat', to: GUIDED_BOOK_HERE_MESSAGE }]
}

/** The review the visitor must see before a booking is saved. */
export function isGuidedReviewPrompt(text: string) {
  return /please review your booking details/i.test(text)
}

/** A reply that already told the visitor the price for the kit and dates. */
export function isChatPriceReply(text: string) {
  return /\btotal to pay\b/i.test(text)
}

/** A shop question or availability check should be answered even if a booking review is already open. */
export function isGuidedSideQuestion(text: string) {
  if (
    isGuidedChatBookConfirm(text)
    || wantsChangeGuidedDetails(text)
    || Boolean(parseGuidedChangeRequest(text))
    || Boolean(extractEmailFromText(text))
    || Boolean(extractPhoneFromText(text))
    || GUIDED_BOOK_RE.test(text)
  ) {
    return false
  }
  if (/\b(check|available|availability|free|how much|price)\b/i.test(text) && !/\b(book|reserve)\b/i.test(text)) {
    return true
  }
  return /\b(where|location|address|located|how do i|what equipment|payment methods?|how (do|can) i pay|deposit|late fee|refund)\b/i.test(text)
    && !/\b(book|reserve)\b/i.test(text)
}

export function isGuidedChatBookConversation(lastMessage: string, conversation = lastMessage) {
  if (isAdminShopBookConversation(lastMessage, conversation) || isGuidedSideQuestion(lastMessage)) {
    return false
  }
  // Guest/customer book phrases stay in guided chat collect (email required in-thread).
  if (
    GUIDED_BOOK_RE.test(lastMessage)
    || GUIDED_BOOK_RE.test(conversation)
    || CREATE_RE.test(lastMessage)
    || CREATE_RE.test(conversation)
  ) {
    return true
  }
  const hasBookingContext = /\b(from |pickup|starlink|drone|kit|mini|booking details|deposit|available|rental:|total to pay|please review)\b/i.test(conversation)
  // Keep confirm/change turns alive if the original "book me" line aged out of the 12-message window.
  // Kit/dates/quote context is enough — do not require email (guest may still be collecting contact).
  if (
    (isGuidedChatBookConfirm(lastMessage) || wantsChangeGuidedDetails(lastMessage) || Boolean(parseGuidedChangeRequest(lastMessage)))
    && hasBookingContext
  ) {
    return true
  }
  // Keep collecting after we already asked for email/name/phone/preview (short replies like "jhan").
  if (
    hasBookingContext
    && /\b(first and last name|reply with your email|email address you want|11-digit mobile|what mobile number|please review your booking|sure — what|confirm details|which kit would you like to book|which pickup and return dates)\b/i.test(conversation)
  ) {
    return true
  }
  return false
}

/** Continue guided book when memory still has kit/dates and this turn is a collect/confirm/change reply. */
export function isGuidedChatBookMemoryContinue(
  lastMessage: string,
  memory: { productSlug?: string | null, startsOn?: string | null, email?: string | null, phone?: string | null, firstName?: string | null } | null | undefined,
  conversation = lastMessage,
) {
  if (!memory?.productSlug || !memory.startsOn) {
    return false
  }
  if (isAdminShopBookConversation(lastMessage, conversation) || isGuidedSideQuestion(lastMessage)) {
    return false
  }
  if (
    isGuidedChatBookConfirm(lastMessage)
    || wantsChangeGuidedDetails(lastMessage)
    || Boolean(parseGuidedChangeRequest(lastMessage))
    || Boolean(extractEmailFromText(lastMessage))
    || Boolean(extractPhoneFromText(lastMessage))
    || Boolean(extractGuidedGivenName(lastMessage))
    || Boolean(extractPersonNameFromText(lastMessage))
    || /\bchange (the |my |that |this )?(name|e-?mail|phone|dates?|kit)\b/i.test(conversation)
  ) {
    return true
  }
  return false
}

export function isGuidedChatBookConfirm(text: string) {
  const normalized = normalize(text)
  return GUIDED_CONFIRM_RE.test(normalized)
    || normalized === normalize(GUIDED_CONFIRM_MESSAGE)
}

export function wantsChangeGuidedDetails(text: string) {
  // "all correct" / "that's correct" are confirmations, not edit requests.
  if (isGuidedChatBookConfirm(text)) {
    return false
  }
  if (wantsChangeGuidedEmail(text) || wantsChangeGuidedPhone(text)) {
    return true
  }
  return GUIDED_CHANGE_DETAILS_RE.test(text)
}

/** Which booking field the guest wants to change (or `ask` when unspecified). */
export function parseGuidedChangeRequest(text: string): GuidedChangeField | null {
  const trimmed = text.trim()
  // Short answers after "what should I change?"
  if (/^e-?mail$/i.test(trimmed)) {
    return 'email'
  }
  if (/^(phone|mobile|number)$/i.test(trimmed)) {
    return 'phone'
  }
  if (/^name$/i.test(trimmed)) {
    return 'name'
  }
  if (/^dates?$/i.test(trimmed)) {
    return 'dates'
  }
  if (/^(kit|equipment|device|gear)$/i.test(trimmed)) {
    return 'kit'
  }
  if (!wantsChangeGuidedDetails(text)) {
    return null
  }
  if (wantsChangeGuidedEmail(text) || /\be-?mail\b/i.test(text)) {
    return 'email'
  }
  if (wantsChangeGuidedPhone(text) || /\b(phone|mobile|number)\b/i.test(text)) {
    return 'phone'
  }
  if (/\bname\b/i.test(text)) {
    return 'name'
  }
  if (/\b(dates?|schedule|pickup|return)\b/i.test(text)) {
    return 'dates'
  }
  if (/\b(kit|equipment|device|gear|product)\b/i.test(text)) {
    return 'kit'
  }
  return 'ask'
}

export function extractGuidedChatBookContact(
  conversation: string,
  profile?: { firstName?: string | null, lastName?: string | null, phone?: string | null, email?: string | null } | null,
): GuidedChatBookContact {
  const nameDeferred = USE_NAME_ON_FILE_RE.test(normalize(conversation))
  // Strip "name on file" phrasing so it is not parsed as a person name.
  const contactText = nameDeferred
    ? conversation.replace(USE_NAME_ON_FILE_RE, ' ')
    : conversation
  const fromText = extractAdminShopBookContact(contactText)
  const profileFirst = profile?.firstName?.trim() || ''
  const profileLast = profile?.lastName?.trim() || ''
  const hasProfileName = Boolean(profileFirst && profileLast)
  const firstName = fromText.firstName || profileFirst
  const lastName = fromText.lastName || profileLast
  return {
    firstName,
    lastName,
    phone: fromText.phone || profile?.phone?.trim() || '',
    email: fromText.email || profile?.email?.trim().toLowerCase() || '',
    nameFromProfile: hasProfileName && !fromText.firstName,
    nameDeferred: nameDeferred && !fromText.firstName,
  }
}

export function guidedChatBookMissing(slots: GuidedChatBookSlots): 'kit' | 'dates' | 'email' | 'name' | 'phone' | null {
  if (!slots.productSlug) {
    return 'kit'
  }
  if (!slots.startsOn || !slots.endsOn || !slots.pickupTime) {
    return 'dates'
  }
  if (!slots.contact.email) {
    return 'email'
  }
  const hasName = Boolean(slots.contact.firstName && slots.contact.lastName)
  if (!hasName && !slots.contact.nameFromProfile && !slots.contact.nameDeferred) {
    return 'name'
  }
  if (!slots.contact.phone) {
    return 'phone'
  }
  return null
}

export function parseGuidedChatBookIntent(
  lastMessage: string,
  conversation: string,
  slotsReady: boolean,
  options: { forceActive?: boolean } = {},
): GuidedChatBookIntent {
  const active = options.forceActive || isGuidedChatBookConversation(lastMessage, conversation)
  if (!active) {
    return { kind: 'none', active: false }
  }
  if (!slotsReady || wantsChangeGuidedDetails(lastMessage)) {
    return { kind: 'collect', active: true }
  }
  // Preview first; only create after an explicit confirmation.
  if (isGuidedChatBookConfirm(lastMessage)) {
    return { kind: 'create', active: true }
  }
  return { kind: 'confirm', active: true }
}

/** First guided reply when kit + dates are known: availability, rental, deposit, then ask email. */
export function chatGuidedAvailabilityProceedReply(quote: Pick<RentalQuote, 'product' | 'startsOn' | 'endsOn' | 'pickupTime' | 'days' | 'lineTotal' | 'depositAmount' | 'canFulfill' | 'quantity' | 'available'>) {
  const start = formatBookingDate(quote.startsOn)
  const end = formatBookingDate(quote.endsOn)
  const clock = formatPickupClock(quote.pickupTime)
  const window = `${start} ${clock} to ${end} ${clock}`
  const dayLabel = quote.days === 1 ? '1 day' : `${quote.days} days`
  const rental = formatMoney(quote.lineTotal)
  const due = formatMoney(quote.lineTotal + quote.depositAmount)
  const deposit = formatMoney(quote.depositAmount)
  const name = quote.product.name

  if (quote.canFulfill) {
    return `Yes — ${name} is available from your preferred dates (${window}, ${dayLabel}). The rental is ${rental}. The deposit is ${deposit}. Total to pay is ${due}. If you want to proceed, reply with your email address.`
  }

  if (quote.quantity > 1 && quote.available > 0) {
    return `Only ${quote.available} unit${quote.available === 1 ? '' : 's'} of ${name} ${quote.available === 1 ? 'is' : 'are'} free for ${window}. The rental would be ${rental} with a ${deposit} deposit. Reply with other dates, or say you want ${quote.available} unit${quote.available === 1 ? '' : 's'} and your email to proceed.`
  }

  return `${name} is not available for ${window} (${dayLabel}) — those dates are already booked or blocked. If it frees up, the rental would be ${rental} with a ${deposit} deposit. Reply with other dates you prefer.`
}

export function chatGuidedAskEmailReply() {
  return 'If you want to proceed, reply with your email address.'
}

export function chatGuidedAskNewEmailReply() {
  return 'Sure — reply with the email address you want to use for this booking.'
}

export function chatGuidedInvalidEmailReply(attempt?: string | null) {
  if (attempt) {
    return `That email (${attempt}) does not look valid — check for typos like a double dot. Reply with your correct email address.`
  }
  return 'That email does not look valid. Reply with your correct email address.'
}

export function chatGuidedAskNameReply(email: string) {
  return `Thanks — I have ${email}. What is your first and last name? Reply like: my name is Juan Dela Cruz.`
}

export function chatGuidedAskPhoneReply() {
  return 'What mobile number should we use for this booking? Reply with your 11-digit mobile number.'
}

export function chatGuidedAskNewPhoneReply() {
  return 'Sure — reply with the mobile number you want to use for this booking.'
}

export function chatGuidedUsingProfileNameReply(fullName: string) {
  return `Using your name on file: ${fullName}. The shop can still update it later if needed.`
}

export function chatGuidedAskKitReply(bookableNames: string[]) {
  if (!bookableNames.length) {
    return 'Which kit would you like to book? Name the equipment that is open for booking.'
  }
  if (bookableNames.length === 1) {
    return `Which kit would you like to book? Right now you can book ${bookableNames[0]}.`
  }
  const listed = bookableNames.slice(0, 5).join(', ')
  return `Which kit would you like to book? Available now: ${listed}.`
}

export function chatGuidedAskDatesReply(kitName: string) {
  return `Which pickup and return dates for ${kitName}? You can also add your phone number.`
}

export function chatGuidedAskWhatToChangeReply() {
  return 'Sure — what should I change? Reply with kit, dates, email, name, or phone.'
}

export function chatGuidedConfirmReply(input: {
  kitName: string
  startsOn: string
  endsOn: string
  pickupTime: string
  contact: GuidedChatBookContact
  lineTotal?: number | null
  depositAmount?: number | null
  days?: number | null
}) {
  const who = `${input.contact.firstName} ${input.contact.lastName}`.trim()
  const dayLabel = input.days === 1 ? '1 day' : input.days ? `${input.days} days` : null
  const money = input.lineTotal != null && input.depositAmount != null
    ? [
        `Rental: ${formatMoney(input.lineTotal)}`,
        `Deposit: ${formatMoney(input.depositAmount)}`,
        `Total to pay: ${formatMoney(input.lineTotal + input.depositAmount)}`,
      ]
    : []
  return [
    'Please review your booking details before I save it:',
    `Kit: ${input.kitName}`,
    `Dates: ${formatBookingDate(input.startsOn)} to ${formatBookingDate(input.endsOn)} (pickup ${input.pickupTime})${dayLabel ? ` · ${dayLabel}` : ''}`,
    `Name: ${who || '—'}`,
    `Email: ${input.contact.email}`,
    `Phone: ${input.contact.phone || '—'}`,
    ...money,
    'Reply yes / ok / all correct, or tap Confirm details. To edit, say what to change (kit, dates, email, name, or phone).',
  ].join('\n\n')
}

export function chatGuidedConfirmActions(): MaintenanceChatAction[] {
  return [
    { kind: 'reply', label: 'Confirm details', to: GUIDED_CONFIRM_MESSAGE },
    { kind: 'reply', label: 'Change something', to: GUIDED_CHANGE_MESSAGE },
  ]
}

export function chatGuidedCreatedReply(input: {
  code: string
  kitName: string
  startsOn: string
  endsOn: string
  pickupTime: string
  waiverUrl: string | null
  waiverEmailedOnly?: boolean
  emailSent: boolean
  loginEmailSent: boolean
  loginKind: 'temp_password' | 'magic_link' | 'none'
  email: string
}) {
  const opening = `Your booking is saved for ${input.kitName} from ${formatBookingDate(input.startsOn)} to ${formatBookingDate(input.endsOn)} (pickup ${input.pickupTime}).`
  const bookingId = [
    `Booking ID: ${input.code}`,
    'Send this code to the JRY Rentals Facebook page so we can proceed:',
    FACEBOOK_URL,
  ].join('\n')
  const waiver = input.waiverUrl
    ? `Waiver link (finish your booking):\n${input.waiverUrl}`
    : input.waiverEmailedOnly
      ? `Waiver link: I emailed it to ${input.email}. Open that email to finish your booking.`
      : 'Waiver link: I could not mint one just now — send your Booking ID on Facebook and we will help.'
  const login = input.loginEmailSent
    ? (input.loginKind === 'magic_link'
        ? `Login: I emailed a one-time sign-in link to ${input.email}.\nOpen that email to log in, then change your password on your profile.`
        : `Login: I emailed a one-time password to ${input.email}.\nSign in at /login with that password, then change it on your profile.`)
    : `Login: I could not email details to ${input.email} just now — use Forgot password on /login, or message Facebook with your Booking ID.`
  return [opening, bookingId, waiver, login].join('\n\n')
}

export function chatGuidedBookingActions(waiverUrl: string | null): MaintenanceChatAction[] {
  const actions: MaintenanceChatAction[] = [
    { kind: 'view', label: 'Sign in', to: '/login' },
    { kind: 'view', label: 'Message Facebook', to: FACEBOOK_URL },
  ]
  if (waiverUrl) {
    actions.unshift({ kind: 'view', label: 'Sign waiver', to: waiverUrl })
  }
  return actions.slice(0, 3)
}

export function chatFacebookHandoffLine(code: string) {
  return `Booking ID: ${code} — send this code to the JRY Rentals Facebook page so we can proceed: ${FACEBOOK_URL}`
}
