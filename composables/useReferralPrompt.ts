import type { OwnReferralResponse } from '~/types/referral'
import { needsPolicyAcceptance } from '~/utils/auth'
import { readReferralPromptSeen } from '~/utils/referral'

const SKIP_PATHS = new Set([
  '/join-referral',
  '/accept-policies',
  '/login',
  '/register',
  '/confirm',
  '/verify-email',
  '/forgot-password',
  '/reset-password',
])

export async function enforceReferralPrompt(to: { path: string, fullPath: string }) {
  const session = useSupabaseSession()
  if (!session.value) {
    return
  }

  if (SKIP_PATHS.has(to.path) || to.path.startsWith('/admin')) {
    return
  }

  const { profile, refreshProfile, authHeaders } = useAuth()
  const promptChecked = useState<string | null>('referral-prompt-checked', () => null)
  if (!profile.value) {
    await refreshProfile()
  }

  if (needsPolicyAcceptance(profile.value) || profile.value?.role === 'admin') {
    return
  }

  const profileUuid = profile.value?.uuid ?? null
  if (readReferralPromptSeen(profileUuid)) {
    return
  }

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
}
