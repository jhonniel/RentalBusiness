<script setup lang="ts">
import { APP_NAME } from '~/utils/constants'
import { normalizeCommissionerReferralCode } from '~/utils/commissioner-referral'
import { commissionerStorefrontName, commissionerStorefrontPath } from '~/utils/commissioner-storefront'
import type { CommissionerStorefront } from '~/types/commissioner-storefront'

const route = useRoute()
const { isAuthenticated, homePath } = useAuth()
const token = computed(() => {
  const fromPath = normalizeCommissionerReferralCode(route.params.id)
  if (fromPath) {
    return fromPath
  }
  const host = Array.isArray(route.query.host) ? route.query.host[0] : route.query.host
  return normalizeCommissionerReferralCode(host) || ''
})
const home = computed(() => token.value ? commissionerStorefrontPath(token.value) : '/')
const { data } = await useAsyncData(
  () => `commissioner-storefront-layout-${token.value || 'none'}`,
  () => token.value
    ? $fetch<CommissionerStorefront>(`/api/commissioners/storefront/${token.value}`)
    : Promise.resolve(null),
  { watch: [token] },
)
const storeName = computed(() => commissionerStorefrontName({
  firstName: data.value?.firstName,
  lastName: data.value?.lastName,
}))
</script>

<template>
  <div class="storefront-shell flex min-h-dvh flex-col text-[#12201a]">
    <SkipToContent />
    <header class="sticky top-0 z-40 border-b border-[#12201a]/6 bg-white">
      <div class="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <NuxtLink
          :to="home"
          class="inline-flex min-h-11 min-w-0 items-center gap-3"
        >
          <span class="truncate text-base font-semibold tracking-tight text-[#12201a] sm:text-lg">
            {{ storeName }}
          </span>
          <span class="hidden text-xs text-[#5b6b64] sm:inline">
            Storefront
          </span>
        </NuxtLink>
        <div class="flex items-center gap-2">
          <UButton
            :to="home"
            color="neutral"
            variant="ghost"
            size="sm"
          >
            Equipment
          </UButton>
          <UButton
            :to="isAuthenticated ? homePath : { path: '/login', query: { redirect: route.fullPath } }"
            color="neutral"
            size="sm"
          >
            {{ isAuthenticated ? 'Account' : 'Sign in' }}
          </UButton>
        </div>
      </div>
    </header>
    <main
      id="main-content"
      class="min-w-0 flex-1 pb-16"
    >
      <slot />
    </main>
    <footer class="border-t border-[#12201a]/6 bg-white px-4 py-6 pb-20 text-center text-sm text-[#5b6b64]">
      Checkout, payment, and pickup are handled by {{ APP_NAME }}.
    </footer>
    <NeedHelpBar />
  </div>
</template>
