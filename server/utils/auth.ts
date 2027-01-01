import type { H3Event } from 'h3'
import { createClient, type JwtPayload } from '@supabase/supabase-js'
import { serverSupabaseUser } from '#supabase/server'
import type { PublicProfile } from '../../types/auth'
import { namesFromUserMetadata, profileNamesWithSignInFallback, toPublicProfile } from '../../utils/auth'
import { fillEmptyProfileNames, findProfileAccess, findProfileByUserId, findProfileIdentity } from '../repositories/profile.repository'
import { avatarChoiceFromPath } from '../services/avatar.service'
import { accountEmail } from './account-email'
import { AppError, ERROR_CODES } from './errors'
import { getAuthenticatedSupabaseClient, getSupabaseAdminClient, isSupabaseConfigured } from './supabase'

function emailFromClaims(user: JwtPayload): string | null {
  return typeof user.email === 'string' ? user.email : null
}

function emailVerifiedFromClaims(user: JwtPayload): boolean {
  return user.email_verified === true || Reflect.get(user, 'email_confirmed') === true
}

async function userFromBearer(event: H3Event): Promise<JwtPayload | null> {
  const header = getHeader(event, 'authorization')
  if (!header || !header.toLowerCase().startsWith('bearer ')) {
    return null
  }

  const token = header.slice(7).trim()
  if (!token) {
    return null
  }

  const config = useRuntimeConfig()
  const url = String(config.public.supabaseUrl || '')
  const anonKey = String(config.public.supabaseAnonKey || '')
  if (!url || !anonKey) {
    return null
  }

  const client = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })
  const { data, error } = await client.auth.getUser(token)

  if (error || !data.user?.id) {
    return null
  }

  return {
    sub: data.user.id,
    email: data.user.email,
    email_verified: Boolean(data.user.email_confirmed_at),
    user_metadata: data.user.user_metadata ?? {},
  } as JwtPayload
}

function metadataFromClaims(user: JwtPayload): Record<string, unknown> {
  const metadata = Reflect.get(user, 'user_metadata')
  return metadata && typeof metadata === 'object' && !Array.isArray(metadata)
    ? metadata as Record<string, unknown>
    : {}
}

/** Email and Google profile names from the signed-in Auth user. */
export async function signInAccountDetails(user: JwtPayload) {
  let email = emailFromClaims(user)
  let metadata = metadataFromClaims(user)
  let emailVerified = emailVerifiedFromClaims(user)
  const names = namesFromUserMetadata(metadata)

  if (!email || !names.firstName || !names.lastName) {
    const { data } = await getSupabaseAdminClient().auth.admin.getUserById(user.sub)
    const authUser = data.user
    if (authUser) {
      email = email || authUser.email || null
      emailVerified = emailVerified || Boolean(authUser.email_confirmed_at)
      metadata = {
        ...metadata,
        ...(authUser.user_metadata ?? {}),
      }
    }
  }

  if (!email) {
    email = await accountEmail(user.sub)
  }

  return { email, emailVerified, metadata }
}

export function requireUser(event: H3Event): Promise<JwtPayload> {
  const context = event.context as { authUser?: Promise<JwtPayload> }
  if (!context.authUser) {
    context.authUser = resolveUser(event)
    context.authUser.catch(() => {
      context.authUser = undefined
    })
  }
  return context.authUser
}

async function resolveUser(event: H3Event): Promise<JwtPayload> {
  if (!isSupabaseConfigured()) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  try {
    const user = await serverSupabaseUser(event)
    if (user?.sub) {
      return user
    }
  }
  catch {
    // Cookie session is missing after client-side Google/email sign-in. Try the access token.
  }

  const fromBearer = await userFromBearer(event)
  if (fromBearer?.sub) {
    return fromBearer
  }

  throw new AppError('Please sign in to continue.', 401, ERROR_CODES.UNAUTHORIZED)
}

export function getCurrentProfile(event: H3Event): Promise<PublicProfile> {
  const context = event.context as { authProfile?: Promise<PublicProfile> }
  if (!context.authProfile) {
    context.authProfile = resolveCurrentProfile(event)
    context.authProfile.catch(() => {
      context.authProfile = undefined
    })
  }
  return context.authProfile
}

async function resolveCurrentProfile(event: H3Event): Promise<PublicProfile> {
  const user = await requireUser(event)
  const accessCheck = findProfileAccess(getSupabaseAdminClient(), user.sub)
  accessCheck.catch(() => undefined)
  const client = await getAuthenticatedSupabaseClient(event)
  let row
  try {
    row = await findProfileByUserId(client, user.sub)
  }
  catch {
    row = null
  }
  if (!row) {
    row = await findProfileByUserId(getSupabaseAdminClient(), user.sub)
  }

  if (!row) {
    throw new AppError('Your profile is not available yet.', 404, ERROR_CODES.NOT_FOUND)
  }

  const access = await accessCheck
  if (access.deleted) {
    throw new AppError('This account has been deleted. Contact the shop for help.', 403, ERROR_CODES.FORBIDDEN)
  }
  const context = event.context as { authProfileId?: number | null }
  context.authProfileId = access.id

  const signIn = await signInAccountDetails(user)
  const filled = profileNamesWithSignInFallback(
    { firstName: row.first_name, lastName: row.last_name },
    signIn.metadata,
  )
  if (filled.firstName !== (row.first_name || '').trim() || filled.lastName !== (row.last_name || '').trim()) {
    await fillEmptyProfileNames(getSupabaseAdminClient(), user.sub, {
      firstName: row.first_name?.trim() ? '' : filled.firstName,
      lastName: row.last_name?.trim() ? '' : filled.lastName,
    })
    row = {
      ...row,
      first_name: filled.firstName || row.first_name,
      last_name: filled.lastName || row.last_name,
    }
  }

  const profile = toPublicProfile(row, signIn.email, signIn.emailVerified)
  profile.avatarChoice = avatarChoiceFromPath(row.avatar_path)
  return profile
}

/** Internal profile id for the signed-in user, reused from the profile lookup on this request. */
export async function requireProfileId(event: H3Event): Promise<number> {
  await getCurrentProfile(event)
  const context = event.context as { authProfileId?: number | null }
  if (context.authProfileId) {
    return context.authProfileId
  }

  const user = await requireUser(event)
  const sessionClient = await getAuthenticatedSupabaseClient(event)
  const identity = await findProfileIdentity(sessionClient, user.sub).catch(() => null)
    ?? await findProfileIdentity(getSupabaseAdminClient(), user.sub)

  if (!identity) {
    throw new AppError('Your profile is not available yet.', 404, ERROR_CODES.NOT_FOUND)
  }

  context.authProfileId = identity.id
  return identity.id
}

export async function requireAdmin(event: H3Event): Promise<PublicProfile> {
  const profile = await getCurrentProfile(event)

  if (profile.role !== 'admin') {
    throw new AppError('You do not have access to this resource.', 403, ERROR_CODES.FORBIDDEN)
  }

  return profile
}

export async function requireCommissioner(event: H3Event): Promise<PublicProfile> {
  const profile = await getCurrentProfile(event)

  if (profile.role !== 'commissioner') {
    throw new AppError('You do not have access to this resource.', 403, ERROR_CODES.FORBIDDEN)
  }

  return profile
}
