import { needsPolicyAcceptance } from '~/utils/auth'
import type { OwnReferralResponse } from '~/types/referral'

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

  const { profile, refreshProfile, authHeaders } = useAuth()
  const promptChecked = useState<string | null>('referral-prompt-checked', () => null)
  if (!profile.value) {
    await refreshProfile()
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

  const profileUuid = profile.value?.uuid ?? null
  if (profileUuid && promptChecked.value === profileUuid) {
    return
  }

  try {
    const request = useRequestFetch() as (url: string, opts?: { headers?: Record<string, string> }) => Promise<OwnReferralResponse>
    const referral = await request('/api/auth/referral', {
      headers: authHeaders() as Record<string, string> | undefined,
    })
    if (!referral.needsPrompt && profileUuid) {
      promptChecked.value = profileUuid
    }
    if (referral.needsPrompt) {
      return navigateTo({
        path: '/join-referral',
        query: { redirect: to.fullPath },
      })
    }
  }
  catch {
    // Stay runnable when the referral SQL is not pasted yet.
  }
})
