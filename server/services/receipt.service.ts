import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { ReceiptSnapshot } from '../../types/receipt'
import type { RentalReminderInput } from '../../utils/receipt-validation'
import { APP_NAME, BUSINESS_CURRENCY } from '../../utils/constants'
import { EMAIL_TEMPLATES } from '../../utils/email'
import { receiptCopyEmail, receiptIssuedEmail, rentalReminderEmail } from '../../utils/email-templates'
import { RECEIPT_PURPOSE_LABELS, buildReceiptStatement, isReceiptNumber, paymentPurpose, receiptBookingBaseRent, receiptBookingWindow, receiptDiscounts, receiptReceivedByName, toPublicReceipt, withReceiptSaleOriginals } from '../../utils/receipt'
import { rentalPeriodDays } from '../../utils/rental-window'
import { formatBookingDate, formatBusinessDate, formatBusinessDateTime } from '../../utils/datetime'
import { LATE_FEE_TYPE_LABELS, type LateFeeType } from '../../utils/late-fee'
import { isRentalCode, toPublicRental } from '../../utils/rental'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findBusinessProfile } from '../repositories/business.repository'
import { findProductByUuid } from '../repositories/product.repository'
import { findProfileById } from '../repositories/profile.repository'
import { findRentalByCode, findRentalByUuid, findRentalIdentity, findRentalIdentityById } from '../repositories/rental.repository'
import { findReceiptByNumber, findReceiptByPaymentId, findReceiptByUuid, insertReceipt, listReceiptsByRentalId } from '../repositories/receipt.repository'
import { findRentalExtension, listRentalExtensions } from '../repositories/rental-extension.repository'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { buildReceiptPdf } from '../utils/receipt-pdf'
import { signatureHasInk } from '../utils/waiver-pdf'
import { logger } from '../utils/logger'
import { sendTemplatedEmail } from './email.service'
import { notifyCustomer } from './notification.service'
import { notificationDedupeKey } from '../../utils/notification'

type Client = SupabaseClient<Database>

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

async function customerEmail(admin: Client, userId: string) {
  const { data, error } = await admin.auth.admin.getUserById(userId)
  if (error || !data.user?.email) {
    return null
  }
  return data.user.email
}

function buildSnapshot(input: {
  rental: ReturnType<typeof toPublicRental>
  payment: {
    uuid: string
    amount: number
    currency: string
    provider: string
    paid_at: string | null
  }
  purpose: ReturnType<typeof paymentPurpose>
  description: string
  customerName: string
  customerEmail: string | null
  business: { name: string, email: string | null, phone: string | null, address: string | null, currency: string }
  receivedBySignature?: string | null
  receivedBy?: string | null
}): ReceiptSnapshot {
  return {
    receiptNumber: '',
    issuedAt: new Date().toISOString(),
    currency: input.payment.currency || input.business.currency || BUSINESS_CURRENCY,
    purpose: input.purpose,
    description: input.description,
    rental: {
      uuid: input.rental.uuid,
      code: input.rental.code,
      startsOn: input.rental.startsOn,
      endsOn: input.rental.endsOn,
    },
    customer: {
      name: input.customerName,
      email: input.customerEmail,
    },
    business: {
      name: input.business.name || APP_NAME,
      email: input.business.email,
      phone: input.business.phone,
      address: input.business.address,
    },
    items: input.rental.items.map(item => ({
      name: item.product.name,
      sku: item.product.sku,
      quantity: item.quantity,
      dailyPrice: item.dailyPrice,
      lineTotal: item.lineTotal,
      ...(item.billingUnit === 'hour'
        ? { billingUnit: 'hour' as const, billedHours: item.billedHours, hourlyPrice: item.hourlyPrice }
        : {}),
    })),
    addons: (input.rental.addons ?? []).map(item => ({
      name: item.addon.name,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      lineTotal: item.lineTotal,
    })),
    amounts: {
      subtotal: input.rental.subtotal,
      depositAmount: input.rental.depositAmount,
      totalAmount: input.rental.totalAmount,
      paidAmount: Number(input.payment.amount),
    },
    payment: {
      uuid: input.payment.uuid,
      provider: input.payment.provider,
      paidAt: input.payment.paid_at,
    },
    receivedBy: input.receivedBy || receiptReceivedByName({}),
    ...(input.receivedBySignature
      ? { receivedBySignature: input.receivedBySignature }
      : {}),
  }
}

