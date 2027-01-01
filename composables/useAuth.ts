import type { PublicProfile } from '~/types/auth'
import { AUTH_NEXT_STORAGE_KEY, accountHomePath, extractAuthErrorMessage, isSafeRedirectPath, mapAuthError, oauthConfirmUrl, queryRedirectPath, rememberPendingPolicies, resolvePostLoginPath } from '~/utils/auth'
import { readRememberedCommissionerReferral } from '~/utils/commissioner-referral'
import { hasUsableSupabaseConfig } from '~/utils/supabase-config'

export function useAuth() {
  const user = useSupabaseUser()
  const session = useSupabaseSession()
  const supabase = useSupabaseClient()
  const config = useRuntimeConfig()
  const toast = useToast()
  const profile = useState<PublicProfile | null>('auth-profile', () => null)
  const profileUserId = useState<string | null>('auth-profile-user', () => null)
  const profileError = useState<string | null>('auth-profile-error', () => null)

  const isAuthenticated = computed(() => Boolean(session.value))
  const isAdmin = computed(() => profile.value?.role === 'admin')
  const isConfigured = computed(() => hasUsableSupabaseConfig(
    config.public.supabaseUrl,
    config.public.supabaseAnonKey,
  ))

  function authHeaders() {
    const token = session.value?.access_token
    return token ? { Authorization: `Bearer ${token}` } : undefined
  }

  function rememberProfile(next: PublicProfile | null) {
    profile.value = next
    profileUserId.value = next ? user.value?.sub ?? null : null
    if (next) {
      profileError.value = null
    }
  }

  function profileLoadMessage(error: unknown) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    return payload?.message || 'We could not load your profile.'
  }

  /** The profile already loaded for the signed-in user, if any. */
  function loadedProfile() {
    const userId = user.value?.sub
    if (!session.value || !userId || profileUserId.value !== userId) {
      return null
    }
    return profile.value
  }

  async function refreshProfile() {
    if (!session.value) {
      rememberProfile(null)
      profileError.value = null
      return null
    }

    try {
      rememberProfile(await $fetch('/api/auth/me', {
        headers: authHeaders(),
      }))
      return profile.value
    }
    catch (error) {
      rememberProfile(null)
      profileError.value = profileLoadMessage(error)
      return null
    }
  }

  async function logout(options: {
    redirectTo?: string | { path: string, query?: Record<string, string> }
    silent?: boolean
  } = {}) {
    await supabase.auth.signOut()
    useState<string | null>('referral-prompt-checked', () => null).value = null
    rememberProfile(null)
    if (!options.silent) {
      toast.add({
        title: 'Signed out',
        color: 'success',
      })
    }
    await navigateTo(options.redirectTo ?? '/')
  }

  function authErrorMessage(error: unknown) {
    return mapAuthError(extractAuthErrorMessage(error))
  }

  function redirectAfterLogin(requested?: unknown, role = profile.value?.role) {
    const path = resolvePostLoginPath(queryRedirectPath(requested), role)
    if (queryRedirectPath(requested)) {
      return path
    }

    if (!role || role === 'customer') {
      const commissionerUuid = readRememberedCommissionerReferral()
      if (commissionerUuid) {
        return `/c/${commissionerUuid}`
      }
    }

    return path
  }

  async function signInWithGoogle(options: {
    redirect?: unknown
    policies?: {
      termsAccepted: boolean
      privacyAcknowledged: boolean
      marketingOptIn?: boolean
    }
  } = {}) {
    if (!isConfigured.value) {
      throw new Error('Authentication is not configured yet. Add your Supabase keys to continue.')
    }

    if (import.meta.client) {
      if (isSafeCustomRedirect(options.redirect)) {
        sessionStorage.setItem(AUTH_NEXT_STORAGE_KEY, options.redirect)
      }
      else {
        sessionStorage.removeItem(AUTH_NEXT_STORAGE_KEY)
      }

      if (options.policies) {
        rememberPendingPolicies(options.policies)
      }
    }

    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: oauthConfirmUrl(String(config.public.siteUrl || '')),
        skipBrowserRedirect: false,
        queryParams: {
          prompt: 'select_account',
        },
      },
    })

    if (error) {
      throw error
    }

    if (import.meta.client && data.url) {
      window.location.assign(data.url)
    }
  }

  return {
    user,
    session,
    profile,
    profileError,
    isAuthenticated,
    isAdmin,
    homePath: computed(() => accountHomePath(profile.value?.role)),
    isConfigured,
    refreshProfile,
    rememberProfile,
    loadedProfile,
    logout,
    authErrorMessage,
    redirectAfterLogin,
    signInWithGoogle,
    authHeaders,
  }
}

function isSafeCustomRedirect(path: unknown): path is string {
  return isSafeRedirectPath(path)
}
