import { randomBytes } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { findProfileByUserId, findProfileIdentity, findProfileIdentityByUuid, updateOwnProfile } from '../repositories/profile.repository'
import { isExistingAuthEmailError } from '../utils/auth-email-error'
import { createPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { AppError, ERROR_CODES } from '../utils/errors'
import { getSupabaseAdminClient } from '../utils/supabase'

type Client = SupabaseClient<Database>

export type ChatBookingAccess
  = | { kind: 'temp_password', tempPassword: string }
    | { kind: 'magic_link', magicLinkUrl: string }
    | { kind: 'none' }

function siteUrl() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

/** Readable one-time password for chat guest accounts (never returned to the browser chat UI). */
export function createChatGuestTempPassword() {
  const raw = randomBytes(9).toString('base64url').replace(/[^a-zA-Z0-9]/g, 'x')
  return `${raw.slice(0, 8)}Aa1!`
}

async function findOrCreateCustomerUser(email: string, firstName: string, lastName: string) {
  const admin = getSupabaseAdminClient()
  const created = await admin.auth.admin.createUser({
    email,
    password: `${randomBytes(24).toString('base64url')}Aa1!`,
    email_confirm: true,
    user_metadata: {
      first_name: firstName,
      last_name: lastName,
      full_name: `${firstName} ${lastName}`.trim(),
    },
  })

  if (!created.error && created.data.user) {
    return created.data.user.id
  }

  if (!isExistingAuthEmailError(created.error)) {
    throw new AppError(
      'We could not open an account for that client.',
      422,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: created.error ?? undefined },
    )
  }

  const linked = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
  })
  if (linked.error || !linked.data.user) {
    throw new AppError(
      'An account with this email already exists, and we could not attach the booking.',
      409,
      ERROR_CODES.CONFLICT,
      { cause: linked.error ?? undefined },
    )
  }

  return linked.data.user.id
}

/**
 * Chat guest path: new emails get a known one-time password; existing emails get a magic link
 * (password is never overwritten).
 */
export async function ensureChatBookingCustomer(client: Client, input: {
  email: string
  firstName?: string
  lastName?: string
  phone?: string
}): Promise<{ profileId: number, access: ChatBookingAccess }> {
  const admin = getSupabaseAdminClient()
  const email = input.email.trim().toLowerCase()
  const firstName = input.firstName?.trim() || ''
  const lastName = input.lastName?.trim() || ''
  const tempPassword = createChatGuestTempPassword()

  const created = await admin.auth.admin.createUser({
    email,
    password: tempPassword,
    email_confirm: true,
    user_metadata: {
      first_name: firstName,
      last_name: lastName,
      full_name: `${firstName} ${lastName}`.trim(),
      source: 'chat_guest',
    },
  })

  let userId: string
  let access: ChatBookingAccess = { kind: 'none' }

  if (!created.error && created.data.user) {
    userId = created.data.user.id
    access = { kind: 'temp_password', tempPassword }
  }
  else if (created.error && isExistingAuthEmailError(created.error)) {
    const linked = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: {
        redirectTo: `${siteUrl()}/confirm`,
      },
    })
    if (linked.error || !linked.data.user) {
      throw new AppError(
        'An account with this email already exists, and we could not attach the booking.',
        409,
        ERROR_CODES.CONFLICT,
        { cause: linked.error ?? undefined },
      )
    }
    userId = linked.data.user.id
    const magicLinkUrl = linked.data.properties?.action_link || null
    access = magicLinkUrl
      ? { kind: 'magic_link', magicLinkUrl }
      : { kind: 'none' }
  }
  else {
    throw new AppError(
      'We could not open an account for that email.',
      422,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: created.error ?? undefined },
    )
  }

  const current = await findProfileByUserId(client, userId)
  await updateOwnProfile(client, userId, {
    firstName: firstName || current?.first_name || '',
    lastName: lastName || current?.last_name || '',
    phone: input.phone?.trim() || current?.phone || null,
  })

  const identity = await findProfileIdentity(client, userId)
  const profile = await findProfileByUserId(client, userId)
  if (!identity || !profile) {
    throw new AppError('We could not open that customer profile.', 500, ERROR_CODES.INTERNAL_ERROR)
  }
  if (profile.role !== 'customer') {
    throw new AppError('Choose a customer account for this booking.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  return { profileId: identity.id, access }
}

export async function ensureBookingCustomer(client: Client, input: {
  customerUuid?: string
  firstName?: string
  lastName?: string
  phone?: string
  email?: string
}) {
  let userId: string

  if (input.customerUuid) {
    const existing = await findProfileIdentityByUuid(client, input.customerUuid)
    if (!existing) {
      throw new AppError('Customer not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    if (existing.role !== 'customer') {
      throw new AppError('Choose a customer account for this booking.', 422, ERROR_CODES.VALIDATION_ERROR)
    }
    userId = existing.user_id
  }
  else {
    const email = input.email?.trim().toLowerCase() || createPlaceholderBookingEmail()
    userId = await findOrCreateCustomerUser(email, input.firstName?.trim() || '', input.lastName?.trim() || '')
  }

  const current = await findProfileByUserId(client, userId)
  await updateOwnProfile(client, userId, {
    firstName: input.firstName?.trim() || current?.first_name || '',
    lastName: input.lastName?.trim() || current?.last_name || '',
    phone: input.phone?.trim() || current?.phone || null,
  })

  const identity = await findProfileIdentity(client, userId)
  const profile = await findProfileByUserId(client, userId)
  if (!identity || !profile) {
    throw new AppError('We could not open that customer profile.', 500, ERROR_CODES.INTERNAL_ERROR)
  }
  if (profile.role !== 'customer') {
    throw new AppError('Choose a customer account for this booking.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  return identity.id
}
