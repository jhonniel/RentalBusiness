import type { H3Event } from 'h3'
import { createClient, type JwtPayload } from '@supabase/supabase-js'
import { serverSupabaseUser } from '#supabase/server'
import type { PublicProfile } from '../../types/auth'
import { toPublicProfile } from '../../utils/auth'
import { findProfileAccess, findProfileByUserId, findProfileIdentity } from '../repositories/profile.repository'
import { avatarChoiceFromPath } from '../services/avatar.service'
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
  } as JwtPayload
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
  let row = null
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

  const profile = toPublicProfile(row, emailFromClaims(user), emailVerifiedFromClaims(user))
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
