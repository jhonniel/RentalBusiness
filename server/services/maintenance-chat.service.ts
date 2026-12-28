import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { isUsableSecret } from '../../utils/env'
import { FREE_CHAT_AI, maintenanceAssistantPrompt, answerFromKnowledge } from '../../utils/maintenance-chat'
import type { MaintenanceChatInput } from '../../utils/maintenance-chat-validation'
import { calendarDateInZone, isPastBusinessDate } from '../../utils/datetime'
import { STOREFRONT_KIT_PRODUCTS } from '../../utils/storefront'
import {
  chatBookingPath,
  chatDatesPrompt,
  chatKitPrompt,
  chatGuidedConversationContext,
  chatQuestionContext,
  chatQuoteRange,
  formatChatAvailabilityWindow,
  formatChatQuoteAnswer,
  formatLiveAvailabilityFacts,
  parseChatQuoteIntent,
  chatNoPickupLeftTodayReply,
  chatPastDateReply,
  chatPickupTime,
  chatActionLinks,
  chatQuoteActions,
  wantsChatLink,
  type ChatBookingAction,
  type ChatKit,
} from '../../utils/chat-quote'
import {
  chatAdminShopAskDatesReply,
  chatAdminShopAskKitReply,
  chatAdminShopBookingActions,
  chatAdminShopConfirmReply,
  chatAdminShopCreatedReply,
  chatAskEmailReply,
  chatBookHereActions,
  isChatPriceReply,
  isGuidedReviewPrompt,
  chatFacebookHandoffLine,
  chatGuidedAskDatesReply,
  chatGuidedAskEmailReply,
  chatGuidedAskKitReply,
  chatGuidedAskLastNameReply,
  chatGuidedAskNameReply,
  chatGuidedAskNewEmailReply,
  chatGuidedAskNewPhoneReply,
  chatGuidedAskPhoneReply,
  chatGuidedAskWhatToChangeReply,
  chatGuidedAvailabilityProceedReply,
  chatGuidedBookingActions,
  chatGuidedConfirmActions,
  chatGuidedConfirmReply,
  chatGuidedCreatedReply,
  chatGuidedInvalidEmailReply,
  chatMissingNameReply,
  chatRentalHandoffActions,
  chatRentalHandoffReply,
  chatSignInToBookReply,
  extractAdminShopBookContact,
  extractEmailFromText,
  extractGuidedChatBookContact,
  asksForGuestName,
  extractGuidedGivenName,
  extractInvalidEmailAttempt,
  extractPersonNameFromText,
  extractPhoneFromText,
  guidedChatBookMissing,
  parseAdminShopBookIntent,
  parseChatBookingHandoffIntent,
  isGuidedChatBookMemoryContinue,
  isGuidedSideQuestion,
  parseGuidedChangeRequest,
  parseGuidedChatBookIntent,
  resolveChatCredentialsEmail,
  sliceTextAfterLastChange,
  wantsChangeGuidedEmail,
  wantsChangeGuidedPhone,
} from '../../utils/chat-booking'
import {
  extractChatMemory,
  formatChatMemoryFacts,
  mergeChatMemoryIntoQuestion,
  type ChatMemory,
} from '../../utils/chat-memory'
import {
  applyChatUnderstanding,
  hasChatDateCue,
  chatUnderstandingNameIn,
  chatUnderstandingPrompt,
  chatUnderstandingTranscript,
  overlayChatUnderstanding,
  parseChatUnderstanding,
  reconcileChatUnderstanding,
  shouldUnderstandChat,
  type ChatUnderstanding,
  type ChatUnderstandingKit,
} from '../../utils/chat-understanding'
import { DEFAULT_PICKUP_TIME, isPastBusinessDateTime } from '../../utils/rental-window'
import { requireAdminClient } from '../utils/admin'
import { createAdminRental } from './admin-rental.service'
import { createChatGuestRental } from './chat-guest-rental.service'
import { sendAdminWaiverInvite } from './waiver.service'
import { addCalendarDays } from '../../utils/expense'
import { AppError } from '../utils/errors'
import { assertRateLimit } from '../utils/rate-limit'
import { assertSharedRateLimit, takeSharedRateLimit } from './rate-limit.service'
import { CHAT_AI_DAILY_LIMIT, CHAT_AI_VISITOR_HOURLY_LIMIT, chatHistoryForAi, withoutUntrustedChatLinks } from '../../utils/chat-security'
import { getPublicSupabaseClient, getSupabaseAdminClient } from '../utils/supabase'
import type { CatalogProduct } from '../../types/catalog'
import type { PublicRental, RentalReschedulePreview } from '../../types/rental'
import { answerFromCatalog, catalogActions, catalogFacts, policyFacts, productActions, recommendFromNeed, type ChatShopPolicies } from '../../utils/chat-knowledge'
import { chatFollowUpSuggestions, type ChatTopic } from '../../utils/chat-suggestions'
import { requireUserClient } from '../utils/user'
import type { PublicFaq } from '../../types/faq'
import { STARTER_FAQS, faqFacts, matchFaq, rankFaqs } from '../../utils/faq'
import {
  POLICY_DOCUMENTS,
  answerFromSiteKnowledge,
  chatPolicyExcerpts,
  mentionsPolicy,
  rankSiteSections,
  siteKnowledgeActions,
  siteOverviewFacts,
  siteSectionFacts,
  splitPolicySections,
  type SiteSection,
} from '../../utils/site-knowledge'
import { readLegalDocument } from '../utils/legal-document'
import { getPublicFaqs } from './faq.service'
import { listPublicProductNames } from '../repositories/product.repository'
import { getPublicProducts } from './catalog.service'
import { getActivePaymentMethods } from './payment-method.service'
import { getAdminSettings } from './settings.service'
import { getProductAvailabilityCalendar } from './availability.service'
import { getPublicMaintenanceSafe } from './maintenance.service'
import { cancelOwnRental, createRental, getOwnRental, listOwnRentals, quoteRental, rescheduleOwnRental } from './rental.service'
import {
  chatBookingCanCancel,
  chatBookingIsOpen,
  chatCancelAskReply,
  chatCancelBlockedReply,
  chatCancelledReply,
  chatManageActions,
  chatManageChooseReply,
  chatManageDeclineReply,
  chatManageMissingReply,
  chatManageSignInActions,
  chatManageSignInReply,
  chatManageStopReply,
  chatPickupTimeOnBooking,
  chatUpdateAskConfirmReply,
  chatUpdateAskDatesReply,
  chatUpdateBlockedReply,
  chatUpdateRange,
  chatUpdateUnavailableReply,
  chatUpdatedReply,
  parseChatManageIntent,
  parseChatPickupTime,
  parsePendingChatUpdate,
} from '../../utils/chat-manage'
import { chatWebSearchQuestion, chatWebSuggestionPrompt, wantsChatWebSuggestion } from '../../utils/chat-web'

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | null
      executed_tools?: unknown[]
    }
  }>
}

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function groqConfig() {
  const config = useRuntimeConfig()
  return {
    apiKey: String(config.groqApiKey || process.env.GROQ_API_KEY || process.env.NUXT_GROQ_API_KEY || ''),
    baseUrl: String(config.groqBaseUrl || process.env.GROQ_BASE_URL || process.env.NUXT_GROQ_BASE_URL || FREE_CHAT_AI.baseUrl).replace(/\/$/, ''),
    model: String(config.groqModel || process.env.GROQ_MODEL || process.env.NUXT_GROQ_MODEL || FREE_CHAT_AI.model),
  }
}

/** Caps paid-or-quota AI calls. Past the cap, the chat answers from its built-in knowledge. */
async function takeChatAiBudget(event: H3Event) {
  const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
  return await takeSharedRateLimit(`chat-ai:${ip}`, CHAT_AI_VISITOR_HOURLY_LIMIT, 60 * 60_000)
    && await takeSharedRateLimit('chat-ai:all', CHAT_AI_DAILY_LIMIT, 24 * 60 * 60_000)
}

async function completeWithFreeAi(
  event: H3Event,
  input: MaintenanceChatInput,
  prompt: string,
): Promise<string | null> {
  const { apiKey, baseUrl, model } = groqConfig()
  if (!isUsableSecret(apiKey) || !await takeChatAiBudget(event)) {
    return null
  }

  const models = [...new Set([model, FREE_CHAT_AI.model, ...FREE_CHAT_AI.fallbackModels])]
  for (const candidate of models) {
    const result = await requestChatCompletion(baseUrl, apiKey, candidate, input, prompt)
    if (result === 'model-unavailable') {
      console.warn(`[chat] AI model "${candidate}" is unavailable; update GROQ_MODEL.`)
      continue
    }
    if (result === 'rate-limited') {
      continue
    }
    return result
  }
  return null
}

async function requestChatCompletion(
  baseUrl: string,
  apiKey: string,
  model: string,
  input: MaintenanceChatInput,
  prompt: string,
): Promise<string | null | 'model-unavailable' | 'rate-limited'> {
  const content = await requestFreeAi(baseUrl, apiKey, model, {
    messages: [
      { role: 'system', content: prompt },
      ...input.messages.map(message => ({
        role: message.role,
        content: chatHistoryForAi(message.content),
      })),
    ],
    temperature: 0.15,
    maxTokens: 550,
    reasoningEffort: 'medium',
    timeoutMs: 18_000,
  })
  if (content === 'model-unavailable' || content === 'rate-limited') {
    return content
  }
  return content ? plainChatText(content) || null : null
}

