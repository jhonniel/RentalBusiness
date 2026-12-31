import { accountHomePath } from '~/utils/auth'

export default defineNuxtRouteMiddleware(async (to) => {
  const { profile, refreshProfile } = useAuth()

  if (!profile.value) {
    await refreshProfile()
  }

  if (profile.value?.role === 'admin') {
    return navigateTo(accountHomePath(profile.value.role))
  }

  if (profile.value?.role === 'commissioner' && (to.path === '/dashboard' || to.path === '/dashboard/')) {
    return navigateTo(accountHomePath(profile.value.role))
  }
})
