import { defineApiHandler } from '../../utils/api'
import { withPublicCache } from '../../utils/public-cache'
import { getSupabaseAdminClient } from '../../utils/supabase'
import { listPublicLandingFeedback } from '../../services/feedback.service'

/** Public landing testimonials. Masked names only; never tokens, emails, or internal ids. */
export default defineApiHandler(async () => {
  return withPublicCache('/api/feedback/showcase', undefined, () => {
    return listPublicLandingFeedback(getSupabaseAdminClient())
  })
})
