import { needsPolicyAcceptance, queryRedirectPath } from '~/utils/auth'

export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSupabaseSession()

  if (!session.value) {
    return
  }

  const { profile, profileError, refreshProfile, redirectAfterLogin, logout } = useAuth()
  if (!profile.value) {
    await refreshProfile()
  }

  const requested = queryRedirectPath(to.query.redirect)

  if (!profile.value && profileError.value?.includes('deleted')) {
    await logout({
      silent: true,
      redirectTo: {
        path: '/login',
        query: {
          ...(requested ? { redirect: requested } : {}),
          error: profileError.value,
        },
      },
    })
    return
  }

  if (needsPolicyAcceptance(profile.value)) {
    return navigateTo({
      path: '/accept-policies',
      query: requested ? { redirect: requested } : undefined,
    })
  }

  return navigateTo(redirectAfterLogin(requested, profile.value?.role))
})
