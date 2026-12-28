import { isMaintenanceBypassPath } from '~/utils/maintenance'

export default defineNuxtRouteMiddleware(async (to) => {
  const { isAdmin, profile, refreshProfile } = useAuth()
  const session = useSupabaseSession()
  const { isMaintenanceEnabled } = useMaintenanceStatus()

  const [enabled] = await Promise.all([
    isMaintenanceEnabled(),
    session.value && !profile.value ? refreshProfile() : Promise.resolve(null),
  ])

  if (to.path === '/maintenance') {
    if (enabled || isAdmin.value) {
      return
    }
    return navigateTo('/')
  }

  if (!enabled || isAdmin.value || isMaintenanceBypassPath(to.path)) {
    return
  }

  return navigateTo('/maintenance')
})
