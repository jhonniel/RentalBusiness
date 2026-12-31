import { needsPolicyAcceptance, queryRedirectPath } from '~/utils/auth'

export default defineNuxtRouteMiddleware(async (to) => {
  const session = useSupabaseSession()

  if (!session.value) {
    return
  }

  const { profile, refreshProfile, redirectAfterLogin } = useAuth()
  if (!profile.value) {
    await refreshProfile()
  }

  const requested = queryRedirectPath(to.query.redirect)

  if (needsPolicyAcceptance(profile.value)) {
    return navigateTo({
      path: '/accept-policies',
      query: requested ? { redirect: requested } : undefined,
    })
  }

  return navigateTo(redirectAfterLogin(requested, profile.value?.role))
})
