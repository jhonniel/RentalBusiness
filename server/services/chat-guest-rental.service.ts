import type { H3Event } from 'h3'
import type { CreateChatGuestRentalInput } from '../../utils/rental-validation'
import { EMAIL_TEMPLATES } from '../../utils/email'
import { chatBookingAccessEmail } from '../../utils/email-templates'
import { toShopRental } from '../../utils/rental'
import { createChatGuestRentalSchema } from '../../utils/rental-validation'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { logger } from '../utils/logger'
import {
  deleteRentalById,
  findRentalByUuid,
  insertRentalItem,
  insertRentalRequest,
  insertRentalStatusHistory,
} from '../repositories/rental.repository'
import { ensureChatBookingCustomer, type ChatBookingAccess } from './booking-customer'
import { expireUnconfirmedRentals } from './cron.service'
import { sendTemplatedEmail } from './email.service'
import { buildQuote } from './rental.service'
import { getSupabaseAdminClient } from '../utils/supabase'
import { sendChatWaiverInvite } from './waiver.service'

function siteUrl() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

/**
 * Public JRY chat booking for guests (and signed-in users on the guided path).
 * Email is required. Occupancy matches customer createRental (drafts hold stock).
 * New accounts get a one-time password by email; existing accounts get a magic link.
 * The password is never returned to the chat UI.
 */
export async function createChatGuestRental(event: H3Event, raw: CreateChatGuestRentalInput) {
  const input = createChatGuestRentalSchema.parse(raw)
  const email = input.email.trim().toLowerCase()
  if (isPlaceholderBookingEmail(email)) {
    throw new AppError('Enter a real email address.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const client = getSupabaseAdminClient()
  await expireUnconfirmedRentals(event).catch(() => undefined)

  const { profileId: customerId, access } = await ensureChatBookingCustomer(client, {
    email,
    firstName: input.firstName,
    lastName: input.lastName,
    phone: input.phone,
  })

  const quote = await buildQuote(client, {
    productUuid: input.productUuid,
    productSlug: input.productSlug,
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    pickupTime: input.pickupTime,
    quantity: input.quantity,
    hours: input.hours,
    addons: [],
  })

  if (!quote.canFulfill) {
    throw new AppError(
      quote.hasBlockedDates
        ? 'Those dates are blocked by the shop.'
        : 'Those dates are not available. Another request already holds that kit.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const created = await insertRentalRequest(client, {
    customer_id: customerId,
    starts_on: quote.startsOn,
    ends_on: quote.endsOn,
    pickup_at: quote.pickupAt,
    return_at: quote.returnAt,
    billing_unit: quote.billingUnit,
    billed_hours: quote.billingUnit === 'hour' ? quote.hours : null,
    status: 'draft',
    subtotal: quote.subtotal,
    deposit_amount: quote.depositAmount,
    discount_amount: 0,
    tax_amount: 0,
    total_amount: quote.totalAmount,
    notes: input.notes || null,
  })

  try {
    await insertRentalItem(client, {
      rental_id: created.id,
      product_id: quote.productId,
      quantity: quote.quantity,
      daily_price: quote.dailyPrice,
      line_total: quote.lineTotal,
      billing_unit: quote.billingUnit,
      billed_hours: quote.billingUnit === 'hour' ? quote.hours : null,
      hourly_price: quote.billingUnit === 'hour' ? quote.hourlyPrice : null,
      booked_on_sale: quote.bookedOnSale,
    })

    const { persistRentalAddonLines } = await import('./addon.service')
    await persistRentalAddonLines(client, created.id, [])

    await insertRentalStatusHistory(client, {
      rentalId: created.id,
      fromStatus: null,
      toStatus: 'draft',
      changedBy: customerId,
      note: 'Customer started a rental request via chat.',
    })
  }
  catch (error) {
    await deleteRentalById(client, created.id)
    throw error
  }

  try {
    const { applyBookingCommissioner } = await import('./commissioner.service')
    await applyBookingCommissioner(client, {
      id: created.id,
      uuid: created.uuid,
      code: created.code,
      status: 'draft',
    }, customerId, {
      productUuid: quote.product.uuid,
      productName: quote.product.name,
      startsOn: quote.startsOn,
      endsOn: quote.endsOn,
      quantity: quote.quantity,
      hours: quote.hours,
    }, {
      referralCommissionerUuid: null,
    })
  }
  catch (error) {
    logger.warn('Commissioner was not applied to a chat guest booking', {
      rentalCode: created.code,
      error: error instanceof Error ? error.message : String(error),
    })
  }

  const row = await findRentalByUuid(client, created.uuid)
  if (!row) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = toShopRental(row)
  await recordAudit(event, client, {
    action: 'rental.create',
    entity: 'rental_requests',
    entityId: rental.uuid,
    next: { code: rental.code, status: rental.status, source: 'chat' },
  })

  let waiverUrl: string | null = null
  let emailSent = false
  try {
    const invite = await sendChatWaiverInvite(event, client, rental.uuid, { email })
    waiverUrl = invite.waiverUrl
    emailSent = invite.sent
  }
  catch (error) {
    logger.warn('Chat guest waiver invite was not minted', {
      rentalCode: rental.code,
      error: error instanceof Error ? error.message : String(error),
    })
  }

  const loginEmailSent = await sendChatBookingAccessEmail({
    email,
    customerName: [input.firstName, input.lastName].filter(Boolean).join(' '),
    rentalCode: rental.code,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    waiverUrl,
    access,
  })

  // An existing account's waiver link shows that customer's contact details, so it goes only to their inbox.
  const signedInProfileId = (event.context as { authProfileId?: number | null }).authProfileId
  const existingAccount = access.kind !== 'temp_password' && signedInProfileId !== customerId
  return {
    rental,
    waiverUrl: existingAccount ? null : waiverUrl,
    waiverEmailedOnly: existingAccount && Boolean(waiverUrl) && (emailSent || loginEmailSent),
    emailSent,
    loginEmailSent,
    loginKind: access.kind,
    email,
  }
}

async function sendChatBookingAccessEmail(input: {
  email: string
  customerName: string
  rentalCode: string
  startsOn: string
  endsOn: string
  waiverUrl: string | null
  access: ChatBookingAccess
}) {
  try {
    const mail = chatBookingAccessEmail({
      customerName: input.customerName,
      rentalCode: input.rentalCode,
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      email: input.email,
      loginUrl: `${siteUrl()}/login`,
      waiverUrl: input.waiverUrl,
      tempPassword: input.access.kind === 'temp_password' ? input.access.tempPassword : null,
      magicLinkUrl: input.access.kind === 'magic_link' ? input.access.magicLinkUrl : null,
    })
    await sendTemplatedEmail(getSupabaseAdminClient(), {
      to: input.email,
      template: EMAIL_TEMPLATES.CHAT_BOOKING_ACCESS,
      entityKey: `${input.rentalCode}:${input.email}:access`,
      subject: mail.subject,
      html: mail.html,
    })
    return true
  }
  catch (error) {
    logger.warn('Chat booking access email was not sent', {
      rentalCode: input.rentalCode,
      error: error instanceof Error ? error.message : String(error),
    })
    return false
  }
}
