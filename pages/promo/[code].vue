<script setup lang="ts">
import type { PublicPromoQr } from '~/types/promo-qr'
import { rememberCommissionerReferral } from '~/utils/commissioner-referral'
import { APP_NAME } from '~/utils/constants'
import { PROMO_QR_ENDED_MESSAGE, isPromoQrCode, normalizePromoQrCode, promoQrPath } from '~/utils/promo-qr'

definePageMeta({
  layout: 'blank',
})

const route = useRoute()
const code = computed(() => normalizePromoQrCode(String(route.params.code || '')))

if (!isPromoQrCode(code.value)) {
  throw createError({ statusCode: 404, statusMessage: 'Promotion not found' })
}

const { data, error } = await useFetch<PublicPromoQr>(
  () => `/api/promo/${code.value}`,
)

if (error.value?.statusCode === 404) {
  throw createError({ statusCode: 404, statusMessage: 'Promotion not found' })
}

// A disabled QR still opens a page, so a printed code never lands on an error screen.
const ended = computed(() => error.value?.statusCode === 410)

// Optional commissioner on this promotion: remember like /c/[code] so a later booking can credit them.
watch(() => data.value?.commissionerUuid, (uuid) => {
  if (uuid) {
    rememberCommissionerReferral(uuid)
  }
}, { immediate: true })

// Lets the shop see how many people opened this promotion.
usePromoVisit(data)

// Random voucher giveaway: the server picks the voucher; this only asks for it.
const {
  status: giveawayStatus,
  voucher: giveawayVoucher,
  message: giveawayMessage,
  openedLinkUuids,
  markOpened,
  draw: drawGiveaway,
} = usePromoGiveaway(data)

useSiteMeta(() => ({
  title: data.value?.headline || (ended.value ? 'Promotion ended' : 'Promotion'),
  description: data.value?.message || data.value?.headline || undefined,
  path: promoQrPath(code.value),
  image: data.value?.imageUrl || undefined,
  // Reached by scanning a QR; a time-limited promotion should not sit in search results.
  robots: 'noindex, follow',
}))
</script>

<template>
  <PromoQrView
    v-if="data"
    :promo="data"
    :prize="giveawayVoucher"
    :giveaway-status="giveawayStatus"
    :giveaway-message="giveawayMessage"
    :opened-link-uuids="openedLinkUuids"
    @link-opened="markOpened"
    @draw="drawGiveaway"
  />
  <div
    v-else
    class="min-h-dvh bg-[#f3f1ec] px-4 py-10 sm:py-14"
  >
    <div class="mx-auto flex w-full max-w-md flex-col items-center text-center">
      <img
        src="/logo.png?v=12"
        :alt="APP_NAME"
        class="h-24 w-auto object-contain sm:h-28"
        width="280"
        height="132"
      >
      <div class="mt-8 w-full rounded-[1.25rem] border border-stone-200 bg-white px-5 py-8">
        <template v-if="ended">
          <h1 class="text-xl font-semibold tracking-tight text-[#12201a]">
            {{ PROMO_QR_ENDED_MESSAGE }}
          </h1>
          <p class="mt-2 text-sm leading-6 text-stone-600">
            Thanks for scanning. See the gear you can rent today.
          </p>
        </template>
        <template v-else>
          <h1 class="text-xl font-semibold tracking-tight text-[#12201a]">
            This promotion could not be loaded.
          </h1>
          <p class="mt-2 text-sm leading-6 text-stone-600">
            Try again in a moment.
          </p>
        </template>
        <NuxtLink
          to="/"
          class="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-full bg-[#12201a] px-5 text-sm font-medium text-white transition hover:bg-[#1a2d25]"
        >
          Browse {{ APP_NAME }}
        </NuxtLink>
      </div>
    </div>
  </div>
</template>
