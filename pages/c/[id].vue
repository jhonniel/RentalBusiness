<script setup lang="ts">
import {
  normalizeCommissionerReferralCode,
  rememberCommissionerReferral,
} from '~/utils/commissioner-referral'

definePageMeta({
  layout: false,
})

const route = useRoute()
const token = normalizeCommissionerReferralCode(route.params.id)

useSiteMeta({
  title: 'Book with JRY Rentals',
  path: token ? `/c/${token}` : '/c',
  robots: 'noindex, nofollow',
})

const { data } = token
  ? await useFetch<{ uuid: string, referralCode: string | null }>(`/api/commissioners/referral/${token}`)
  : { data: ref(null) }

const uuid = data.value?.uuid || null
if (uuid) {
  rememberCommissionerReferral(uuid)
}

await navigateTo(uuid
  ? { path: '/', query: { commissioner: uuid } }
  : '/', { replace: true })
</script>

<template>
  <div class="flex min-h-screen items-center justify-center bg-stone-50 px-4 text-sm text-stone-600">
    Opening the storefront…
  </div>
</template>
