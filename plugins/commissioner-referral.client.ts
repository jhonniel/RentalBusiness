import { COMMISSIONER_REFERRAL_QUERY, normalizeCommissionerReferral, rememberCommissionerReferral } from '~/utils/commissioner-referral'

export default defineNuxtPlugin(() => {
  const route = useRoute()

  function capture() {
    const uuid = normalizeCommissionerReferral(route.query[COMMISSIONER_REFERRAL_QUERY])
    if (uuid) {
      rememberCommissionerReferral(uuid)
    }
  }

  capture()
  watch(() => route.fullPath, capture)
})
