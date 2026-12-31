import { sanitizeSearchTerm } from '../../utils/request-security'
import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { VoucherInput } from '../../utils/voucher-validation'
import type { VoucherStatus } from '../../utils/constants'
import { calendarDateInZone } from '../../utils/datetime'
import { amountDue, toPublicRental } from '../../utils/rental'
import { rentalHasWalletCredit, rentalTotalAfterCredits, VOUCHER_BLOCKED_BY_WALLET } from '../../utils/wallet'
import { rentalPeriodDays } from '../../utils/rental-window'
import {
  buildVoucherUsageAnalytics,
  normalizeVoucherCode,
  quoteVoucherDiscount,
  toOwnedVoucher,
  toPublicVoucher,
  voucherIsRedeemable,
  voucherOwnerAllowsRedeem,
} from '../../utils/voucher'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { logger } from '../utils/logger'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findCommissionerUuidForPromoVoucher } from '../repositories/promo-qr.repository'
import {
  countPriorCustomerBookings,
  findRentalByUuid,
  findRentalIdentity,
  updateRentalDiscount,
} from '../repositories/rental.repository'
import { findProfileById } from '../repositories/profile.repository'
import { accountEmail } from '../utils/account-email'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import {
  decrementVoucherRedemption,
  deleteRedemptionByRentalId,
  findRedemptionByRentalId,
  findVoucherByCode,
  findVoucherByUuid,
  incrementVoucherRedemption,
  insertRedemption,
  insertVoucher,
  listActiveVouchersByOwner,
  listVouchers,
  loadAdminVoucherUsage,
  summarizeAdminVouchers,
  updateVoucherByUuid,
} from '../repositories/voucher.repository'
import { listRewardVoucherIdsByCustomer } from '../repositories/feedback.repository'
import { findOpenPaymentByRentalId, updatePaymentByUuid } from '../repositories/payment.repository'
import { getOwnRental } from './rental.service'

type Client = SupabaseClient<Database>

function sanitizeSearch(value?: string) {
  return sanitizeSearchTerm(value)
}

export async function listAdminVouchers(client: Client, query: {
  search?: string
  status?: VoucherStatus
  page: number
  pageSize: number
}) {
  const from = (query.page - 1) * query.pageSize
  const [{ rows, total }, summary, usage] = await Promise.all([
    listVouchers(client, {
      search: sanitizeSearch(query.search),
      status: query.status,
      from,
      to: from + query.pageSize - 1,
    }),
    summarizeAdminVouchers(client),
    loadAdminVoucherUsage(client),
  ])

  return {
    items: rows.map(toPublicVoucher),
    page: query.page,
    pageSize: query.pageSize,
    total,
    summary: {
      ...summary,
      ...buildVoucherUsageAnalytics(usage),
    },
  }
}

/**
 * The signed-in customer's own personal codes, for their profile.
 * Customers cannot read `vouchers` themselves, so this uses the service-role client
 * and filters by the caller's profile id resolved on the server.
 */
export async function listOwnVouchers(profileId: number) {
  const admin = getSupabaseAdminClient()
  // Thank-you codes given before vouchers carried an owner are found through the customer's bookings.
  const earnedIds = await listRewardVoucherIdsByCustomer(admin, profileId)
  const rows = await listActiveVouchersByOwner(admin, profileId, earnedIds)
  return { items: rows.map(row => toOwnedVoucher(row)) }
}

