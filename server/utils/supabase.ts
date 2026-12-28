import type { H3Event } from 'h3'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { serverSupabaseClient } from '#supabase/server'
import type { Database } from '../../types/database.types'
import { isUsableSecret } from '../../utils/env'
import { hasUsableSupabaseConfig } from '../../utils/supabase-config'
import { AppError, ERROR_CODES } from './errors'
import { markSessionClient } from './session-client'

let adminClient: SupabaseClient<Database> | null = null

export function isSupabaseConfigured(): boolean {
  const config = useRuntimeConfig()
  const url = config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || ''
  const anonKey = config.public.supabaseAnonKey
    || process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.NUXT_PUBLIC_SUPABASE_KEY
    || ''

  return hasUsableSupabaseConfig(url, anonKey)
}

export function getSupabaseAdminClient(): SupabaseClient<Database> {
  if (adminClient) {
    return adminClient
  }

  const config = useRuntimeConfig()
  const url = config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = config.supabaseServiceRoleKey
    || process.env.SUPABASE_SERVICE_ROLE_KEY
    || process.env.NUXT_SUPABASE_SERVICE_ROLE_KEY

  if (!isUsableSecret(url) || !isUsableSecret(serviceRoleKey)) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  adminClient = createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  })

  return adminClient
}

export async function getPublicSupabaseClient(event: H3Event) {
  if (!isSupabaseConfigured()) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  return markSessionClient(await serverSupabaseClient<Database>(event))
}

let anonymousClient: SupabaseClient<Database> | null = null

/** Visitor-only client for responses shared between visitors, so a signed-in session never shapes cached data. */
export function getAnonymousSupabaseClient(): SupabaseClient<Database> {
  if (anonymousClient) {
    return anonymousClient
  }
  if (!isSupabaseConfigured()) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  const config = useRuntimeConfig()
  const url = String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '')
  const anonKey = String(
    config.public.supabaseAnonKey
    || process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.NUXT_PUBLIC_SUPABASE_KEY
    || '',
  )
  anonymousClient = markSessionClient(createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  }))
  return anonymousClient
}

export function getAuthenticatedSupabaseClient(event: H3Event): Promise<SupabaseClient<Database>> {
  const context = event.context as { authenticatedClient?: Promise<SupabaseClient<Database>> }
  if (!context.authenticatedClient) {
    context.authenticatedClient = resolveAuthenticatedSupabaseClient(event).then(markSessionClient)
    context.authenticatedClient.catch(() => {
      context.authenticatedClient = undefined
    })
  }
  return context.authenticatedClient
}

async function resolveAuthenticatedSupabaseClient(event: H3Event): Promise<SupabaseClient<Database>> {
  if (!isSupabaseConfigured()) {
    throw new AppError(
      'The application is not ready to process this request.',
      503,
      ERROR_CODES.INTERNAL_ERROR,
    )
  }

  const cookieClient = await serverSupabaseClient<Database>(event)

  try {
    const { data } = await cookieClient.auth.getUser()
    if (data.user?.id) {
      return cookieClient
    }
  }
  catch {
    // Cookie session is missing after client-side sign-in. Use the access token.
  }

  const header = getHeader(event, 'authorization')
  const token = header?.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : ''
  if (!token) {
    return cookieClient
  }

  const config = useRuntimeConfig()
  const url = String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '')
  const anonKey = String(
    config.public.supabaseAnonKey
    || process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY
    || process.env.NUXT_PUBLIC_SUPABASE_KEY
    || '',
  )

  return createClient<Database>(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  })
}