interface FreeAiRequest {
  messages: Array<{ role: string, content: string }>
  temperature: number
  maxTokens: number
  reasoningEffort: 'low' | 'medium'
  timeoutMs: number
  /** Ask for a JSON object instead of prose. */
  json?: boolean
}

async function requestFreeAi(
  baseUrl: string,
  apiKey: string,
  model: string,
  request: FreeAiRequest,
): Promise<string | null | 'model-unavailable' | 'rate-limited'> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), request.timeoutMs)

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: request.temperature,
        max_tokens: request.maxTokens,
        ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: request.reasoningEffort } : {}),
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
        messages: request.messages,
      }),
      signal: controller.signal,
    })

    if (!response.ok) {
      const detail = await response.text().catch(() => '')
      if (response.status === 404 || detail.includes('model_not_found') || detail.includes('model_decommissioned')) {
        return 'model-unavailable'
      }
      if (response.status === 429) {
        console.warn(`[chat] AI model "${model}" hit its rate limit; trying the next model.`)
        return 'rate-limited'
      }
      console.warn(`[chat] AI request failed with status ${response.status}.`)
      return null
    }

    const payload = await response.json() as ChatCompletionResponse
    return payload.choices?.[0]?.message?.content?.trim() || null
  }
  catch {
    return null
  }
  finally {
    clearTimeout(timer)
  }
}

/**
 * Asks the free AI what booking the visitor means (kit, dates, quantity, name) when the wording is
 * loose or not in English. It never creates anything: every value is re-checked by
 * `parseChatUnderstanding`, and the guided steps still price, preview, and wait for a confirmation.
 */
async function understandChatTurn(
  event: H3Event,
  input: MaintenanceChatInput,
  context: {
    today: string
    lastMessage: string
    userText: string
    memory: ChatMemory | null
    catalog: ChatKit[]
    products: CatalogProduct[]
    faqs: PublicFaq[]
  },
): Promise<ChatUnderstanding | null> {
  const { apiKey, baseUrl, model } = groqConfig()
  if (!isUsableSecret(apiKey)) {
    return null
  }
  const lastAssistant = [...input.messages].reverse().find(message => message.role === 'assistant')?.content ?? ''
  if (!shouldUnderstandChat(context.lastMessage, lastAssistant) || isFaqQuestion(context.lastMessage, context.faqs, context.catalog)) {
    return null
  }
  if (!await takeChatAiBudget(event)) {
    return null
  }

  const kits: ChatUnderstandingKit[] = context.catalog.map((kit) => {
    const product = context.products.find(row => row.slug === kit.slug)
    return {
      ...kit,
      comingSoon: Boolean(product?.comingSoon),
      hint: [product?.category?.name, product?.shortDescription].filter(Boolean).join('; ') || null,
    }
  })
  const request: FreeAiRequest = {
    messages: [
      { role: 'system', content: chatUnderstandingPrompt({ today: context.today, kits }) },
      { role: 'user', content: chatUnderstandingTranscript(input.messages) },
    ],
    temperature: 0,
    maxTokens: 700,
    reasoningEffort: 'medium',
    timeoutMs: 9_000,
    json: true,
  }

  const models = [...new Set([model, FREE_CHAT_AI.model, ...FREE_CHAT_AI.fallbackModels])]
  for (const candidate of models) {
    const result = await requestFreeAi(baseUrl, apiKey, candidate, request)
    if (result === 'model-unavailable' || result === 'rate-limited') {
      continue
    }
    const parsed = result ? parseChatUnderstanding(result, { today: context.today, kits, userText: context.userText }) : null
    return parsed
      ? reconcileChatUnderstanding(parsed, {
          lastMessage: context.lastMessage,
          userText: context.userText,
          memory: context.memory,
          today: context.today,
          catalog: context.catalog,
        })
      : null
  }
  return null
}

/** The built-in reading of the chat with the AI reading laid over it. */
function readQuoteIntent(question: string, today: string, catalog: ChatKit[], understanding: ChatUnderstanding | null) {
  return overlayChatUnderstanding(parseChatQuoteIntent(question, today, catalog), understanding)
}