async function paymentDescription(admin: Client, purpose: ReturnType<typeof paymentPurpose>, metadata: unknown) {
  const record = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata as Record<string, unknown> : {}
  if (purpose === 'extension' && typeof record.extensionUuid === 'string') {
    const extension = await findRentalExtension(admin, record.extensionUuid).catch(() => null)
    if (extension) {
      return `Booking extension · ${formatBookingDate(extension.previous_ends_on)} – ${formatBookingDate(extension.ends_on)}`
    }
  }
  if (purpose === 'late_fee' && typeof record.lateFeeType === 'string' && record.lateFeeType in LATE_FEE_TYPE_LABELS) {
    return `Late fee · ${LATE_FEE_TYPE_LABELS[record.lateFeeType as LateFeeType]}`
  }
  return RECEIPT_PURPOSE_LABELS[purpose]
}

export async function issueReceiptForPayment(
  event: H3Event,
  payment: {
    id: number
    uuid: string
    amount: number
    currency: string
    provider: string
    paid_at: string | null
    rental_id: number
    customer_id: number
    status: string
    metadata?: unknown
  },
  options?: {
    receivedBySignature?: string | null
  },
) {
  if (payment.status !== 'paid') {
    return null
  }

  const admin = getSupabaseAdminClient()
  const existing = await findReceiptByPaymentId(admin, payment.id)
  if (existing) {
    return toPublicReceipt(existing)
  }

  const rentalIdentity = await findRentalIdentityById(admin, payment.rental_id)
  const rentalRow = rentalIdentity ? await findRentalByUuid(admin, rentalIdentity.uuid) : null
  const profile = await findProfileById(admin, payment.customer_id)
  if (!rentalRow || !profile) {
    throw new AppError('We could not issue that receipt.', 404, ERROR_CODES.NOT_FOUND)
  }

  let receivedBySignature = options?.receivedBySignature?.trim() || null
  if (receivedBySignature) {
    if (!(await signatureHasInk(receivedBySignature))) {
      throw new AppError('Sign the receipt before recording payment.', 422, ERROR_CODES.VALIDATION_ERROR)
    }
  }
  else {
    receivedBySignature = null
  }

  const email = await customerEmail(admin, profile.user_id)
  const business = await findBusinessProfile(admin)
  const rental = toPublicRental(rentalRow)
  const purpose = paymentPurpose(payment.metadata)
  const metadata = payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata)
    ? payment.metadata as Record<string, unknown>
    : {}
  let commissionerName: string | null = null
  if (metadata.recordedBy === 'commissioner' && rentalIdentity?.commissioner_id) {
    const commissioner = await findProfileById(admin, rentalIdentity.commissioner_id)
    commissionerName = [commissioner?.first_name, commissioner?.last_name].filter(Boolean).join(' ') || null
  }
  const snapshot = await withSalePricesOnSnapshot(admin, rental, buildSnapshot({
    rental,
    payment,
    purpose,
    description: await paymentDescription(admin, purpose, payment.metadata),
    customerName: [profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'Customer',
    customerEmail: email,
    business,
    receivedBySignature,
    receivedBy: receiptReceivedByName({
      recordedBy: metadata.recordedBy,
      commissionerName,
    }),
  }))

  let row
  try {
    row = await insertReceipt(admin, {
      rental_id: payment.rental_id,
      payment_id: payment.id,
      snapshot: snapshot as unknown as Json,
    })
  }
  catch (error) {
    if (error instanceof AppError && error.code === ERROR_CODES.CONFLICT) {
      const raced = await findReceiptByPaymentId(admin, payment.id)
      return raced ? toPublicReceipt(raced) : null
    }
    throw error
  }

  const receipt = toPublicReceipt(row)
  await recordAudit(event, admin, {
    action: 'receipt.issue',
    entity: 'receipts',
    entityId: receipt.uuid,
    next: { receiptNumber: receipt.receiptNumber, rentalCode: rental.code },
  })

  const deliverTo = email && !isPlaceholderBookingEmail(email) ? email : null
  if (deliverTo) {
    const origin = siteOrigin()
    const message = receiptIssuedEmail(
      receipt.snapshot,
      `${origin}/receipts/${receipt.receiptNumber}`,
      origin,
    )
    let attachments: Awaited<ReturnType<typeof buildReceiptPdf>>[] = []
    try {
      const pdf = await buildReceiptPdf(receipt.snapshot, origin)
      attachments = [pdf]
    }
    catch (error) {
      logger.warn('Receipt PDF attachment was not built', {
        receiptNumber: receipt.receiptNumber,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : undefined,
      })
    }

    const result = await sendTemplatedEmail(admin, {
      to: deliverTo,
      template: EMAIL_TEMPLATES.RECEIPT_ISSUED,
      entityKey: receipt.uuid,
      subject: message.subject,
      html: message.html,
      attachments: attachments.map(file => ({
        filename: file.filename,
        content: file.bytes,
        contentType: file.contentType,
      })),
    })
    if (result?.status !== 'sent') {
      logger.warn('Receipt email was not delivered', {
        receiptNumber: receipt.receiptNumber,
        rentalCode: rental.code,
        status: result?.status ?? 'missing',
      })
    }
  }
  else if (email) {
    logger.info('Receipt email skipped for walk-in placeholder address', {
      receiptNumber: receipt.receiptNumber,
      rentalCode: rental.code,
    })
  }

  return receipt
}

