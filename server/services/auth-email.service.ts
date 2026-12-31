import type { RegisterAccountInput } from '../../utils/auth-validation'
import { authCallbackOtpType, buildAuthConfirmUrl, queryRedirectPath } from '../../utils/auth'
import { EMAIL_TEMPLATES } from '../../utils/email'
import { passwordResetEmail, signupConfirmationEmail } from '../../utils/email-templates'
import { CURRENT_PRIVACY_POLICY_VERSION } from '../../utils/privacy-policy'
import { isSmtpConfigured, resolveSmtpConfigFromRuntime } from '../../utils/smtp'
import { CURRENT_TERMS_VERSION } from '../../utils/terms'
import { getSupabaseAdminClient } from '../utils/supabase'
import { AppError, ERROR_CODES } from '../utils/errors'
import { logger } from '../utils/logger'
import { sendTemplatedEmail } from './email.service'

function siteUrl() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function confirmPageUrl(next?: string) {
  const safeNext = queryRedirectPath(next)
  return safeNext
    ? `${siteUrl()}/confirm?next=${encodeURIComponent(safeNext)}`
    : `${siteUrl()}/confirm`
}

function assertSmtpReady() {
  const smtp = resolveSmtpConfigFromRuntime(useRuntimeConfig())

  if (!isSmtpConfigured(smtp)) {
    throw new AppError(
      'Email sending is not configured yet. Add Resend or Gmail SMTP settings to continue.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }
}

function isExistingAccountError(message: string) {
  const normalized = message.toLowerCase()
  return normalized.includes('already registered')
    || normalized.includes('already been registered')
    || normalized.includes('already exists')
    || normalized.includes('already in use')
}

function authAdminError(error: { message?: string } | null) {
  const message = error?.message || 'We could not complete that request. Please try again.'

  if (isExistingAccountError(message)) {
    return new AppError('An account with this email already exists.', 409, ERROR_CODES.CONFLICT)
  }

  if (message.toLowerCase().includes('database error')) {
    return new AppError(
      'We could not create that account. Try again in a moment, or use a different email.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }

  return new AppError(message, 400, ERROR_CODES.VALIDATION_ERROR)
}

function confirmationToken(data: { properties?: { hashed_token?: string, verification_type?: string } | null } | null) {
  const tokenHash = data?.properties?.hashed_token
  if (!tokenHash) {
    return null
  }

  return {
    tokenHash,
    type: data?.properties?.verification_type || 'signup',
  }
}

async function sendSignupConfirmation(input: {
  email: string
  firstName: string
  tokenHash: string
  type: string
  next?: string
}) {
  const mail = signupConfirmationEmail({
    firstName: input.firstName,
    confirmUrl: buildAuthConfirmUrl(
      siteUrl(),
      input.tokenHash,
      authCallbackOtpType(input.type),
      queryRedirectPath(input.next),
    ),
  })

  return sendTemplatedEmail(getSupabaseAdminClient(), {
    to: input.email,
    template: EMAIL_TEMPLATES.AUTH_SIGNUP_CONFIRM,
    entityKey: `${input.email}:${input.tokenHash}`,
    subject: mail.subject,
    html: mail.html,
  })
}

async function createSignupLink(input: RegisterAccountInput) {
  const admin = getSupabaseAdminClient()
  const created = await admin.auth.admin.generateLink({
    type: 'signup',
    email: input.email,
    password: input.password,
    options: {
      data: {
        first_name: input.firstName,
        last_name: input.lastName,
        privacy_policy_version: CURRENT_PRIVACY_POLICY_VERSION,
        terms_version: CURRENT_TERMS_VERSION,
        marketing_opt_in: input.marketingOptIn ? 'true' : 'false',
      },
      redirectTo: confirmPageUrl(input.next),
    },
  })

  const createdToken = confirmationToken(created.data)
  if (createdToken) {
    return {
      ...createdToken,
      firstName: input.firstName,
    }
  }

  if (created.error && isExistingAccountError(created.error.message)) {
    const resent = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email: input.email,
      options: {
        redirectTo: confirmPageUrl(input.next),
      },
    })
    const resentToken = confirmationToken(resent.data)
    if (resentToken) {
      const metadata = resent.data.user?.user_metadata as Record<string, unknown> | undefined
      const firstName = typeof metadata?.first_name === 'string' && metadata.first_name.trim()
        ? metadata.first_name.trim()
        : input.firstName
      return {
        ...resentToken,
        firstName,
      }
    }
  }

  logger.warn('Signup confirmation link was not created', {
    errorName: created.error?.name || 'UnknownError',
    errorMessage: created.error?.message || 'missing-token',
  })
  throw authAdminError(created.error)
}

export async function registerWithConfirmationEmail(input: RegisterAccountInput) {
  assertSmtpReady()

  const link = await createSignupLink(input)
  const sent = await sendSignupConfirmation({
    email: input.email,
    firstName: link.firstName,
    tokenHash: link.tokenHash,
    type: link.type,
    next: queryRedirectPath(input.next),
  })

  if (sent?.status === 'failed') {
    logger.warn('Signup confirmation email failed after the account was created')
  }

  return {
    email: input.email,
    requiresConfirmation: true,
  }
}

export async function sendPasswordResetEmail(email: string) {
  assertSmtpReady()

  const admin = getSupabaseAdminClient()
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: {
      redirectTo: `${siteUrl()}/confirm?next=/reset-password`,
    },
  })

  const token = confirmationToken(data)
  if (error || !token) {
    logger.warn('Password reset email was skipped', {
      errorName: error?.name || 'UnknownError',
      errorMessage: error?.message || 'missing-token',
    })
    return { sent: true }
  }

  const metadata = data.user?.user_metadata as Record<string, unknown> | undefined
  const firstName = typeof metadata?.first_name === 'string' && metadata.first_name.trim()
    ? metadata.first_name.trim()
    : 'there'
  const mail = passwordResetEmail({
    firstName,
    resetUrl: buildAuthConfirmUrl(siteUrl(), token.tokenHash, 'recovery', '/reset-password'),
  })

  const sent = await sendTemplatedEmail(admin, {
    to: email,
    template: EMAIL_TEMPLATES.AUTH_PASSWORD_RESET,
    entityKey: `${email}:${token.tokenHash}`,
    subject: mail.subject,
    html: mail.html,
  })

  if (sent?.status === 'failed') {
    throw new AppError(
      'We could not send the reset email. Please try again in a moment.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  return { sent: true }
}

export async function resendSignupConfirmationEmail(email: string, next?: string) {
  assertSmtpReady()

  const admin = getSupabaseAdminClient()
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: {
      redirectTo: confirmPageUrl(next),
    },
  })

  const token = confirmationToken(data)
  if (error || !token) {
    logger.warn('Signup confirmation resend was skipped', {
      errorName: error?.name || 'UnknownError',
      errorMessage: error?.message || 'missing-token',
    })
    return { sent: true }
  }

  const metadata = data.user?.user_metadata as Record<string, unknown> | undefined
  const firstName = typeof metadata?.first_name === 'string' && metadata.first_name.trim()
    ? metadata.first_name.trim()
    : 'there'

  await sendSignupConfirmation({
    email,
    firstName,
    tokenHash: token.tokenHash,
    type: token.type || 'magiclink',
    next: queryRedirectPath(next),
  })

  return { sent: true }
}
