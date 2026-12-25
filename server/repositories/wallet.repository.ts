import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { WALLET_SETUP_MESSAGE, type ReferralWalletEntryKind } from '../../utils/wallet'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export function isMissingWalletSchema(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /referral_wallets|referral_wallet_entries|wallet_amount|referrer_amount|referee_amount|credit_referral_wallet|debit_referral_wallet/i.test(text)
    && (error.code === '42P01' || error.code === '42703' || error.code === '42883' || error.code === 'PGRST202' || error.code === 'PGRST204' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

function wallets(client: Client) {
  return (client as unknown as SupabaseClient).from('referral_wallets')
}

function entries(client: Client) {
  return (client as unknown as SupabaseClient).from('referral_wallet_entries')
}

function missingOrThrow(error: { code?: string, message?: string } | null, message: string) {
  if (isMissingWalletSchema(error)) {
    return 'missing' as const
  }
  throw new AppError(message, 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function walletSchemaReady(client: Client) {
  const { error } = await wallets(client).select('uuid').limit(1)
  if (!error) {
    return true
  }
  if (isMissingWalletSchema(error)) {
    return false
  }
  throw new AppError('We could not load the referral wallet.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function findWalletByProfileId(client: Client, profileId: number) {
  const { data, error } = await wallets(client)
    .select('uuid, balance')
    .eq('profile_id', profileId)
    .maybeSingle()

  if (error) {
    return missingOrThrow(error, 'We could not load the referral wallet.')
  }

  return data as { uuid: string, balance: number } | null
}

export async function listWalletEntries(client: Client, profileId: number, limit = 12) {
  const { data, error } = await entries(client)
    .select('uuid, amount, kind, created_at')
    .eq('profile_id', profileId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (error) {
    return missingOrThrow(error, 'We could not load the wallet history.')
  }

  return (data ?? []) as Array<{
    uuid: string
    amount: number
    kind: ReferralWalletEntryKind
    created_at: string
  }>
}

export async function creditReferralWallet(client: Client, input: {
  profileId: number
  amount: number
  kind: Exclude<ReferralWalletEntryKind, 'spend'>
  referralId?: number | null
  rentalId?: number | null
  voucherId?: number | null
}) {
  const { data, error } = await (client as unknown as SupabaseClient).rpc('credit_referral_wallet', {
    p_profile_id: input.profileId,
    p_amount: input.amount,
    p_kind: input.kind,
    p_referral_id: input.referralId ?? null,
    p_rental_id: input.rentalId ?? null,
    p_voucher_id: input.voucherId ?? null,
  })

  if (error) {
    if (isMissingWalletSchema(error)) {
      throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not add that wallet credit.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return Number(data ?? 0)
}

export async function debitReferralWallet(client: Client, input: {
  profileId: number
  amount: number
  rentalId?: number | null
}) {
  const { data, error } = await (client as unknown as SupabaseClient).rpc('debit_referral_wallet', {
    p_profile_id: input.profileId,
    p_amount: input.amount,
    p_rental_id: input.rentalId ?? null,
  })

  if (error) {
    if (isMissingWalletSchema(error)) {
      throw new AppError(WALLET_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    if (/not enough/i.test(error.message || '')) {
      throw new AppError('Your wallet balance is not enough.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not use that wallet balance.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return Number(data ?? 0)
}

export async function findCustomerReferralIdByUuid(client: Client, uuid: string) {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('customer_referrals')
    .select('id')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    return missingOrThrow(error, 'We could not load that referral.')
  }

  return data ? (data as { id: number }).id : null
}
