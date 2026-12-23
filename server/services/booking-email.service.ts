import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PublicRental } from '../../types/rental'
import { RENTAL_REQUEST_NOTIFY_EMAIL } from '../../utils/constants'
import { EMAIL_TEMPLATES } from '../../utils/email'
import { rentalReceivedCustomerEmail, rentalSubmittedStaffEmail } from '../../utils/email-templates'
import { rentalPeriodDays } from '../../utils/rental-window'
import { accountEmail } from '../utils/account-email'
import { logger } from '../utils/logger'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findProfileById } from '../repositories/profile.repository'
import { findRentalIdentity } from '../repositories/rental.repository'
import { sendTemplatedEmail } from './email.service'
import { notifyCustomer } from './notification.service'

type Client = SupabaseClient<Database>

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

type BookingEmailRental = Pick<
  PublicRental,
  | 'uuid'
  | 'code'
  | 'startsOn'
  | 'endsOn'
  | 'pickupAt'
  | 'returnAt'
  | 'billingUnit'
  | 'billedHours'
  | 'totalAmount'
  | 'depositAmount'
  | 'notes'
  | 'items'
  | 'customer'
>

async function resolveCustomerContact(client: Client, rental: BookingEmailRental) {
  const identity = await findRentalIdentity(client, rental.uuid)
  const profile = identity ? await findProfileById(client, identity.customer_id) : null
  const email = profile?.user_id ? await accountEmail(profile.user_id) : null
  const customerName = [rental.customer?.firstName, rental.customer?.lastName].filter(Boolean).join(' ')
    || [profile?.first_name, profile?.last_name].filter(Boolean).join(' ')
    || 'Customer'
  const customerPhone = rental.customer?.phone || profile?.phone || ''
  return { email, customerName, customerPhone }
}

/** Emails the shop inbox when a booking becomes pending. */
export async function notifyShopNewBooking(rental: BookingEmailRental) {
  const admin = getSupabaseAdminClient()
  const { email, customerName, customerPhone } = await resolveCustomerContact(admin, rental)
  const item = rental.items[0]
  const days = rentalPeriodDays(rental.startsOn, rental.endsOn)
  const hours = rental.billingUnit === 'hour'
    ? (rental.billedHours ?? item?.billedHours ?? null)
    : null

  const message = rentalSubmittedStaffEmail({
    rentalCode: rental.code,
    customerName,
    customerEmail: email && !isPlaceholderBookingEmail(email) ? email : 'Not on file',
    customerPhone,
    billingUnit: rental.billingUnit === 'hour' ? 'hour' : 'day',
    days,
    hours,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    pickupAt: rental.pickupAt,
    returnAt: rental.returnAt,
    items: rental.items.map(line => ({
      name: line.product.name,
      quantity: line.quantity,
      lineTotal: line.lineTotal,
    })),
    totalAmount: rental.totalAmount,
    depositAmount: rental.depositAmount,
    notes: rental.notes,
    adminUrl: `${siteOrigin()}/admin/rentals/${rental.code}`,
  })

  const result = await sendTemplatedEmail(admin, {
    to: RENTAL_REQUEST_NOTIFY_EMAIL,
    template: EMAIL_TEMPLATES.RENTAL_SUBMITTED,
    entityKey: rental.uuid,
    subject: message.subject,
    html: message.html,
  })

  if (result?.status !== 'sent') {
    logger.warn('Shop new-booking email was not delivered', {
      rentalCode: rental.code,
      status: result?.status ?? 'missing',
    })
  }
}

/** Emails the customer when a booking is first received (skips walk-in placeholders). */
export async function notifyCustomerBookingReceived(rental: BookingEmailRental) {
  const admin = getSupabaseAdminClient()
  const identity = await findRentalIdentity(admin, rental.uuid)
  if (identity) {
    await notifyCustomer(admin, {
      recipientId: identity.customer_id,
      type: 'rental.received',
      title: 'Booking received',
      body: `We received rental ${rental.code}. The shop will confirm it before payment.`,
      rentalUuid: rental.uuid,
      rentalCode: rental.code,
    }).catch(() => undefined)
  }

  const { email, customerName } = await resolveCustomerContact(admin, rental)
  if (!email || isPlaceholderBookingEmail(email)) {
    return
  }

  const item = rental.items[0]
  if (!item) {
    return
  }

  const message = rentalReceivedCustomerEmail({
    customerName,
    rentalCode: rental.code,
    equipmentName: item.product.name,
    quantity: item.quantity,
    billingUnit: rental.billingUnit === 'hour' ? 'hour' : 'day',
    days: rentalPeriodDays(rental.startsOn, rental.endsOn),
    hours: rental.billingUnit === 'hour' ? (rental.billedHours ?? item.billedHours ?? null) : null,
    pickupAt: rental.pickupAt,
    returnAt: rental.returnAt,
    rentalUrl: `${siteOrigin()}/rentals/${rental.code}`,
    siteUrl: siteOrigin(),
  })

  const result = await sendTemplatedEmail(admin, {
    to: email,
    template: EMAIL_TEMPLATES.RENTAL_RECEIVED,
    entityKey: rental.uuid,
    subject: message.subject,
    html: message.html,
  })

  if (result?.status !== 'sent') {
    logger.warn('Customer booking-received email was not delivered', {
      rentalCode: rental.code,
      status: result?.status ?? 'missing',
    })
  }
}

/** Shop + customer notices for a newly pending booking. Failures are logged only. */
export async function notifyNewBookingEmails(rental: BookingEmailRental) {
  await Promise.allSettled([
    notifyShopNewBooking(rental),
    notifyCustomerBookingReceived(rental),
  ]).then((results) => {
    for (const result of results) {
      if (result.status === 'rejected') {
        logger.warn('New booking email notify failed', {
          rentalCode: rental.code,
          cause: result.reason instanceof Error ? result.reason.message : String(result.reason),
        })
      }
    }
  })
}