async function withSalePricesOnSnapshot(
  admin: Client,
  rental: ReturnType<typeof toPublicRental>,
  snapshot: ReceiptSnapshot,
): Promise<ReceiptSnapshot> {
  try {
    const products = new Map<string, Awaited<ReturnType<typeof findProductByUuid>>>()
    for (const item of rental.items) {
      if (!products.has(item.product.uuid)) {
        products.set(item.product.uuid, await findProductByUuid(admin, item.product.uuid).catch(() => null))
      }
    }
    const sources = rental.items.flatMap((item) => {
      const product = products.get(item.product.uuid)
      if (!product) {
        return []
      }
      return [{
        sku: item.product.sku,
        quantity: item.quantity,
        dailyPrice: item.dailyPrice,
        hourlyPrice: item.hourlyPrice,
        billingUnit: item.billingUnit,
        regularDailyPrice: Number(product.daily_price),
        saleDailyPrice: product.sale_daily_price === null || product.sale_daily_price === undefined
          ? null
          : Number(product.sale_daily_price),
        regularHourlyPrice: product.hourly_price === null || product.hourly_price === undefined
          ? null
          : Number(product.hourly_price),
        saleHourlyPrice: product.sale_hourly_price === null || product.sale_hourly_price === undefined
          ? null
          : Number(product.sale_hourly_price),
      }]
    })
    return {
      ...snapshot,
      items: withReceiptSaleOriginals(snapshot.items, sources),
    }
  }
  catch {
    return snapshot
  }
}

function currentDiscounts(row: NonNullable<Awaited<ReturnType<typeof findRentalByUuid>>>) {
  const rental = toPublicRental(row)
  return receiptDiscounts(rental, rentalPeriodDays(rental.startsOn, rental.endsOn))
}

function extensionRefs(rows: Awaited<ReturnType<typeof listRentalExtensions>>) {
  return rows.map(row => ({
    previousEndsOn: row.previous_ends_on,
    addedAmount: Number(row.added_amount),
    cancelledAt: row.cancelled_at ?? null,
    createdAt: row.created_at,
  }))
}

/** Long-stay / voucher for a booking receipt — original kit window, excluding extension rent. */
function bookingDiscounts(
  row: NonNullable<Awaited<ReturnType<typeof findRentalByUuid>>>,
  period: { startsOn: string, endsOn: string, days: number },
  extensions: ReturnType<typeof extensionRefs>,
) {
  const rental = toPublicRental(row)
  const baseRent = receiptBookingBaseRent({
    itemLineTotals: rental.items.map(item => item.lineTotal),
    extensions,
  })
  const items = rental.items.map((item, index) => ({
    dailyPrice: item.dailyPrice,
    quantity: item.quantity,
    lineTotal: index === 0 ? baseRent : 0,
    billingUnit: item.billingUnit,
    billedHours: item.billedHours,
    hourlyPrice: item.hourlyPrice,
  }))
  return receiptDiscounts({
    startsOn: period.startsOn,
    endsOn: period.endsOn,
    discountAmount: rental.discountAmount,
    walletAmount: rental.walletAmount,
    voucher: rental.voucher,
    items,
  }, period.days)
}

