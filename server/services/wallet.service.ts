import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { OwnWalletResponse } from '../../types/wallet'
import { amountDue, toPublicRental } from '../../utils/rental'
import {
  WALLET_SETUP_MESSAGE,
  moneyAmount,
  quoteWalletApply,
  rentalHasVoucherCredit,
  rentalTotalAfterCredits,
  rentalWalletCap,
  WALLET_BLOCKED_BY_VOUCHER,
  walletEntryLabel,
} from '../../utils/wallet'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { getSupabaseAdminClient } from '../utils/supabase'
import { findOpenPaymentByRentalId, findPaidPaymentByRentalId, updatePaymentByUuid } from '../repositories/payment.repository'
import {
  findRentalByUuid,
  findRentalIdentity,
  updateRentalDiscount,
} from '../repositories/rental.repository'
import {
  creditReferralWallet,
  debitReferralWallet,
  findWalletByProfileId,
  listWalletEntries,
  walletSchemaReady,
} from '../repositories/wallet.repository'
import { getOwnRental } from './rental.service'

type Client = SupabaseClient<Database>

const WALLET_EDITABLE_STATUSES = ['draft', 'pending', 'awaiting_payment'] as const

function walletAmountOf(rental: { walletAmount?: number | null }) {
  return moneyAmount(rental.walletAmount ?? 0)
}

export async function getOwnWallet(profileId: number): Promise<OwnWalletResponse> {
  const admin = getSupabaseAdminClient()
  if (!await walletSchemaReady(admin)) {
    return { setupReady: false, balance: 0, entries: [] }
  }

  const [wallet, rows] = await Promise.all([
    findWalletByProfileId(admin, profileId),
    listWalletEntries(admin, profileId),
  ])
  if (wallet === 'missing' || rows === 'missing') {
    return { setupReady: false, balance: 0, entries: [] }
  }

  return {
    setupReady: true,
    balance: moneyAmount(wallet?.balance ?? 0),
    entries: rows.map(row => ({
      uuid: row.uuid,
      amount: Number(row.amount),
      kind: row.kind,
      label: walletEntryLabel(row.kind),
      createdAt: row.created_at,
    })),
  }
}

export async function creditWalletForReferral(admin: Client, input: {
  profileId: number
  amount: number
  kind: 'invite' | 'join'
  referralId: number | null
}) {
  if (input.amount <= 0) {
    return
  }
  await creditReferralWallet(admin, {
    profileId: input.profileId,
    amount: input.amount,
    kind: input.kind,
    referralId: input.referralId,
  })
}

async function syncOpenPaymentAmount(admin: Client, rentalId: number, amount: number) {
  const open = await findOpenPaymentByRentalId(admin, rentalId)
  if (!open || ['paid', 'refunded'].includes(open.status)) {
    return
  }
  await updatePaymentByUuid(admin, open.uuid, { amount })
}

export async function recastRentalWallet(admin: Client, rentalUuid: string) {
  if (!await walletSchemaReady(admin)) {
    return null
  }

  const row = await findRentalByUuid(admin, rentalUuid)
  if (!row) {
    return null
  }

  const rental = toPublicRental(row)
  const identity = await findRentalIdentity(admin, rental.uuid)
  if (!identity) {
    return rental
  }

  const applied = walletAmountOf(rental)
  const cap = rentalWalletCap(rental.subtotal, rental.discountAmount)
  const nextWallet = Math.min(applied, cap)
  const refund = moneyAmount(applied - nextWallet)
  if (refund > 0) {
    await creditReferralWallet(admin, {
      profileId: identity.customer_id,
      amount: refund,
      kind: 'refund',
      rentalId: identity.id,
    })
  }

  const totalAmount = rentalTotalAfterCredits(rental.subtotal, rental.discountAmount, nextWallet)
  if (nextWallet === applied && moneyAmount(rental.totalAmount) === totalAmount) {
    return rental
  }

  const updated = await updateRentalDiscount(admin, rental.uuid, {
    discountAmount: rental.discountAmount,
    walletAmount: nextWallet,
    totalAmount,
  })
  await syncOpenPaymentAmount(admin, identity.id, amountDue({
    totalAmount,
    depositAmount: rental.depositAmount,
  }))
  const { resyncHostedCommissionForRental } = await import('./commissioner.service')
  await resyncHostedCommissionForRental(admin, rental.uuid)
  return toPublicRental(updated)
}

export async function restoreRentalWallet(admin: Client, rentalId: number, customerId: number, rentalUuid: string) {
  if (!await walletSchemaReady(admin)) {
    return
  }

  const row = await findRentalByUuid(admin, rentalUuid)
  if (!row) {
    return
  }
  const applied = walletAmountOf(toPublicRental(row))
  if (applied <= 0) {
    return
  }
  if (await findPaidPaymentByRentalId(admin, rentalId)) {
    return
  }

  await creditReferralWallet(admin, {
    profileId: customerId,
    amount: applied,
    kind: 'refund',
    rentalId,
  })
  await updateRentalDiscount(admin, rentalUuid, {
    discountAmount: Number(row.discount_amount ?? 0),
    walletAmount: 0,
    totalAmount: rentalTotalAfterCredits(Number(row.subtotal ?? 0), Number(row.discount_amount ?? 0), 0),
  })
}