export async function saveAdminVoucher(event: H3Event, client: Client, input: VoucherInput, uuid?: string) {
  const payload = {
    name: input.name,
    code: input.code,
    discount_type: input.discountType,
    discount_value: input.discountValue,
    max_redemptions: input.maxRedemptions,
    min_subtotal: input.minSubtotal,
    starts_on: input.startsOn,
    ends_on: input.endsOn,
    status: input.status,
    first_time_only: input.firstTimeOnly,
  }

  const previous = uuid ? await findVoucherByUuid(client, uuid) : null
  if (uuid && !previous) {
    throw new AppError('Voucher not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const row = uuid
    ? await updateVoucherByUuid(client, uuid, payload)
    : await insertVoucher(client, payload)

  await recordAudit(event, client, {
    action: uuid ? 'voucher.update' : 'voucher.create',
    entity: 'vouchers',
    entityId: row.uuid,
    previous: previous
      ? { uuid: previous.uuid, code: previous.code, status: previous.status, firstTimeOnly: Boolean(previous.first_time_only) }
      : null,
    next: {
      uuid: row.uuid,
      code: row.code,
      status: row.status,
      firstTimeOnly: Boolean(row.first_time_only),
    } as unknown as Json,
  })

  return toPublicVoucher(row)
}

async function assertFirstTimeBookerEligible(
  admin: Client,
  customerId: number,
  rentalUuid: string,
) {
  const profile = await findProfileById(admin, customerId)
  const email = await accountEmail(profile?.user_id)
  // Account email identifies the customer. Placeholder guest emails are unique per walk-in.
  if (!email) {
    throw new AppError(
      'We could not verify your account email for this first-time voucher.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const priorCount = await countPriorCustomerBookings(admin, customerId, rentalUuid)
  if (priorCount > 0) {
    throw new AppError(
      isPlaceholderBookingEmail(email)
        ? 'That voucher is only for first-time bookers.'
        : 'That voucher is only for first-time bookers. This email already has a booking history.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }
}

async function syncOpenPaymentAmount(admin: Client, rentalId: number, amount: number) {
  const open = await findOpenPaymentByRentalId(admin, rentalId)
  if (!open || ['paid', 'refunded'].includes(open.status)) {
    return
  }

  await updatePaymentByUuid(admin, open.uuid, { amount })
}

type VoucherEligibleRental = {
  uuid: string
  status: string
  subtotal: number
  depositAmount: number
  discountAmount: number
  walletAmount?: number
  totalAmount: number
}

type RentalIdentity = NonNullable<Awaited<ReturnType<typeof findRentalIdentity>>>

const VOUCHER_ELIGIBLE_STATUSES = ['draft', 'pending', 'awaiting_payment'] as const

function assertVoucherEditable(status: string, changing: boolean) {
  if (!VOUCHER_ELIGIBLE_STATUSES.includes(status as typeof VOUCHER_ELIGIBLE_STATUSES[number])) {
    throw new AppError(
      changing
        ? 'That rental can no longer change a voucher.'
        : 'That rental can no longer accept a voucher.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }
  if (['paid', 'approved', 'completed'].includes(status)) {
    throw new AppError('A paid rental cannot accept a voucher.', 409, ERROR_CODES.CONFLICT)
  }
}

/**
 * When the voucher came from a promotion QR that names a commissioner,
 * credit that commissioner on the booking (same idea as a referral link).
 */
async function attributePromoQrCommissioner(
  admin: Client,
  identity: RentalIdentity,
  voucher: { id: number, uuid: string },
) {
  const commissionerUuid = await findCommissionerUuidForPromoVoucher(admin, voucher)
  if (!commissionerUuid) {
    return
  }

  const current = await findRentalByUuid(admin, identity.uuid)
  if (!current) {
    return
  }
  const { hostedContextForRental } = await import('./commissioner-hosting.service')
  if (await hostedContextForRental(identity.uuid)) {
    return
  }
  const mapped = toPublicRental(current)
  const item = mapped.items[0]
  if (!item?.product?.uuid) {
    return
  }

  try {
    const { syncAssignedCommission } = await import('./commissioner.service')
    await syncAssignedCommission(admin, {
      id: identity.id,
      uuid: identity.uuid,
      code: identity.code,
      status: mapped.status,
    }, {
      commissionerUuid,
      productUuid: item.product.uuid,
      productName: item.product.name,
      startsOn: mapped.startsOn,
      endsOn: mapped.endsOn,
      days: rentalPeriodDays(mapped.startsOn, mapped.endsOn),
      hours: mapped.billedHours,
      quantity: item.quantity,
    })
  }
  catch (error) {
    logger.warn('Promo QR commissioner was not applied after voucher use', {
      rentalCode: identity.code,
      voucherUuid: voucher.uuid,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

async function applyVoucherToRental(
  event: H3Event,
  rental: VoucherEligibleRental,
  identity: RentalIdentity,
  rawCode: string,
  auditAction: 'rental.voucher.apply' | 'rental.voucher.admin_apply' | 'rental.voucher.commissioner_apply',
  commissionerProfileId?: number,
) {
  assertVoucherEditable(rental.status, false)

  const admin = getSupabaseAdminClient()
  const code = normalizeVoucherCode(rawCode)
  const voucher = await findVoucherByCode(admin, code)
  if (!voucher) {
    throw new AppError('That voucher code is not valid.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!voucherOwnerAllowsRedeem(voucher.owner_profile_id, identity.customer_id, commissionerProfileId)) {
    throw new AppError(
      commissionerProfileId
        ? 'That voucher can only be used if it belongs to you or this customer.'
        : 'That voucher can only be used on the account that won it.',
      403,
      ERROR_CODES.FORBIDDEN,
    )
  }

  const reason = voucherIsRedeemable(voucher, rental.subtotal, calendarDateInZone())
  if (reason) {
    throw new AppError(reason, 409, ERROR_CODES.CONFLICT)
  }

  if (voucher.first_time_only) {
    await assertFirstTimeBookerEligible(admin, identity.customer_id, rental.uuid)
  }

  const existing = await findRedemptionByRentalId(admin, identity.id)
  if (existing?.code === code) {
    await attributePromoQrCommissioner(admin, identity, voucher)
    const current = await findRentalByUuid(admin, rental.uuid)
    if (!current) {
      throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    return toPublicRental(current)
  }

  if (rentalHasWalletCredit(Number(rental.walletAmount ?? 0))) {
    throw new AppError(VOUCHER_BLOCKED_BY_WALLET, 409, ERROR_CODES.CONFLICT)
  }

  const discountAmount = quoteVoucherDiscount({
    type: voucher.discount_type,
    value: Number(voucher.discount_value),
    subtotal: rental.subtotal,
  })
  const walletAmount = 0
  const totalAmount = rentalTotalAfterCredits(rental.subtotal, discountAmount, walletAmount)

  if (existing) {
    await deleteRedemptionByRentalId(admin, identity.id)
    await decrementVoucherRedemption(admin, existing.voucher_id)
  }

  await incrementVoucherRedemption(admin, voucher.id, voucher.max_redemptions)
  await insertRedemption(admin, {
    voucher_id: voucher.id,
    rental_id: identity.id,
    customer_id: identity.customer_id,
    code: voucher.code,
    name: voucher.name,
    discount_amount: discountAmount,
  })

  const row = await updateRentalDiscount(admin, rental.uuid, {
    discountAmount,
    walletAmount,
    totalAmount,
  })
  const { recastRentalWallet } = await import('./wallet.service')
  await recastRentalWallet(admin, rental.uuid)
  await syncOpenPaymentAmount(admin, identity.id, amountDue({
    totalAmount,
    depositAmount: rental.depositAmount,
  }))

  await recordAudit(event, admin, {
    action: auditAction,
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { discountAmount: rental.discountAmount, totalAmount: rental.totalAmount },
    next: { code: voucher.code, discountAmount, totalAmount },
  })

  await attributePromoQrCommissioner(admin, identity, voucher)
  const { resyncHostedCommissionForRental } = await import('./commissioner.service')
  await resyncHostedCommissionForRental(admin, rental.uuid)
  const credited = await findRentalByUuid(admin, rental.uuid)
  return toPublicRental(credited ?? row)
}

async function removeVoucherFromRental(
  event: H3Event,
  rental: VoucherEligibleRental,
  identity: RentalIdentity,
  auditAction: 'rental.voucher.remove' | 'rental.voucher.admin_remove' | 'rental.voucher.commissioner_remove',
) {
  assertVoucherEditable(rental.status, true)

  const admin = getSupabaseAdminClient()
  const existing = await findRedemptionByRentalId(admin, identity.id)
  if (!existing) {
    const current = await findRentalByUuid(admin, rental.uuid)
    if (!current) {
      throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    return toPublicRental(current)
  }

  await deleteRedemptionByRentalId(admin, identity.id)
  await decrementVoucherRedemption(admin, existing.voucher_id)

  const walletAmount = 0
  const totalAmount = rentalTotalAfterCredits(rental.subtotal, 0, walletAmount)
  const row = await updateRentalDiscount(admin, rental.uuid, {
    discountAmount: 0,
    walletAmount,
    totalAmount,
  })
  await syncOpenPaymentAmount(admin, identity.id, amountDue({
    totalAmount,
    depositAmount: rental.depositAmount,
  }))
  const { recastRentalWallet } = await import('./wallet.service')
  await recastRentalWallet(admin, rental.uuid)

  await recordAudit(event, admin, {
    action: auditAction,
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { code: existing.code, discountAmount: rental.discountAmount },
    next: { discountAmount: 0, totalAmount: rental.subtotal },
  })

  const { resyncHostedCommissionForRental } = await import('./commissioner.service')
  await resyncHostedCommissionForRental(admin, rental.uuid)
  return toPublicRental(row)
}

export async function applyOwnRentalVoucher(
  event: H3Event,
  client: Client,
  identifier: string,
  rawCode: string,
) {
  const rental = await getOwnRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return applyVoucherToRental(event, rental, identity, rawCode, 'rental.voucher.apply')
}

export async function removeOwnRentalVoucher(event: H3Event, client: Client, identifier: string) {
  const rental = await getOwnRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return removeVoucherFromRental(event, rental, identity, 'rental.voucher.remove')
}

export async function applyAdminRentalVoucher(
  event: H3Event,
  client: Client,
  identifier: string,
  rawCode: string,
) {
  const { getAdminRental } = await import('./admin-rental.service')
  const rental = await getAdminRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  await applyVoucherToRental(event, rental, identity, rawCode, 'rental.voucher.admin_apply')
  return getAdminRental(client, rental.uuid)
}

export async function removeAdminRentalVoucher(
  event: H3Event,
  client: Client,
  identifier: string,
) {
  const { getAdminRental } = await import('./admin-rental.service')
  const rental = await getAdminRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  await removeVoucherFromRental(event, rental, identity, 'rental.voucher.admin_remove')
  return getAdminRental(client, rental.uuid)
}

export async function applyCommissionerRentalVoucher(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
  rawCode: string,
) {
  const { assertOwnCommissionerRental, getOwnCommissionerRental } = await import('./commissioner.service')
  await assertOwnCommissionerRental(client, profileId, identifier)
  const { getAdminRental } = await import('./admin-rental.service')
  const rental = await getAdminRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  await applyVoucherToRental(event, rental, identity, rawCode, 'rental.voucher.commissioner_apply', profileId)
  return getOwnCommissionerRental(client, profileId, rental.uuid)
}

export async function removeCommissionerRentalVoucher(
  event: H3Event,
  client: Client,
  profileId: number,
  identifier: string,
) {
  const { assertOwnCommissionerRental, getOwnCommissionerRental } = await import('./commissioner.service')
  await assertOwnCommissionerRental(client, profileId, identifier)
  const { getAdminRental } = await import('./admin-rental.service')
  const rental = await getAdminRental(client, identifier)
  const identity = await findRentalIdentity(client, rental.uuid)
  if (!identity) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  await removeVoucherFromRental(event, rental, identity, 'rental.voucher.commissioner_remove')
  return getOwnCommissionerRental(client, profileId, rental.uuid)
}