function plainChatText(value: string) {
  return value
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

interface ChatKnowledge {
  products: CatalogProduct[]
  policies: ChatShopPolicies
  paymentMethods: string[]
  faqs: PublicFaq[]
  siteSections: SiteSection[]
}

async function loadPolicySections() {
  const documents = await Promise.all(POLICY_DOCUMENTS.map(async (doc) => {
    try {
      return splitPolicySections(await readLegalDocument(doc.file), doc.source, doc.path)
    }
    catch {
      return []
    }
  }))
  return documents.flat()
}

const KNOWLEDGE_TTL_MS = 60_000
let knowledgeCache: { at: number, value: ChatKnowledge } | null = null

async function loadChatKnowledge(client: SupabaseClient<Database>): Promise<ChatKnowledge> {
  if (knowledgeCache && Date.now() - knowledgeCache.at < KNOWLEDGE_TTL_MS) {
    return knowledgeCache.value
  }

  const admin = getSupabaseAdminClient()
  const [products, settings, methods, faqs, siteSections] = await Promise.all([
    getPublicProducts(client, { page: 1, pageSize: 50 }).then(result => result.items).catch(() => [] as CatalogProduct[]),
    getAdminSettings(admin).catch(() => null),
    getActivePaymentMethods(admin).catch(() => []),
    getPublicFaqs(admin).catch(() => STARTER_FAQS),
    loadPolicySections(),
  ])
  const value: ChatKnowledge = {
    products,
    policies: {
      lateFeePolicy: settings?.lateFeePolicy ?? null,
      depositRules: settings?.depositRules ?? null,
      cancellationRules: settings?.cancellationRules ?? null,
    },
    paymentMethods: methods.map(method => method.name),
    faqs,
    siteSections,
  }
  knowledgeCache = { at: Date.now(), value }
  return value
}

async function loadChatKits(client: SupabaseClient<Database>): Promise<ChatKit[]> {
  try {
    const rows = await listPublicProductNames(client)
    if (rows.length) {
      return rows.map(row => ({ slug: row.slug, name: row.name }))
    }
  }
  catch {
    // Public catalog is optional; featured kits still work.
  }

  return STOREFRONT_KIT_PRODUCTS.map(kit => ({ slug: kit.slug, name: kit.name }))
}

function kitName(catalog: ChatKit[], slug: string) {
  return catalog.find(kit => kit.slug === slug)?.name
}

async function liveAvailabilityFacts(
  client: SupabaseClient<Database>,
  question: string,
  catalog: ChatKit[],
  understanding: ChatUnderstanding | null = null,
) {
  const today = calendarDateInZone()
  const intent = readQuoteIntent(question, today, catalog, understanding)
  const slugs = intent.slugs.length
    ? intent.slugs
    : catalog.map(kit => kit.slug).slice(0, 8)
  const range = chatQuoteRange({
    ...intent,
    days: intent.days || 30,
    startsOn: intent.startsOn || today,
  }, today)
  const to = range.endsOn > addCalendarDays(today, 30)
    ? range.endsOn
    : addCalendarDays(today, 30)

  const calendars = (await Promise.all(slugs.map(async (productSlug) => {
    try {
      const calendar = await getProductAvailabilityCalendar(client, {
        productSlug,
        quantity: intent.quantity,
        from: today,
        to,
      })
      return {
        name: calendar.product.name,
        from: calendar.from,
        to: calendar.to,
        bookedDates: calendar.bookedDates,
      }
    }
    catch {
      return null
    }
  }))).filter((item): item is { name: string, from: string, to: string, bookedDates: string[] } => Boolean(item))

  return calendars.length ? formatLiveAvailabilityFacts(calendars) : ''
}

async function answerLiveQuote(
  client: SupabaseClient<Database>,
  question: string,
  catalog: ChatKit[],
  comingSoonSlugs: Set<string>,
  cta: 'button' | 'link' = 'button',
  understanding: ChatUnderstanding | null = null,
): Promise<LiveQuoteAnswer | null> {
  const today = calendarDateInZone()
  const intent = readQuoteIntent(question, today, catalog, understanding)
  const hasDates = Boolean(intent.startsOn || intent.endsOn || intent.days)
  if (intent.action === 'none' || (!hasDates && /\bhow many\b/i.test(question))) {
    return null
  }
  const comingSoon = intent.slugs.filter(slug => comingSoonSlugs.has(slug))
  if (comingSoon.length && comingSoon.length === intent.slugs.length) {
    const names = comingSoon.map(slug => kitName(catalog, slug) || slug).join(' and ')
    return {
      reply: `${names} ${comingSoon.length > 1 ? 'are' : 'is'} available soon and can't be booked yet. Message us on Facebook to know when it becomes available.`,
      actions: comingSoon.slice(0, 3).map(slug => ({ kind: 'view' as const, label: `View ${kitName(catalog, slug) || slug}`, to: `/products/${slug}` })),
      topic: 'coming-soon',
    }
  }
  const firstName = intent.slugs[0] ? kitName(catalog, intent.slugs[0]) ?? null : null
  if (intent.action === 'ask-kit') {
    return { reply: chatKitPrompt(catalog.map(kit => kit.name)), actions: [], topic: 'ask-kit' }
  }
  if (intent.action === 'ask-dates') {
    const slug = intent.slugs[0]
    return {
      reply: chatDatesPrompt(firstName ?? undefined),
      actions: slug && firstName ? [{ kind: 'book' as const, label: `Book ${firstName}`, to: `/rentals/new?product=${encodeURIComponent(slug)}` }] : [],
      topic: 'ask-dates',
      productName: firstName,
    }
  }
  if (intent.action === 'calendar') {
    const to = addCalendarDays(today, 30)
    const replies: string[] = []
    const actions: ChatBookingAction[] = []
    let productName: string | null = null
    for (const productSlug of intent.slugs) {
      if (comingSoonSlugs.has(productSlug)) {
        continue
      }
      try {
        const calendar = await getProductAvailabilityCalendar(client, {
          productSlug,
          quantity: intent.quantity,
          from: today,
          to,
        })
        replies.push(formatChatAvailabilityWindow({
          name: calendar.product.name,
          from: calendar.from,
          to: calendar.to,
          bookedDates: calendar.bookedDates,
        }))
        actions.push({
          kind: 'book',
          label: `Book ${calendar.product.name}`,
          to: `/rentals/new?product=${encodeURIComponent(productSlug)}`,
        })
        productName ??= calendar.product.name
      }
      catch {
        // A missing kit stays out of the availability answer.
      }
    }
    if (!replies.length) {
      return null
    }
    return {
      reply: replies.join('\n\n'),
      actions: actions.slice(0, 3),
      topic: 'ask-dates',
      productName,
    }
  }

  const quoteRange = chatQuoteRange(intent, today)
  if (isPastBusinessDate(quoteRange.startsOn, today)) {
    return { reply: chatPastDateReply(quoteRange.startsOn, today), actions: [], topic: 'past-date', productName: firstName }
  }
  const pickupTime = chatPickupTime(quoteRange.startsOn)
  if (!pickupTime) {
    return { reply: chatNoPickupLeftTodayReply(today), actions: [], topic: 'past-date', productName: firstName }
  }
  const range = { ...quoteRange, pickupTime }

  const slugs = intent.slugs.length
    ? intent.slugs
    : catalog.map(kit => kit.slug).slice(0, 8)
  const replies: string[] = []
  const actions: ChatBookingAction[] = []
  let anyAvailable = false
  let quotedName: string | null = null

  for (const productSlug of slugs) {
    if (comingSoonSlugs.has(productSlug)) {
      continue
    }
    try {
      const quoted = await quoteRental(client, {
        productSlug,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime: range.pickupTime,
        quantity: range.quantity,
      })
      replies.push(formatChatQuoteAnswer(quoted, cta))
      actions.push(...chatQuoteActions(quoted))
      anyAvailable ||= quoted.canFulfill
      quotedName ??= quoted.product.name
    }
    catch (error) {
      if (error instanceof AppError && error.statusCode === 409) {
        replies.push(error.userMessage)
      }
    }
  }

  // One kit, free on those dates: let the visitor finish the booking without leaving the chat.
  const bookHere = replies.length === 1 && anyAvailable ? chatBookHereActions() : []

  return replies.length
    ? {
      reply: replies.join('\n\n'),
      actions: [...bookHere, ...actions].slice(0, 3),
      topic: anyAvailable ? 'quote-available' : 'quote-unavailable',
      productName: quotedName ?? firstName,
    } satisfies LiveQuoteAnswer
    : null
}

interface LiveQuoteAnswer {
  reply: string
  actions: ChatBookingAction[]
  topic: ChatTopic
  productName?: string | null
}

async function tryChatUser(event: H3Event) {
  try {
    return await requireUserClient(event)
  }
  catch {
    return null
  }
}

async function tryChatAdmin(event: H3Event) {
  try {
    return await requireAdminClient(event)
  }
  catch {
    return null
  }
}

async function answerGuidedChatBookHandoff(
  event: H3Event,
  client: SupabaseClient<Database>,
  question: string,
  lastMessage: string,
  catalog: ChatKit[],
  products: CatalogProduct[],
  comingSoonSlugs: Set<string>,
  memory: ChatMemory | null = null,
  userQuestion = question,
  guidedConversation = question,
  options: {
    /** AI reading of this turn, already reconciled with the built-in reader. */
    understanding?: ChatUnderstanding | null
    /** The assistant's previous message, to know whether the review was shown. */
    lastAssistant?: string
    /** A recent reply already gave the price for this kit and dates. */
    priceShown?: boolean
  } = {},
): Promise<LiveQuoteAnswer | null> {
  const understanding = options.understanding ?? null
  // After a booking ID is already in this chat, waiver/next-step asks belong to the handoff path.
  const followUpOnly = parseChatBookingHandoffIntent(lastMessage, lastMessage)
  if (memory?.rentalCode && followUpOnly.kind === 'next_steps') {
    return null
  }

  const auth = await tryChatUser(event)
  const profile = auth?.profile
    ? {
        firstName: auth.profile.firstName || memory?.firstName,
        lastName: auth.profile.lastName || memory?.lastName,
        phone: auth.profile.phone || memory?.phone,
        email: auth.profile.email || memory?.email,
      }
    : memory
      ? {
          firstName: memory.firstName,
          lastName: memory.lastName,
          phone: memory.phone,
          email: memory.email,
        }
      : null
  const contact = extractGuidedChatBookContact(question, profile)
  const lastEmail = extractEmailFromText(lastMessage)
  const lastPhone = extractPhoneFromText(lastMessage)
  const nameChangePending = /\bchange (the |my |that |this )?name\b/i.test(userQuestion)
  // Only read names from the latest user turn / text after "change the name" (ignore assistant examples & memory kit lines).
  const nameAfterChange = sliceTextAfterLastChange(userQuestion, 'name')
  // An unlabelled "Juan Dela Cruz" or "Jhan" is a name only when it answers the name question
  // (or comes with an email or phone), so "the internet one" is never saved as a person.
  const answersName = asksForGuestName(options.lastAssistant ?? '') || nameChangePending
  const parsedName = extractPersonNameFromText(lastMessage, { bare: answersName || Boolean(lastEmail || lastPhone) })
    || (nameChangePending ? extractPersonNameFromText(nameAfterChange) : null)
    // "This is Maria Santos" and other wording the name pattern misses, when typed in this message.
    || chatUnderstandingNameIn(understanding, lastMessage)
  const givenOnly = answersName ? extractGuidedGivenName(lastMessage) : null
  const changeField = parseGuidedChangeRequest(lastMessage)
  const changingEmail = changeField === 'email' || wantsChangeGuidedEmail(lastMessage)
  const changingPhone = changeField === 'phone' || wantsChangeGuidedPhone(lastMessage)
  const changingDates = changeField === 'dates'
  const changingKit = changeField === 'kit'

  // Prefer the latest turn for corrections; "change my email" without a new address clears the slot.
  if (changingEmail) {
    contact.email = lastEmail || extractEmailFromText(sliceTextAfterLastChange(userQuestion, 'email')) || ''
  }
  else if (lastEmail) {
    contact.email = lastEmail
  }
  else if (memory?.email && !contact.email) {
    contact.email = memory.email
  }

  if (changingPhone) {
    contact.phone = lastPhone || extractPhoneFromText(sliceTextAfterLastChange(userQuestion, 'phone')) || ''
  }
  else if (lastPhone) {
    contact.phone = lastPhone
  }
  else if (memory?.phone && !contact.phone) {
    contact.phone = memory.phone
  }

  if (nameChangePending) {
    // Drop any name typed before "change the name". Support "jhan" then "Dela Cruz" across turns.
    const afterLines = nameAfterChange
      .split('\n')
      .map(line => line.trim())
      .filter(line => (
        Boolean(line)
        && !extractEmailFromText(line)
        && !extractPhoneFromText(line)
        && !/^(starlink|from |to \d{4}-\d{2}-\d{2})/i.test(line)
      ))
    contact.firstName = ''
    contact.lastName = ''
    contact.nameFromProfile = false
    contact.nameDeferred = false
    if (afterLines.length === 1) {
      const only = afterLines[0]!
      const full = extractPersonNameFromText(only) || extractPersonNameFromText(`my name is ${only}`)
      if (full) {
        contact.firstName = full.firstName
        contact.lastName = full.lastName
      }
      else {
        contact.firstName = extractGuidedGivenName(only) || ''
      }
    }
    else if (afterLines.length >= 2) {
      const first = extractGuidedGivenName(afterLines[0]!)
        || extractPersonNameFromText(afterLines[0]!)?.firstName
        || ''
      const rest = afterLines.slice(1).join(' ').trim()
      const restFull = extractPersonNameFromText(rest)
      contact.firstName = first
      contact.lastName = restFull ? `${restFull.firstName} ${restFull.lastName}`.trim() : rest
    }
  }
  else if (parsedName) {
    contact.firstName = parsedName.firstName
    contact.lastName = parsedName.lastName
    contact.nameFromProfile = false
    contact.nameDeferred = false
  }
  else if (givenOnly) {
    // Bare "jhan" must always update the name step (do not keep a stale full name from earlier turns).
    if (contact.firstName && !contact.lastName) {
      contact.lastName = givenOnly
    }
    else {
      contact.firstName = givenOnly
      contact.lastName = ''
    }
    contact.nameFromProfile = false
    contact.nameDeferred = false
  }
  else if (memory?.firstName && memory?.lastName && (!contact.firstName || !contact.lastName)) {
    contact.firstName = memory.firstName
    contact.lastName = memory.lastName
    contact.nameFromProfile = true
  }

  // Prefer remembered kit/dates when the short follow-up no longer repeats them.
  const today = calendarDateInZone()
  const bookableCatalog = catalog.filter(kit => !comingSoonSlugs.has(kit.slug))
  const quoteIntent = readQuoteIntent(question, today, bookableCatalog, understanding)
  const lastQuoteIntent = parseChatQuoteIntent(lastMessage, today, bookableCatalog)
  const aiReadsThisTurn = understanding && understanding.intent !== 'other' ? understanding : null
  const lastHasKit = Boolean(lastQuoteIntent.slugs[0])
    || Boolean(aiReadsThisTurn?.productSlug && aiReadsThisTurn.productSlug !== memory?.productSlug)
  const lastHasWhen = Boolean(lastQuoteIntent.startsOn || lastQuoteIntent.endsOn || lastQuoteIntent.days)
    || Boolean((aiReadsThisTurn?.startsOn || aiReadsThisTurn?.days) && hasChatDateCue(lastMessage))

  let productSlug = quoteIntent.slugs[0] || memory?.productSlug || null
  if (changingKit && !lastHasKit) {
    productSlug = null
  }

  const hasWhen = Boolean(
    quoteIntent.startsOn
    || quoteIntent.endsOn
    || quoteIntent.days
    || memory?.startsOn,
  )
  const rangeIntent = {
    ...quoteIntent,
    action: 'quote' as const,
    startsOn: quoteIntent.startsOn || memory?.startsOn || today,
    endsOn: quoteIntent.endsOn || memory?.endsOn || null,
    days: quoteIntent.days,
    slugs: quoteIntent.slugs.length ? quoteIntent.slugs : (productSlug ? [productSlug] : []),
  }
  let range = productSlug && hasWhen && !(changingDates && !lastHasWhen)
    ? chatQuoteRange(rangeIntent, today)
    : null
  if (changingDates && !lastHasWhen) {
    range = null
  }

  const pickupTime = range ? (chatPickupTime(range.startsOn) || DEFAULT_PICKUP_TIME) : null
  const slots = {
    contact,
    productSlug: productSlug && !comingSoonSlugs.has(productSlug) ? productSlug : null,
    kitName: productSlug ? (kitName(catalog, productSlug) ?? memory?.kitName ?? null) : null,
    startsOn: range?.startsOn ?? null,
    endsOn: range?.endsOn ?? null,
    pickupTime,
    quantity: range?.quantity || memory?.quantity || 1,
  }
  const missing = guidedChatBookMissing(slots)
  const slotsReady = missing === null
  // The AI can start a booking from loose wording ("pa-reserve ko", "set that up for me"),
  // but not once this chat already holds a saved Booking ID.
  const aiWantsBook = understanding?.intent === 'book' && !memory?.rentalCode && !isGuidedSideQuestion(lastMessage)
  const forceActive = aiWantsBook || isGuidedChatBookMemoryContinue(lastMessage, memory, guidedConversation)
  const parsedIntent = parseGuidedChatBookIntent(lastMessage, guidedConversation, slotsReady, { forceActive })
  if (!parsedIntent.active) {
    return null
  }
  // Nothing is saved until the visitor has seen the review: a "yes" or "ok" inside a first
  // message that happens to carry every detail shows the review instead of creating the booking.
  const reviewShown = isGuidedReviewPrompt(options.lastAssistant ?? '')
  const intent = parsedIntent.kind === 'create' && !reviewShown
    ? { ...parsedIntent, kind: 'confirm' as const }
    : parsedIntent

  const bookableNames = products.filter(product => !product.comingSoon).map(product => product.name)

  if (changeField === 'ask' && slotsReady) {
    return {
      reply: chatGuidedAskWhatToChangeReply(),
      actions: chatGuidedConfirmActions(),
      topic: 'guided-book',
      productName: slots.kitName,
    }
  }

  if (productSlug && comingSoonSlugs.has(productSlug)) {
    const name = kitName(catalog, productSlug) || productSlug
    return {
      reply: `${name} is available soon and cannot be booked yet. Choose a kit that is open for booking.`,
      actions: [],
      topic: 'coming-soon',
      productName: name,
    }
  }

  if (missing === 'kit') {
    return {
      reply: changingKit
        ? 'Which kit should I switch this booking to?'
        : chatGuidedAskKitReply(bookableNames),
      actions: [],
      topic: 'guided-book',
    }
  }

  if (missing === 'dates' || !range || !pickupTime) {
    return {
      reply: changingDates
        ? `Which new pickup and return dates for ${slots.kitName || productSlug || 'that kit'}?`
        : chatGuidedAskDatesReply(slots.kitName || productSlug || 'that kit'),
      actions: [],
      topic: 'guided-book',
      productName: slots.kitName,
    }
  }

  if (isPastBusinessDate(range.startsOn, today)) {
    return {
      reply: chatPastDateReply(range.startsOn, today),
      actions: [],
      topic: 'past-date',
      productName: slots.kitName,
    }
  }

  const product = products.find(row => row.slug === productSlug && !row.comingSoon)
  if (!product) {
    return {
      reply: chatGuidedAskKitReply(bookableNames),
      actions: [],
      topic: 'guided-book',
    }
  }

  // Incomplete name always wins over email/phone prompts (fixes "jhan" looping on ask-email).
  if (contact.firstName && !contact.lastName) {
    return {
      reply: chatGuidedAskLastNameReply(contact.firstName),
      actions: [],
      topic: 'guided-book',
      productName: product.name,
    }
  }

  if ((changeField === 'name' || nameChangePending) && (!contact.firstName || !contact.lastName)) {
    return {
      reply: 'Sure — what first and last name should I use? Reply like: my name is Juan Dela Cruz.',
      actions: [],
      topic: 'guided-book',
      productName: product.name,
    }
  }

  // Kit + dates known: show availability, rental, and deposit, then collect email → name → phone.
  if (missing === 'email' || missing === 'name' || missing === 'phone') {
    if (missing === 'email') {
      const invalidAttempt = extractInvalidEmailAttempt(lastMessage)
      if (changingEmail && !lastEmail) {
        return {
          reply: invalidAttempt
            ? chatGuidedInvalidEmailReply(invalidAttempt)
            : chatGuidedAskNewEmailReply(),
          actions: [],
          topic: 'guided-book',
          productName: product.name,
        }
      }
      if (invalidAttempt && !lastEmail) {
        return {
          reply: chatGuidedInvalidEmailReply(invalidAttempt),
          actions: [],
          topic: 'guided-book',
          productName: product.name,
        }
      }
      // Already asked for email / they said book again → short prompt only (no availability loop).
      const alreadyAskedEmail = /\b(reply with your email|email address you want|if you want to proceed, reply with your email)\b/i.test(guidedConversation)
      // The price was just shown and this message changes neither kit nor dates → only ask for the email.
      if ((alreadyAskedEmail || (options.priceShown && !lastHasKit)) && !lastHasWhen) {
        return {
          reply: chatGuidedAskEmailReply(),
          actions: [],
          topic: 'guided-book',
          productName: product.name,
        }
      }
      // First time we have kit+dates but no email yet: show price then ask email.
      try {
        const quoted = await quoteRental(client, {
          productSlug: product.slug,
          startsOn: range.startsOn,
          endsOn: range.endsOn,
          pickupTime,
          quantity: range.quantity || 1,
          addons: [],
        })
        return {
          reply: chatGuidedAvailabilityProceedReply(quoted),
          actions: [],
          topic: quoted.canFulfill ? 'guided-book' : 'quote-unavailable',
          productName: product.name,
        }
      }
      catch (error) {
        if (error instanceof AppError) {
          return {
            reply: `${error.userMessage} ${chatGuidedAskEmailReply()}`,
            actions: [],
            topic: 'guided-book',
            productName: product.name,
          }
        }
        return {
          reply: chatGuidedAskEmailReply(),
          actions: [],
          topic: 'guided-book',
          productName: product.name,
        }
      }
    }

    if (missing === 'name') {
      return {
        reply: nameChangePending
          ? 'What first and last name should I use? Reply like: my name is Juan Dela Cruz.'
          : chatGuidedAskNameReply(contact.email),
        actions: [],
        topic: 'guided-book',
        productName: product.name,
      }
    }

    if (changingPhone && !lastPhone) {
      return {
        reply: chatGuidedAskNewPhoneReply(),
        actions: [],
        topic: 'guided-book',
        productName: product.name,
      }
    }

    return {
      reply: chatGuidedAskPhoneReply(),
      actions: [],
      topic: 'guided-book',
      productName: product.name,
    }
  }

  // Slots complete: show a preview until the guest confirms.
  if (intent.kind !== 'create') {
    let lineTotal: number | null = null
    let depositAmount: number | null = null
    let days: number | null = null
    try {
      const quoted = await quoteRental(client, {
        productSlug: product.slug,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        quantity: range.quantity || 1,
        addons: [],
      })
      lineTotal = quoted.lineTotal
      depositAmount = quoted.depositAmount
      days = quoted.days
      if (!quoted.canFulfill) {
        return {
          reply: chatGuidedAvailabilityProceedReply(quoted),
          actions: [],
          topic: 'quote-unavailable',
          productName: product.name,
        }
      }
    }
    catch {
      // Preview without live pricing if quote fails.
    }

    return {
      reply: chatGuidedConfirmReply({
        kitName: product.name,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        contact,
        lineTotal,
        depositAmount,
        days,
      }),
      actions: chatGuidedConfirmActions(),
      topic: 'guided-book',
      productName: product.name,
    }
  }

  try {
    const ip = getRequestIP(event, { xForwardedFor: true }) || 'unknown'
    assertRateLimit(`chat-guest-rental:${ip}`, 5, 60 * 60_000)
    assertRateLimit(`chat-guest-rental-email:${contact.email.trim().toLowerCase()}`, 5, 60 * 60_000)
    await assertSharedRateLimit(`chat-guest-rental:${ip}`, 5, 60 * 60_000)
    await assertSharedRateLimit(`chat-guest-rental-email:${contact.email.trim().toLowerCase()}`, 5, 60 * 60_000)

    const created = await createChatGuestRental(event, {
      productSlug: product.slug,
      startsOn: range.startsOn,
      endsOn: range.endsOn,
      pickupTime,
      quantity: range.quantity || 1,
      firstName: contact.firstName,
      lastName: contact.lastName,
      phone: contact.phone,
      email: contact.email,
      notes: '',
    })

    return {
      reply: chatGuidedCreatedReply({
        code: created.rental.code,
        kitName: product.name,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        waiverUrl: created.waiverUrl,
        waiverEmailedOnly: created.waiverEmailedOnly,
        emailSent: created.emailSent,
        loginEmailSent: created.loginEmailSent,
        loginKind: created.loginKind,
        email: created.email,
      }),
      actions: chatGuidedBookingActions(created.waiverUrl),
      topic: 'guided-book',
      productName: product.name,
    }
  }
  catch (error) {
    if (error instanceof AppError) {
      return {
        reply: error.userMessage,
        actions: [],
        topic: 'guided-book',
        productName: product.name,
      }
    }
    return {
      reply: 'I could not save that booking just now. Try again, or message us on Facebook.',
      actions: chatGuidedBookingActions(null),
      topic: 'guided-book',
      productName: product.name,
    }
  }
}

async function answerAdminShopBookHandoff(
  event: H3Event,
  admin: Awaited<ReturnType<typeof tryChatAdmin>>,
  question: string,
  lastMessage: string,
  catalog: ChatKit[],
  products: CatalogProduct[],
  comingSoonSlugs: Set<string>,
  understanding: ChatUnderstanding | null = null,
): Promise<LiveQuoteAnswer | null> {
  if (!admin) {
    return null
  }

  const today = calendarDateInZone()
  const quoteIntent = readQuoteIntent(question, today, catalog, understanding)
  const productSlug = quoteIntent.slugs[0] || null
  const hasWhen = Boolean(quoteIntent.startsOn || quoteIntent.endsOn || quoteIntent.days)
  const range = productSlug && hasWhen
    ? chatQuoteRange({
        ...quoteIntent,
        action: 'quote',
        startsOn: quoteIntent.startsOn || today,
      }, today)
    : null
  const slotsReady = Boolean(productSlug && range && !comingSoonSlugs.has(productSlug))
  const intent = parseAdminShopBookIntent(lastMessage, question, slotsReady)
  if (!intent.active) {
    return null
  }

  const productName = productSlug ? kitName(catalog, productSlug) : null

  if (!productSlug) {
    return {
      reply: chatAdminShopAskKitReply(),
      actions: [],
      topic: 'admin-shop-book',
    }
  }

  if (comingSoonSlugs.has(productSlug)) {
    return {
      reply: `${productName || productSlug} is available soon and cannot be booked yet.`,
      actions: [{ kind: 'view', label: `View ${productName || productSlug}`, to: `/products/${productSlug}` }],
      topic: 'coming-soon',
      productName,
    }
  }

  if (!range) {
    return {
      reply: chatAdminShopAskDatesReply(productName || productSlug),
      actions: [],
      topic: 'admin-shop-book',
      productName,
    }
  }

  if (isPastBusinessDate(range.startsOn, today)) {
    return {
      reply: chatPastDateReply(range.startsOn, today),
      actions: [],
      topic: 'past-date',
      productName,
    }
  }

  const pickupTime = chatPickupTime(range.startsOn) || DEFAULT_PICKUP_TIME
  const contact = extractAdminShopBookContact(question)
  const product = products.find(row => row.slug === productSlug)
  if (!product?.uuid) {
    return {
      reply: `I could not resolve ${productName || productSlug} to a catalog product. Open New booking in Admin, or name another kit.`,
      actions: [{ kind: 'view', label: 'New booking', to: '/admin/rentals/new' }],
      topic: 'admin-shop-book',
      productName,
    }
  }

  if (intent.kind === 'collect' || intent.kind === 'confirm') {
    return {
      reply: chatAdminShopConfirmReply({
        kitName: product.name,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        contact,
      }),
      actions: [],
      topic: 'admin-shop-book',
      productName: product.name,
    }
  }

  try {
    assertRateLimit(`chat-admin-rental:${admin.profile.uuid}`, 10, 60_000)
    const rental = await createAdminRental(event, admin.client, admin.profileId, {
      productUuid: product.uuid,
      startsOn: range.startsOn,
      endsOn: range.endsOn,
      pickupTime,
      quantity: range.quantity || 1,
      notes: '',
      firstName: contact.firstName,
      lastName: contact.lastName,
      phone: contact.phone,
      email: contact.email,
      addons: [],
    })

    let waiverUrl: string | null = null
    let emailSent = false
    try {
      const invite = await sendAdminWaiverInvite(event, admin.client, admin.profileId, rental.uuid, {
        email: contact.email || undefined,
      })
      waiverUrl = invite.waiverUrl
      emailSent = invite.sent
    }
    catch {
      waiverUrl = null
      emailSent = false
    }

    return {
      reply: chatAdminShopCreatedReply({
        code: rental.code,
        kitName: product.name,
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        waiverUrl,
        emailSent,
        email: contact.email || null,
      }),
      actions: chatAdminShopBookingActions(rental.uuid),
      topic: 'admin-shop-book',
      productName: product.name,
    }
  }
  catch (error) {
    if (error instanceof AppError) {
      return {
        reply: error.userMessage,
        actions: [{ kind: 'view', label: 'New booking', to: '/admin/rentals/new' }],
        topic: 'admin-shop-book',
        productName: product.name,
      }
    }
    return {
      reply: 'I could not create that booking just now. Use New booking in Admin, or try again.',
      actions: [{ kind: 'view', label: 'New booking', to: '/admin/rentals/new' }],
      topic: 'admin-shop-book',
      productName: product.name,
    }
  }
}

async function loadOwnHandoffRental(client: SupabaseClient<Database>, code: string | null) {
  if (code) {
    try {
      return await getOwnRental(client, code)
    }
    catch {
      return null
    }
  }

  try {
    const list = await listOwnRentals(client, { page: 1, pageSize: 12 })
    return list.items.find(row => ['draft', 'pending', 'awaiting_payment'].includes(row.status))
      ?? list.items[0]
      ?? null
  }
  catch {
    return null
  }
}

function handoffAnswer(rental: PublicRental, justCreated = false, credentialsEmail?: string | null): LiveQuoteAnswer {
  return {
    reply: chatRentalHandoffReply(rental, { justCreated, credentialsEmail }),
    actions: chatRentalHandoffActions(rental),
    topic: 'booking-handoff',
    productName: rental.items[0]?.product?.name ?? null,
  }
}

async function answerChatBookingHandoff(
  event: H3Event,
  question: string,
  lastMessage: string,
  catalog: ChatKit[],
  comingSoonSlugs: Set<string>,
  memory: ChatMemory | null = null,
  understanding: ChatUnderstanding | null = null,
): Promise<LiveQuoteAnswer | null> {
  const intent = parseChatBookingHandoffIntent(lastMessage, question)
  if (intent.kind === 'none') {
    return null
  }

  const auth = await tryChatUser(event)
  const today = calendarDateInZone()
  const quoteIntent = readQuoteIntent(question, today, catalog, understanding)
  const range = quoteIntent.action === 'quote'
    ? chatQuoteRange(quoteIntent, today)
    : null
  const pickupTime = range ? chatPickupTime(range.startsOn) : null
  const bookPath = range && quoteIntent.slugs[0] && pickupTime
    ? chatBookingPath({
        product: { slug: quoteIntent.slugs[0] },
        startsOn: range.startsOn,
        endsOn: range.endsOn,
        pickupTime,
        quantity: range.quantity,
      })
    : null
  const rememberedCode = intent.code || memory?.rentalCode || null

  if (!auth) {
    // Guests may still ask for next steps when memory has a booking ID from this chat.
    if (intent.kind === 'next_steps' && memory?.rentalCode) {
      const waiver = memory.waiverUrl
      return {
        reply: [
          `Booking ID: ${memory.rentalCode}.`,
          waiver ? `Waiver link to finish: ${waiver}` : 'Open the waiver link from my earlier message, or message Facebook with your Booking ID.',
          chatFacebookHandoffLine(memory.rentalCode),
        ].join(' '),
        actions: chatGuidedBookingActions(waiver),
        topic: 'booking-handoff',
        productName: memory.kitName,
      }
    }
    // Guest "book this" is handled in guided chat (email / name / phone in-thread). Fall through.
    if (intent.kind === 'create') {
      return {
        reply: chatGuidedAskEmailReply(),
        actions: [],
        topic: 'guided-book',
        productName: quoteIntent.slugs[0] ? kitName(catalog, quoteIntent.slugs[0]) : null,
      }
    }
    return {
      reply: chatSignInToBookReply(),
      actions: [],
      topic: 'guided-book',
      productName: quoteIntent.slugs[0] ? kitName(catalog, quoteIntent.slugs[0]) : null,
    }
  }

  if (intent.kind === 'next_steps') {
    const rental = await loadOwnHandoffRental(auth.client, rememberedCode)
    if (!rental) {
      if (memory?.rentalCode && memory.waiverUrl) {
        return {
          reply: [
            `Booking ID: ${memory.rentalCode}.`,
            `Waiver link to finish: ${memory.waiverUrl}`,
            chatFacebookHandoffLine(memory.rentalCode),
          ].join(' '),
          actions: chatGuidedBookingActions(memory.waiverUrl),
          topic: 'booking-handoff',
          productName: memory.kitName,
        }
      }
      return {
        reply: rememberedCode
          ? `I could not find booking ${rememberedCode} on your account. Check the code or open My rentals.`
          : 'I do not see an open booking on your account yet. Tell me the kit and dates, then say "book this".',
        actions: bookPath
          ? [{ kind: 'book', label: 'Open booking form', to: bookPath }]
          : [{ kind: 'view', label: 'My rentals', to: '/my-rentals' }],
        topic: 'booking-handoff',
      }
    }
    return handoffAnswer(rental)
  }

  // Create draft from complete quote + "book this".
  if (quoteIntent.action !== 'quote' || !quoteIntent.slugs.length) {
    return {
      reply: 'Tell me which kit and which dates first, then say "book this" and I will save the draft and send the next links.',
      actions: [],
      topic: 'ask-kit',
    }
  }

  const productSlug = quoteIntent.slugs[0]!
  if (comingSoonSlugs.has(productSlug)) {
    const name = kitName(catalog, productSlug) || productSlug
    return {
      reply: `${name} is available soon and cannot be booked yet.`,
      actions: [{ kind: 'view', label: `View ${name}`, to: `/products/${productSlug}` }],
      topic: 'coming-soon',
      productName: name,
    }
  }

  if (!range || !pickupTime) {
    return {
      reply: chatNoPickupLeftTodayReply(today),
      actions: [],
      topic: 'past-date',
      productName: kitName(catalog, productSlug),
    }
  }

  if (isPastBusinessDate(range.startsOn, today)) {
    return {
      reply: chatPastDateReply(range.startsOn, today),
      actions: [],
      topic: 'past-date',
      productName: kitName(catalog, productSlug),
    }
  }

  const firstName = auth.profile.firstName?.trim() || ''
  const lastName = auth.profile.lastName?.trim() || ''
  if (!firstName || !lastName) {
    return {
      reply: chatMissingNameReply(),
      actions: [{ kind: 'view', label: 'Open profile', to: '/profile' }],
      topic: 'booking-handoff',
    }
  }

  const accountEmail = auth.profile.email?.trim() || null
  const credentialsEmail = resolveChatCredentialsEmail({
    lastMessage,
    conversation: question,
    accountEmail,
  })
  if (!credentialsEmail) {
    return {
      reply: chatAskEmailReply(accountEmail),
      actions: [],
      topic: 'booking-handoff',
      productName: kitName(catalog, productSlug),
    }
  }

  const notes = accountEmail && credentialsEmail === accountEmail.toLowerCase()
    ? ''
    : `Credentials email: ${credentialsEmail}`

  try {
    assertRateLimit(`chat-rental-create:${auth.profile.uuid}`, 10, 60_000)
    const rental = await createRental(event, auth.client, {
      userId: auth.user.sub,
      profileId: auth.profileId,
    }, {
      productSlug,
      startsOn: range.startsOn,
      endsOn: range.endsOn,
      pickupTime,
      quantity: range.quantity,
      firstName,
      lastName,
      phone: auth.profile.phone || '',
      notes,
      status: 'draft',
    })

    return handoffAnswer(rental, true, credentialsEmail)
  }
  catch (error) {
    if (error instanceof AppError) {
      return {
        reply: error.userMessage,
        actions: bookPath
          ? [{ kind: 'book', label: 'Open booking form', to: bookPath }]
          : [],
        topic: 'quote-unavailable',
        productName: kitName(catalog, productSlug),
      }
    }
    return {
      reply: 'I could not save that booking just now. Try the booking form, or message us on Facebook.',
      actions: bookPath
        ? [{ kind: 'book', label: 'Open booking form', to: bookPath }]
        : [],
      topic: 'booking-handoff',
      productName: kitName(catalog, productSlug),
    }
  }
}

function isReschedulePreview(value: PublicRental | RentalReschedulePreview): value is RentalReschedulePreview {
  return 'canFulfill' in value
}

async function loadManageRentals(event: H3Event, client: SupabaseClient<Database>, code: string | null) {
  if (code) {
    try {
      return [await getOwnRental(client, code)]
    }
    catch {
      return []
    }
  }
  const list = await listOwnRentals(client, { page: 1, pageSize: 20 }, event)
  return list.items.filter(row => chatBookingIsOpen(row.status))
}

async function answerChatBookingManage(
  event: H3Event,
  lastMessage: string,
  lastAssistant: string,
  memoryCode: string | null,
  catalog: ChatKit[],
  understanding: ChatUnderstanding | null,
  maintenance: boolean,
): Promise<LiveQuoteAnswer | null> {
  const intent = parseChatManageIntent(lastMessage, lastAssistant, memoryCode)
  if (intent.kind === 'none') {
    return null
  }

  if (maintenance) {
    return {
      reply: 'Booking changes are paused while the website is in maintenance. Message us on Facebook with your booking code.',
      actions: [],
      topic: 'booking-manage',
    }
  }

  const auth = await tryChatUser(event)
  const remembered = intent.code || memoryCode
  if (!auth) {
    if (intent.kind === 'stop' && !remembered) {
      return { reply: chatManageStopReply(), actions: [], topic: 'booking-manage' }
    }
    if (intent.kind === 'decline') {
      return { reply: chatManageDeclineReply(remembered), actions: [], topic: 'booking-manage' }
    }
    const action = intent.kind === 'cancel' || intent.kind === 'confirm-cancel' || intent.kind === 'stop' ? 'cancel' : 'change'
    return {
      reply: chatManageSignInReply(action),
      actions: chatManageSignInActions(),
      topic: 'booking-manage',
    }
  }

  if (intent.kind === 'stop' && !remembered) {
    return { reply: chatManageStopReply(), actions: [], topic: 'booking-manage' }
  }

  if (intent.kind === 'decline') {
    return {
      reply: chatManageDeclineReply(intent.code),
      actions: intent.code ? [{ kind: 'view', label: 'Open booking', to: `/rentals/${intent.code}` }] : [],
      topic: 'booking-manage',
    }
  }

  const wantsCancel = intent.kind === 'cancel' || intent.kind === 'confirm-cancel' || intent.kind === 'stop'
  const rentals = await loadManageRentals(event, auth.client, intent.code).catch(() => [])
  const candidates = wantsCancel
    ? rentals.filter(row => chatBookingCanCancel(row.status) || row.code === intent.code)
    : rentals.filter(row => row.status === 'draft' || row.code === intent.code)

  if (!candidates.length) {
    const named = rentals[0]
    if (named && wantsCancel) {
      return { reply: chatCancelBlockedReply(named), actions: chatManageActions(named), topic: 'booking-manage', productName: named.items[0]?.product.name ?? null }
    }
    if (named) {
      return { reply: chatUpdateBlockedReply(named), actions: chatManageActions(named), topic: 'booking-manage', productName: named.items[0]?.product.name ?? null }
    }
    return {
      reply: chatManageMissingReply(wantsCancel ? 'cancel' : 'update'),
      actions: [{ kind: 'view', label: 'My bookings', to: '/rentals' }],
      topic: 'booking-manage',
    }
  }

  if (candidates.length > 1 && !intent.code) {
    return {
      reply: chatManageChooseReply(candidates.map(row => row.code), wantsCancel ? 'cancel' : 'update'),
      actions: [],
      topic: 'booking-manage',
    }
  }

  const rental = candidates[0]!
  const productName = rental.items[0]?.product.name ?? null

  if (wantsCancel) {
    if (!chatBookingCanCancel(rental.status)) {
      return { reply: chatCancelBlockedReply(rental), actions: chatManageActions(rental), topic: 'booking-manage', productName }
    }
    if (intent.kind !== 'confirm-cancel') {
      return {
        reply: chatCancelAskReply(rental),
        actions: [
          { kind: 'reply', label: 'Yes, cancel the booking', to: 'Yes, cancel the booking' },
          { kind: 'reply', label: 'Keep the booking', to: 'No, keep the booking' },
        ],
        topic: 'booking-manage',
        productName,
      }
    }
    if (!await takeSharedRateLimit(`chat-booking-manage:${auth.profile.uuid}`, 10, 60 * 60_000)) {
      return { reply: 'Please wait a bit before changing another booking.', actions: chatManageActions(rental), topic: 'booking-manage', productName }
    }
    try {
      const cancelled = await cancelOwnRental(event, auth.client, auth.profileId, rental.code)
      return { reply: chatCancelledReply(cancelled.code), actions: [{ kind: 'view', label: 'My bookings', to: '/rentals' }], topic: 'booking-manage', productName }
    }
    catch (error) {
      const message = error instanceof AppError ? error.userMessage : 'I could not cancel that booking just now.'
      return { reply: message, actions: chatManageActions(rental), topic: 'booking-manage', productName }
    }
  }

  if (rental.status !== 'draft') {
    return { reply: chatUpdateBlockedReply(rental), actions: chatManageActions(rental), topic: 'booking-manage', productName }
  }

  const pending = intent.kind === 'confirm-update' ? parsePendingChatUpdate(lastAssistant) : null
  const today = calendarDateInZone()
  const quoteIntent = readQuoteIntent(lastMessage, today, catalog, understanding)
  const namedTime = parseChatPickupTime(lastMessage)
  const range = pending
    ? { startsOn: pending.startsOn, endsOn: pending.endsOn }
    : chatUpdateRange({
        startsOn: quoteIntent.startsOn,
        endsOn: quoteIntent.endsOn,
        days: quoteIntent.days,
        bookingStartsOn: rental.startsOn,
        bookingEndsOn: rental.endsOn,
      })
  const pickupTime = pending?.pickupTime || namedTime || chatPickupTimeOnBooking(rental.pickupTime)

  if (!range && !namedTime) {
    return { reply: chatUpdateAskDatesReply(rental), actions: chatManageActions(rental), topic: 'booking-manage', productName }
  }

  const startsOn = range?.startsOn || rental.startsOn
  const endsOn = range?.endsOn || rental.endsOn
  if (isPastBusinessDate(startsOn) || isPastBusinessDateTime(startsOn, pickupTime)) {
    return {
      reply: 'That pickup time has already passed. Reply with a later pickup date or time.',
      actions: chatManageActions(rental),
      topic: 'booking-manage',
      productName,
    }
  }

  if (intent.kind !== 'confirm-update') {
    try {
      const preview = await rescheduleOwnRental(event, auth.client, auth.profileId, rental.code, {
        startsOn,
        endsOn,
        pickupTime,
        preview: true,
      })
      if (!isReschedulePreview(preview)) {
        return { reply: chatUpdatedReply(preview), actions: chatManageActions(preview), topic: 'booking-manage', productName }
      }
      if (!preview.canFulfill) {
        return { reply: chatUpdateUnavailableReply(preview), actions: chatManageActions(rental), topic: 'booking-manage', productName }
      }
      return {
        reply: chatUpdateAskConfirmReply(rental, preview),
        actions: [
          { kind: 'reply', label: 'Yes, update the booking', to: 'Yes, update the booking' },
          { kind: 'reply', label: 'Keep current dates', to: 'No, keep the booking' },
        ],
        topic: 'booking-manage',
        productName,
      }
    }
    catch (error) {
      const message = error instanceof AppError ? error.userMessage : 'I could not check those dates just now.'
      return { reply: message, actions: chatManageActions(rental), topic: 'booking-manage', productName }
    }
  }

  if (!pending || pending.code !== rental.code) {
    return { reply: chatUpdateAskDatesReply(rental), actions: chatManageActions(rental), topic: 'booking-manage', productName }
  }
  if (!await takeSharedRateLimit(`chat-booking-manage:${auth.profile.uuid}`, 10, 60 * 60_000)) {
    return { reply: 'Please wait a bit before changing another booking.', actions: chatManageActions(rental), topic: 'booking-manage', productName }
  }
  try {
    const updated = await rescheduleOwnRental(event, auth.client, auth.profileId, rental.code, {
      startsOn: pending.startsOn,
      endsOn: pending.endsOn,
      pickupTime: pending.pickupTime,
    })
    if (isReschedulePreview(updated)) {
      return { reply: chatUpdateUnavailableReply(updated), actions: chatManageActions(rental), topic: 'booking-manage', productName }
    }
    return { reply: chatUpdatedReply(updated), actions: chatManageActions(updated), topic: 'booking-manage', productName }
  }
  catch (error) {
    const message = error instanceof AppError ? error.userMessage : 'I could not update that booking just now.'
    return { reply: message, actions: chatManageActions(rental), topic: 'booking-manage', productName }
  }
}

async function suggestChatFromWeb(
  event: H3Event,
  question: string,
  shopFacts: string,
): Promise<string | null> {
  const cleaned = chatWebSearchQuestion(question)
  if (!cleaned) {
    return null
  }
  const { apiKey, baseUrl } = groqConfig()
  if (!isUsableSecret(apiKey) || !await takeChatAiBudget(event)) {
    return null
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'openai/gpt-oss-20b',
        temperature: 0.2,
        max_tokens: 450,
        reasoning_effort: 'low',
        tool_choice: 'auto',
        tools: [{ type: 'browser_search' }],
        messages: [
          { role: 'system', content: chatWebSuggestionPrompt(shopFacts) },
          { role: 'user', content: cleaned },
        ],
      }),
      signal: controller.signal,
    })
    if (!response.ok) {
      return null
    }
    const payload = await response.json() as ChatCompletionResponse
    const message = payload.choices?.[0]?.message
    if (!message?.executed_tools?.length) {
      return null
    }
    const content = message.content?.trim()
    return content ? plainChatText(content) || null : null
  }
  catch {
    return null
  }
  finally {
    clearTimeout(timer)
  }
}

