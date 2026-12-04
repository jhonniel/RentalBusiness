import { defineApiHandler } from '../../utils/api'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { listPublicLandingFeedback } from '../../services/feedback.service'

/** Public landing testimonials. Masked names only; never tokens, emails, or internal ids. */
export default defineApiHandler(async () => {
  return listPublicLandingFeedback(getSupabaseAdminClient())
})
