import { hasCookieConsent, loadGoogleTagManager } from '~/utils/gtm'

export default defineNuxtPlugin(() => {
  const id = String(useRuntimeConfig().public.gtmId || '')
  if (!id) {
    return
  }

  if (hasCookieConsent()) {
    loadGoogleTagManager(id)
  }
})