export async function getOwnReceipt(client: Client, identifier: string) {
  const row = isUuid(identifier)
    ? await findReceiptByUuid(client, identifier)
    : isReceiptNumber(identifier)
      ? await findReceiptByNumber(client, identifier)
      : null

  if (!row) {
    throw new AppError('Receipt not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const receipt = toPublicReceipt(row)
  const admin = getSupabaseAdminClient()
  const [related, business, rentalIdentity] = await Promise.all([
    listReceiptsByRentalId(admin, row.rental_id).catch(() => []),
    findBusinessProfile(admin).catch(() => null),
    findRentalIdentityById(admin, row.rental_id).catch(() => null),
  ])
  const rentalRow = rentalIdentity ? await findRentalByUuid(admin, rentalIdentity.uuid).catch(() => null) : null
  const snapshot = rentalRow
    ? await withSalePricesOnSnapshot(admin, toPublicRental(rentalRow), receipt.snapshot)
    : receipt.snapshot
  const extensionRows = rentalRow
    ? await listRentalExtensions(admin, row.rental_id).catch(() => [])
    : []
  const extensions = extensionRefs(extensionRows)
  const purpose = snapshot.purpose ?? 'booking'
  const bookingPeriod = rentalRow
    ? receiptBookingWindow({
        startsOn: rentalRow.starts_on,
        endsOn: rentalRow.ends_on,
        extensions,
        snapshot: receipt.snapshot.rental,
      })
    : receiptBookingWindow({ snapshot: receipt.snapshot.rental })
  return {
    ...receipt,
    snapshot,
    statement: buildReceiptStatement(related, receipt.receiptNumber),
    business: business
      ? { name: business.name, email: business.email, phone: business.phone, address: business.address }
      : undefined,
    rental: rentalRow
      ? { startsOn: rentalRow.starts_on, endsOn: rentalRow.ends_on, pickupAt: rentalRow.pickup_at, returnAt: rentalRow.return_at }
      : undefined,
    bookingPeriod,
    discounts: rentalRow
      ? (purpose === 'booking'
          ? bookingDiscounts(rentalRow, bookingPeriod, extensions)
          : currentDiscounts(rentalRow))
      : undefined,
  }
}

export async function sendOwnReceiptCopy(event: H3Event, client: Client, identifier: string, email: string) {
  const receipt = await getOwnReceipt(client, identifier)
  const message = receiptCopyEmail(receipt)
  const admin = getSupabaseAdminClient()
  const origin = siteOrigin()
  let attachments: { filename: string, content: Buffer, contentType: string }[] = []
  try {
    const pdf = await buildReceiptPdf(receipt.snapshot, origin)
    attachments = [{
      filename: pdf.filename,
      content: pdf.bytes,
      contentType: pdf.contentType,
    }]
  }
  catch (error) {
    logger.warn('Receipt copy PDF attachment was not built', {
      receiptNumber: receipt.receiptNumber,
      errorName: error instanceof Error ? error.name : 'UnknownError',
    })
  }
  const result = await sendTemplatedEmail(admin, {
    to: email,
    template: EMAIL_TEMPLATES.RECEIPT_COPY,
    entityKey: `${receipt.uuid}:${email.toLowerCase()}`,
    subject: message.subject,
    html: message.html,
    attachments,
  })

  await recordAudit(event, admin, {
    action: 'email.receipt_copy',
    entity: 'receipts',
    entityId: receipt.uuid,
    next: { status: result?.status ?? 'failed' },
  })

  if (result?.status !== 'sent') {
    throw new AppError('We could not email that acknowledgement receipt. Try again in a moment.', 409, ERROR_CODES.CONFLICT)
  }

  return { status: 'sent' as const }
}

export async function sendRentalReminder(
  event: H3Event,
  input: Omit<RentalReminderInput, 'type'> & { type: 'pickup' | 'return' | 'returnToday' | 'late' },
) {
  const admin = getSupabaseAdminClient()
  const identifier = input.rentalUuid || input.rentalCode || ''
  const rentalRow = isUuid(identifier)
    ? await findRentalByUuid(admin, identifier)
    : isRentalCode(identifier)
      ? await findRentalByCode(admin, identifier)
      : null

  if (!rentalRow) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = toPublicRental(rentalRow)
  const identity = await findRentalIdentity(admin, rental.uuid)
  const profile = identity ? await findProfileById(admin, identity.customer_id) : null
  if (!identity || !profile) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const pickupWhen = rental.pickupAt ? formatBusinessDateTime(rental.pickupAt) : formatBusinessDate(rental.startsOn)
  const returnWhen = rental.returnAt ? formatBusinessDateTime(rental.returnAt) : formatBusinessDate(rental.endsOn)
  const notice = input.type === 'pickup'
    ? {
        type: 'rental.reminder.pickup',
        title: 'Pickup reminder',
        body: `Your rental ${rental.code} starts on ${pickupWhen}. Please bring a valid ID and your signed waiver.`,
      }
    : input.type === 'late'
      ? {
          type: 'rental.reminder.late',
          title: 'Late return',
          body: `Your rental ${rental.code} is past its return time. Please return the equipment. A late fee applies until the shop receives it.`,
        }
      : input.type === 'returnToday'
        ? {
            type: 'rental.reminder.return.today',
            title: 'Return today',
            body: `Your rental ${rental.code} is due back today at ${returnWhen}. Return the equipment on time. If you keep it after that time, a late fee will apply.`,
          }
        : {
            type: 'rental.reminder.return',
            title: 'Return reminder',
            body: `Your rental ${rental.code} is due back on ${returnWhen}. Return the equipment on time. If you keep it after that time, a late fee will apply.`,
          }

  await notifyCustomer(admin, {
    recipientId: identity.customer_id,
    type: notice.type,
    title: notice.title,
    body: notice.body,
    rentalUuid: rental.uuid,
    rentalCode: rental.code,
    dedupeKey: notificationDedupeKey([notice.type, rental.uuid, rental.startsOn, rental.endsOn]),
  })

  const email = profile.user_id ? await customerEmail(admin, profile.user_id) : null
  const deliverTo = email && !isPlaceholderBookingEmail(email) ? email : null
  if (!deliverTo) {
    await recordAudit(event, admin, {
      action: 'email.reminder',
      entity: 'rental_requests',
      entityId: rental.uuid,
      next: { type: input.type, status: 'skipped' },
    })
    return {
      rental: { uuid: rental.uuid, code: rental.code },
      type: input.type,
      status: 'skipped' as const,
    }
  }

  const customerName = [profile.first_name, profile.last_name].filter(Boolean).join(' ') || 'Customer'
  const template = input.type === 'pickup'
    ? EMAIL_TEMPLATES.RENTAL_REMINDER_PICKUP
    : input.type === 'late'
      ? EMAIL_TEMPLATES.RENTAL_REMINDER_LATE
      : input.type === 'returnToday'
        ? EMAIL_TEMPLATES.RENTAL_REMINDER_RETURN_TODAY
        : EMAIL_TEMPLATES.RENTAL_REMINDER_RETURN
  const message = rentalReminderEmail({
    type: input.type,
    customerName,
    rentalCode: rental.code,
    startsOn: rental.startsOn,
    endsOn: rental.endsOn,
    pickupAt: rental.pickupAt,
    returnAt: rental.returnAt,
    rentalUrl: `${siteOrigin()}/rentals/${rental.code}`,
  })

  const result = await sendTemplatedEmail(admin, {
    to: deliverTo,
    template,
    entityKey: `${rental.uuid}:${rental.startsOn}:${rental.endsOn}`,
    subject: message.subject,
    html: message.html,
  })

  await recordAudit(event, admin, {
    action: 'email.reminder',
    entity: 'rental_requests',
    entityId: rental.uuid,
    next: { type: input.type, status: result?.status ?? 'failed' },
  })

  return {
    rental: { uuid: rental.uuid, code: rental.code },
    type: input.type,
    status: result?.status ?? 'failed',
  }
}