async function applyWalletToRental(
  event: H3Event,
  rentalUuid: string,
  customerId: number,
) {
  const admin = getSupabaseAdminClient()
  if (!await walletSchemaReady(admin)) {
    throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const rental = await getOwnRental(admin, rentalUuid)
  if (!WALLET_EDITABLE_STATUSES.includes(rental.status as typeof WALLET_EDITABLE_STATUSES[number])) {
    throw new AppError('The wallet can no longer be changed on that booking.', 409, ERROR_CODES.CONFLICT)
  }

  const identity = await findRentalIdentity(admin, rental.uuid)
  if (!identity || identity.customer_id !== customerId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (rentalHasVoucherCredit(rental.discountAmount) || rental.voucher) {
    throw new AppError(WALLET_BLOCKED_BY_VOUCHER, 409, ERROR_CODES.CONFLICT)
  }

  const alreadyApplied = walletAmountOf(rental)
  const wallet = await findWalletByProfileId(admin, customerId)
  if (wallet === 'missing') {
    throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const nextAmount = quoteWalletApply({
    balance: moneyAmount(wallet?.balance ?? 0),
    alreadyApplied,
    subtotal: rental.subtotal,
    discountAmount: rental.discountAmount,
  })
  if (nextAmount <= 0) {
    throw new AppError('There is no wallet balance to use on this booking.', 409, ERROR_CODES.CONFLICT)
  }

  const delta = moneyAmount(nextAmount - alreadyApplied)
  if (delta > 0) {
    await debitReferralWallet(admin, {
      profileId: customerId,
      amount: delta,
      rentalId: identity.id,
    })
  }
  else if (alreadyApplied > nextAmount) {
    await creditReferralWallet(admin, {
      profileId: customerId,
      amount: moneyAmount(alreadyApplied - nextAmount),
      kind: 'refund',
      rentalId: identity.id,
    })
  }

  const totalAmount = rentalTotalAfterCredits(rental.subtotal, rental.discountAmount, nextAmount)
  const row = await updateRentalDiscount(admin, rental.uuid, {
    discountAmount: rental.discountAmount,
    walletAmount: nextAmount,
    totalAmount,
  })
  await syncOpenPaymentAmount(admin, identity.id, amountDue({
    totalAmount,
    depositAmount: rental.depositAmount,
  }))

  await recordAudit(event, admin, {
    action: 'rental.wallet.apply',
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { walletAmount: alreadyApplied, totalAmount: rental.totalAmount },
    next: { walletAmount: nextAmount, totalAmount } as unknown as Json,
  })

  const { resyncHostedCommissionForRental } = await import('./commissioner.service')
  await resyncHostedCommissionForRental(admin, rental.uuid)
  const credited = await findRentalByUuid(admin, rental.uuid)
  return toPublicRental(credited ?? row)
}

async function removeWalletFromRental(event: H3Event, rentalUuid: string, customerId: number) {
  const admin = getSupabaseAdminClient()
  if (!await walletSchemaReady(admin)) {
    throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const rental = await getOwnRental(admin, rentalUuid)
  if (!WALLET_EDITABLE_STATUSES.includes(rental.status as typeof WALLET_EDITABLE_STATUSES[number])) {
    throw new AppError('The wallet can no longer be changed on that booking.', 409, ERROR_CODES.CONFLICT)
  }

  const identity = await findRentalIdentity(admin, rental.uuid)
  if (!identity || identity.customer_id !== customerId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const alreadyApplied = walletAmountOf(rental)
  if (alreadyApplied <= 0) {
    return rental
  }

  await creditReferralWallet(admin, {
    profileId: customerId,
    amount: alreadyApplied,
    kind: 'refund',
    rentalId: identity.id,
  })

  const totalAmount = rentalTotalAfterCredits(rental.subtotal, rental.discountAmount, 0)
  const row = await updateRentalDiscount(admin, rental.uuid, {
    discountAmount: rental.discountAmount,
    walletAmount: 0,
    totalAmount,
  })
  await syncOpenPaymentAmount(admin, identity.id, amountDue({
    totalAmount,
    depositAmount: rental.depositAmount,
  }))

  await recordAudit(event, admin, {
    action: 'rental.wallet.remove',
    entity: 'rental_requests',
    entityId: rental.uuid,
    previous: { walletAmount: alreadyApplied, totalAmount: rental.totalAmount },
    next: { walletAmount: 0, totalAmount } as unknown as Json,
  })

  const { resyncHostedCommissionForRental } = await import('./commissioner.service')
  await resyncHostedCommissionForRental(admin, rental.uuid)
  return toPublicRental(row)
}

export async function applyOwnRentalWallet(event: H3Event, client: Client, profileId: number, identifier: string) {
  const rental = await getOwnRental(client, identifier)
  return applyWalletToRental(event, rental.uuid, profileId)
}

export async function removeOwnRentalWallet(event: H3Event, client: Client, profileId: number, identifier: string) {
  const rental = await getOwnRental(client, identifier)
  return removeWalletFromRental(event, rental.uuid, profileId)
}
