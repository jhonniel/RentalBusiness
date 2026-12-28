import type { PublicProfile } from '~/types/auth'
import { accountHomePath } from '~/utils/auth'

export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSupabaseSession()

  if (!session.value) {
    return navigateTo({
      path: '/login',
      query: { redirect: to.fullPath },
    })
  }

  const { loadedProfile, rememberProfile, authHeaders } = useAuth()

  let profile = loadedProfile()
  if (!profile) {
    try {
      profile = await $fetch<PublicProfile>('/api/auth/me', { headers: authHeaders() })
      rememberProfile(profile)
    }
    catch (error) {
      const statusCode = typeof error === 'object'
        && error
        && 'statusCode' in error
        && typeof error.statusCode === 'number'
        ? error.statusCode
        : 401

      if (statusCode === 403) {
        return navigateTo('/', { replace: true })
      }

      return navigateTo({
        path: '/login',
        query: { redirect: to.fullPath },
      })
    }
  }

  if (profile.role !== 'admin') {
    return navigateTo(accountHomePath(profile.role), { replace: true })
  }
})
