import { needsPolicyAcceptance } from '~/utils/auth'
import { enforceReferralPrompt } from '~/composables/useReferralPrompt'

export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSupabaseSession()

  if (!session.value) {
    return navigateTo({
      path: '/login',
      query: { redirect: to.fullPath },
    })
  }

  if (to.path === '/accept-policies') {
    return
  }

  const { profile, profileError, refreshProfile, logout } = useAuth()
  if (!profile.value) {
    await refreshProfile()
  }

  if (!profile.value && profileError.value?.includes('deleted')) {
    await logout({
      silent: true,
      redirectTo: {
        path: '/login',
        query: { redirect: to.fullPath, error: profileError.value },
      },
    })
    return
  }

  if (needsPolicyAcceptance(profile.value)) {
    return navigateTo({
      path: '/accept-policies',
      query: { redirect: to.fullPath },
    })
  }

  if (to.path === '/join-referral' || profile.value?.role === 'admin') {
    return
  }

  return enforceReferralPrompt(to)
})