export async function answerMaintenanceChat(event: H3Event, input: MaintenanceChatInput) {
  const status = await getPublicMaintenanceSafe()
  const lastMessage = input.messages[input.messages.length - 1]?.content || ''
  const asked = input.messages.filter(message => message.role === 'user').map(message => message.content)
  let liveFacts = ''
  let knowledge: ChatKnowledge | null = null
  let isAdminSession = false
  let memory: ChatMemory | null = null
  let question = chatQuestionContext(input.messages)
  const linkMode = wantsChatLink(lastMessage)
  const followUps = (topic: ChatTopic, productName?: string | null) => chatFollowUpSuggestions({
    topic,
    question: lastMessage,
    asked,
    products: knowledge?.products ?? [],
    productName,
    faqQuestions: (knowledge?.faqs ?? STARTER_FAQS).map(faq => faq.question),
    isAdmin: isAdminSession,
  })
  const withLinks = (answer: { reply: string, actions: ChatBookingAction[], suggestions: string[] }) => {
    if (!linkMode || status.enabled) {
      return answer
    }
    const links = answer.actions.length
      ? answer.actions
      : [{ kind: 'view' as const, label: 'Browse equipment', to: '/products' }]
    return {
      ...answer,
      reply: `${answer.reply}\n\n${chatActionLinks(links, siteOrigin())}`,
      actions: [],
    }
  }

  try {
    const client = await getPublicSupabaseClient(event)
    knowledge = await loadChatKnowledge(client).catch(() => null)
    const catalog = knowledge?.products.length
      ? knowledge.products.map(product => ({ slug: product.slug, name: product.name }))
      : await loadChatKits(client)
    memory = extractChatMemory(input.messages, catalog)
    const userQuestion = chatQuestionContext(input.messages)
    const guidedConversation = chatGuidedConversationContext(input.messages)
    const assistantReplies = input.messages.filter(message => message.role === 'assistant').map(message => message.content)
    const understanding = await understandChatTurn(event, input, {
      today: calendarDateInZone(),
      lastMessage,
      userText: userQuestion,
      memory,
      catalog,
      products: knowledge?.products ?? [],
      faqs: knowledge?.faqs ?? STARTER_FAQS,
    }).catch(() => null)
    if (understanding) {
      memory = applyChatUnderstanding(memory, understanding, catalog)
    }
    question = mergeChatMemoryIntoQuestion(question, memory, lastMessage)
    const comingSoonSlugs = new Set(knowledge?.products.filter(product => product.comingSoon).map(product => product.slug) ?? [])
    const adminAuth = status.enabled ? null : await tryChatAdmin(event)
    isAdminSession = Boolean(adminAuth)

    if (status.enabled) {
      const paused = await answerChatBookingManage(
        event,
        lastMessage,
        assistantReplies.at(-1) ?? '',
        memory?.rentalCode ?? null,
        catalog,
        understanding,
        true,
      )
      if (paused) {
        return withLinks({
          reply: paused.reply,
          actions: [],
          suggestions: followUps(paused.topic, paused.productName),
        })
      }
    }

    if (!status.enabled) {
      const adminHandoff = await answerAdminShopBookHandoff(
        event,
        adminAuth,
        question,
        lastMessage,
        catalog,
        knowledge?.products ?? [],
        comingSoonSlugs,
        understanding,
      )
      if (adminHandoff) {
        return withLinks({
          reply: adminHandoff.reply,
          actions: adminHandoff.actions,
          suggestions: followUps(adminHandoff.topic, adminHandoff.productName),
        })
      }

      const managed = await answerChatBookingManage(
        event,
        lastMessage,
        assistantReplies.at(-1) ?? '',
        memory?.rentalCode ?? null,
        catalog,
        understanding,
        false,
      )
      if (managed) {
        return withLinks({
          reply: managed.reply,
          actions: managed.actions,
          suggestions: followUps(managed.topic, managed.productName),
        })
      }

      const guided = wantsChatWebSuggestion(lastMessage) || isGuidedSideQuestion(lastMessage)
        ? null
        : await answerGuidedChatBookHandoff(
            event,
            client,
            question,
            lastMessage,
            catalog,
            knowledge?.products ?? [],
            comingSoonSlugs,
            memory,
            userQuestion,
            guidedConversation,
            {
              understanding,
              lastAssistant: assistantReplies.at(-1) ?? '',
              priceShown: assistantReplies.slice(-2).some(isChatPriceReply),
            },
          )
      if (guided) {
        return withLinks({
          reply: guided.reply,
          actions: guided.actions,
          suggestions: followUps(guided.topic, guided.productName),
        })
      }

      const handoff = await answerChatBookingHandoff(
        event,
        question,
        lastMessage,
        catalog,
        comingSoonSlugs,
        memory,
        understanding,
      )
      if (handoff) {
        return withLinks({
          reply: handoff.reply,
          actions: handoff.actions,
          suggestions: followUps(handoff.topic, handoff.productName),
        })
      }
    }

    // A location or policy question must not re-quote the booking dates already in this chat.
    const lastIntent = parseChatQuoteIntent(lastMessage, calendarDateInZone(), catalog)
    const shopQuestionOnly = isGuidedSideQuestion(lastMessage)
      && !lastIntent.slugs.length
      && !lastIntent.startsOn
      && !lastIntent.endsOn
      && !lastIntent.days
    const quoted = shopQuestionOnly || isFaqQuestion(lastMessage, knowledge?.faqs ?? STARTER_FAQS, catalog) || wantsChatWebSuggestion(lastMessage)
      ? null
      : await answerLiveQuote(client, question, catalog, comingSoonSlugs, linkMode ? 'link' : 'button', understanding)
    if (quoted) {
      return withLinks({
        reply: quoted.reply,
        actions: status.enabled ? [] : quoted.actions,
        suggestions: followUps(quoted.topic, quoted.productName),
      })
    }
    if (!shopQuestionOnly) {
      liveFacts = await liveAvailabilityFacts(client, question, catalog, understanding)
    }
  }
  catch {
    // Availability lookup is optional; fall back to knowledge or free AI.
  }

  const products = knowledge?.products ?? []
  // Short follow-ups inherit kit/need cues from the recent user messages + memory.
  const lookupText = lastMessage.trim().length < 48 ? question : lastMessage
  const sections = rankSiteSections(lookupText, knowledge?.siteSections ?? [], { productNames: products.map(product => product.name) })
  const context = {
    title: status.title,
    message: status.message,
    enabled: status.enabled,
    liveFacts,
    catalogFacts: products.length ? catalogFacts(products) : '',
    policyFacts: knowledge ? policyFacts(knowledge.policies, knowledge.paymentMethods) : '',
    faqFacts: faqFacts(rankFaqs(lookupText, knowledge?.faqs ?? STARTER_FAQS)),
    siteFacts: siteOverviewFacts({ policies: mentionsPolicy(lookupText, sections) }),
    policyExcerpts: siteSectionFacts(lookupText, chatPolicyExcerpts(lookupText, sections)),
    today: calendarDateInZone(),
    memoryFacts: memory ? formatChatMemoryFacts(memory) : '',
  }
  const recommendation = recommendFromNeed(lookupText, products)
  const actions = status.enabled
    ? []
    : mergeActions(
        recommendation ? productActions(recommendation.products) : [],
        generalActions(lastMessage, question, products, linkMode),
        siteKnowledgeActions(lookupText, sections),
      )
  const catalogAnswer = knowledge
    ? answerFromCatalog(lookupText, knowledge.products, knowledge.policies, knowledge.paymentMethods)
    : null
  const faq = matchFaq(lookupText, knowledge?.faqs ?? STARTER_FAQS)
  const strongFaq = faq && faq.score >= FAQ_STRONG_MATCH ? faq.faq.answer : null
  const looseFaq = faq && faq.score >= FAQ_LOOSE_MATCH ? faq.faq.answer : null
  const siteAnswer = answerFromSiteKnowledge(lookupText, sections)
  const fallback = strongFaq || catalogAnswer || recommendation?.reply || siteAnswer || looseFaq || answerFromKnowledge(lookupText, context)
  if (looseFaq && faq) {
    asked.push(faq.faq.question)
  }
  const webReply = wantsChatWebSuggestion(lastMessage)
    ? await suggestChatFromWeb(event, lastMessage, context.catalogFacts)
    : null
  const aiReply = webReply || await completeWithFreeAi(event, input, maintenanceAssistantPrompt({
    ...context,
    buttons: linkMode ? [] : actions.map(action => action.label),
  }))
  const reply = aiReply ? withoutUntrustedChatLinks(aiReply, [siteOrigin()]) : null

  return withLinks({
    reply: reply ? withoutEchoedLabels(reply, actions, [lastMessage, ...(faq ? [faq.faq.question] : [])]) : fallback,
    actions,
    suggestions: followUps(
      recommendation ? 'ask-kit' : 'general',
      recommendation?.products[0]?.name,
    ),
  })
}

