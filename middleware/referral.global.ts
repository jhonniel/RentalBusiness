import { enforceReferralPrompt } from '~/composables/useReferralPrompt'

export default defineNuxtRouteMiddleware(async (to) => {
  return enforceReferralPrompt(to)
})