function mergeActions(...groups: ChatBookingAction[][]) {
  const seen = new Set<string>()
  return groups.flat().filter((action) => {
    if (seen.has(action.to)) {
      return false
    }
    seen.add(action.to)
    return true
  }).slice(0, 3)
}

function echoKey(value: string) {
  return value.toLowerCase().replace(/^(q|question)\s*:\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function withoutEchoedLabels(reply: string, actions: ChatBookingAction[], echoes: string[] = []) {
  const labels = new Set(actions.map(action => echoKey(action.label)))
  const repeated = new Set(echoes.map(echoKey).filter(Boolean))
  let cleaned = reply
    .split('\n')
    .filter((line, index) => !labels.has(echoKey(line))
      && !(index === 0 && repeated.has(echoKey(line)))
      && !/^\s*\[?(terms & conditions|privacy policy|cookie policy)\s+[—-][^.]*\]?\s*$/i.test(line))
    .join('\n')
    .replace(/^(a|answer)\s*:\s*/i, '')
    .trim()

  const opening = cleaned.match(/^[^.?!\n]*\?\s*/)
  if (opening && repeated.has(echoKey(opening[0]))) {
    cleaned = cleaned.slice(opening[0].length)
  }
  for (const action of actions) {
    cleaned = cleaned.replace(new RegExp(`(^|[.!?]\\s+)${escapeRegExp(action.label)}[.!]?\\s*$`, 'i'), '$1')
  }

  cleaned = cleaned.replace(/\n{3,}/g, '\n\n').trim()
  return cleaned || reply
}

const FAQ_STRONG_MATCH = 0.6
const FAQ_LOOSE_MATCH = 0.34

function isFaqQuestion(lastMessage: string, faqs: PublicFaq[], catalog: ChatKit[]) {
  const match = matchFaq(lastMessage, faqs)
  if (!match || match.score < FAQ_STRONG_MATCH) {
    return false
  }
  const intent = parseChatQuoteIntent(lastMessage, calendarDateInZone(), catalog)
  return !intent.slugs.length && !intent.startsOn && !intent.endsOn && !intent.days
}

const BOOKING_HELP_RE = /\b(book|booking|reserve|reservation|rent|renting)\b/i
const NOT_BOOKING_HELP_RE = /\b(cancel\w*|refund\w*|late|overdue|extend\w*|extension|deposit|return\w*|damage\w*|lost|lose)\b/i

function generalActions(lastMessage: string, question: string, products: CatalogProduct[], linkMode: boolean): ChatBookingAction[] {
  const fromLast = catalogActions(lastMessage, products)
  if (fromLast.length) {
    return fromLast
  }
  if (!linkMode && (!BOOKING_HELP_RE.test(lastMessage) || NOT_BOOKING_HELP_RE.test(lastMessage))) {
    return []
  }
  const fromConversation = catalogActions(question, products)
  if (fromConversation.length) {
    return fromConversation
  }
  const bookable = products.filter(product => !product.comingSoon)
  return bookable.length === 1
    ? productActions(bookable)
    : [{ kind: 'view', label: 'Choose equipment to book', to: '/products' }]
}
