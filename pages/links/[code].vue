<script setup lang="ts">
import type { SocialGiveawayClaimResult, SocialGiveawayDrawResult } from '~/types/social-giveaway'
import type { PublicSocialAd, PublicSocialPage } from '~/types/social-link'
import { APP_NAME } from '~/utils/constants'
import {
  DEFAULT_SOCIAL_BUTTON_COLOR,
  isSocialPageCode,
  normalizeSocialPageCode,
  resolveSocialButtonColor,
  socialButtonIconName,
  socialButtonTextColor,
} from '~/utils/social-link'
import {
  SOCIAL_GIVEAWAY_CLAIM_STORAGE_KEY,
  SOCIAL_GIVEAWAY_SCRATCHED_STORAGE_KEY,
  SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY,
} from '~/utils/social-giveaway'
import { AUTH_NEXT_STORAGE_KEY } from '~/utils/auth'
import ScratchCard from '~/components/ScratchCard.vue'

definePageMeta({
  layout: 'blank',
})

const route = useRoute()
const code = computed(() => normalizeSocialPageCode(String(route.params.code || '')))

if (!isSocialPageCode(code.value)) {
  throw createError({ statusCode: 404, statusMessage: 'Links page not found' })
}

const { data, error } = await useFetch<PublicSocialPage>(
  () => `/api/social-links/${code.value}`,
)

if (error.value?.statusCode === 404) {
  throw createError({ statusCode: 404, statusMessage: 'Links page not found' })
}

if (data.value?.promoPath?.startsWith('/promo/')) {
  await navigateTo(data.value.promoPath, { replace: true, redirectCode: 302 })
}

const { isAuthenticated, authHeaders } = useAuth()
const pageButtonColor = computed(() => data.value?.buttonColor || DEFAULT_SOCIAL_BUTTON_COLOR)
const activeAds = computed(() => (data.value?.ads || []).filter(ad => ad.isActive))
const slideIndex = ref(0)
const slideDirection = ref<'left' | 'right'>('left')
const copyrightYear = new Date().getFullYear()
const voucherCopied = ref(false)
const copyPulse = ref(false)

const giveawayLive = computed(() => Boolean(data.value?.giveaway?.live))
const requiredLinkUuids = computed(() => data.value?.giveaway?.requiredLinkUuids ?? [])
const openedLinks = ref<string[]>([])
const followed = ref(false)
const drawing = ref(false)
const claiming = ref(false)
const drawResult = ref<SocialGiveawayDrawResult | null>(null)
const claimedPrize = ref<SocialGiveawayClaimResult | null>(null)
const giveawayError = ref('')
const alreadyAttempted = ref(false)

// A win hides under a scratch-off foil: first the prize, then the code once it is claimed.
const { canvas: confettiCanvas, celebrate } = useConfettiBurst()
const prizeRevealed = ref(false)
const wonPrize = computed(() => Boolean(claimedPrize.value) || drawResult.value?.outcome === 'win')
const prizeLabel = computed(() => claimedPrize.value?.label || drawResult.value?.prizeLabel || '')

const requiredOpened = computed(() => {
  const required = requiredLinkUuids.value
  if (!required.length) {
    return false
  }
  const set = new Set(openedLinks.value)
  return required.every(uuid => set.has(uuid))
})

const canDraw = computed(() =>
  giveawayLive.value
  && requiredOpened.value
  && followed.value
  && !drawing.value
  && !alreadyAttempted.value
  && !drawResult.value
  && !claimedPrize.value,
)

function ensureVisitorId() {
  if (!import.meta.client) {
    return ''
  }
  let id = localStorage.getItem(SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY)
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    id = crypto.randomUUID()
    localStorage.setItem(SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY, id)
  }
  return id
}

function markOpened(uuid: string) {
  if (!openedLinks.value.includes(uuid)) {
    openedLinks.value = [...openedLinks.value, uuid]
  }
}

function rememberClaimToken(token: string) {
  if (!import.meta.client) {
    return
  }
  sessionStorage.setItem(SOCIAL_GIVEAWAY_CLAIM_STORAGE_KEY, token)
}

function readClaimToken() {
  if (!import.meta.client) {
    return ''
  }
  const fromQuery = typeof route.query.claim === 'string' ? route.query.claim : ''
  return fromQuery || sessionStorage.getItem(SOCIAL_GIVEAWAY_CLAIM_STORAGE_KEY) || ''
}

function clearClaimToken() {
  if (!import.meta.client) {
    return
  }
  sessionStorage.removeItem(SOCIAL_GIVEAWAY_CLAIM_STORAGE_KEY)
}

function onPrizeScratched() {
  void celebrate()
  // Remembered for this tab so signing in to claim does not ask for a second scratch.
  const token = drawResult.value?.claimToken || readClaimToken()
  if (token) {
    sessionStorage.setItem(SOCIAL_GIVEAWAY_SCRATCHED_STORAGE_KEY, token)
  }
}

function restoreScratched(token: string) {
  if (token && sessionStorage.getItem(SOCIAL_GIVEAWAY_SCRATCHED_STORAGE_KEY) === token) {
    prizeRevealed.value = true
  }
}

async function runDraw() {
  giveawayError.value = ''
  drawing.value = true
  try {
    const result = await $fetch<SocialGiveawayDrawResult>('/api/social-giveaway/draw', {
      method: 'POST',
      headers: isAuthenticated.value ? authHeaders() : undefined,
      body: {
        pageCode: code.value,
        visitorId: ensureVisitorId(),
        openedLinkUuids: openedLinks.value,
        followed: true,
      },
    })
    drawResult.value = result
    if (result.outcome === 'win' && result.claimToken) {
      rememberClaimToken(result.claimToken)
      if (isAuthenticated.value) {
        await runClaim(result.claimToken)
      }
    }
    if (result.outcome === 'blocked' || result.outcome === 'miss' || result.outcome === 'win') {
      alreadyAttempted.value = true
    }
  }
  catch (err: unknown) {
    const message = err && typeof err === 'object' && 'data' in err
      && err.data && typeof err.data === 'object' && 'message' in err.data
      ? String((err.data as { message?: unknown }).message || 'Could not run the giveaway.')
      : 'Could not run the giveaway.'
    giveawayError.value = message
  }
  finally {
    drawing.value = false
  }
}

async function runClaim(token?: string) {
  const claimToken = token || readClaimToken()
  if (!claimToken) {
    return
  }
  claiming.value = true
  giveawayError.value = ''
  try {
    claimedPrize.value = await $fetch<SocialGiveawayClaimResult>('/api/social-giveaway/claim', {
      method: 'POST',
      headers: authHeaders(),
      body: { claimToken },
    })
    clearClaimToken()
    drawResult.value = {
      outcome: 'win',
      message: 'Voucher saved to your account. Use the code at checkout.',
      claimToken,
    }
  }
  catch (err: unknown) {
    const message = err && typeof err === 'object' && 'data' in err
      && err.data && typeof err.data === 'object' && 'message' in err.data
      ? String((err.data as { message?: unknown }).message || 'Could not claim that prize.')
      : 'Could not claim that prize.'
    giveawayError.value = message
  }
  finally {
    claiming.value = false
  }
}

function goClaimAuth(path: '/login' | '/register') {
  const token = readClaimToken() || drawResult.value?.claimToken
  if (token) {
    rememberClaimToken(token)
  }
  if (import.meta.client) {
    sessionStorage.setItem(AUTH_NEXT_STORAGE_KEY, `/links/${code.value}`)
  }
  return navigateTo({
    path,
    query: { redirect: `/links/${code.value}` },
  })
}

useSiteMeta({
  title: data.value?.title || 'Links',
  description: data.value?.subtitle || 'Rent. Create. Explore.',
  path: `/links/${code.value}`,
  // Reached from a QR or a shared link; it should not compete with the main pages in search results.
  robots: 'noindex, follow',
})

watch(activeAds, (ads) => {
  if (slideIndex.value >= ads.length) {
    slideIndex.value = 0
  }
})

watch(slideIndex, () => {
  voucherCopied.value = false
})

let carouselTimer: ReturnType<typeof setInterval> | null = null

function startCarousel() {
  stopCarousel()
  if (activeAds.value.length < 2) {
    return
  }
  carouselTimer = setInterval(() => {
    slideDirection.value = 'left'
    slideIndex.value = (slideIndex.value + 1) % activeAds.value.length
  }, 5000)
}

function stopCarousel() {
  if (carouselTimer) {
    clearInterval(carouselTimer)
    carouselTimer = null
  }
}

onMounted(async () => {
  startCarousel()
  ensureVisitorId()
  const token = readClaimToken()
  restoreScratched(token)
  if (token && isAuthenticated.value) {
    await runClaim(token)
  }
})
onBeforeUnmount(stopCarousel)
watch(activeAds, startCarousel)
watch(isAuthenticated, async (signedIn) => {
  if (signedIn && readClaimToken() && !claimedPrize.value) {
    await runClaim()
  }
})

const currentAd = computed(() => activeAds.value[slideIndex.value] || null)

function buttonStyle(linkColor: string | null | undefined) {
  const background = resolveSocialButtonColor(linkColor, pageButtonColor.value)
  return {
    backgroundColor: background,
    color: socialButtonTextColor(background),
  }
}

function adHref(ad: PublicSocialAd) {
  return ad.linkUrl || null
}

function voucherDiscountBadge(ad: PublicSocialAd) {
  const voucher = ad.voucher
  if (!voucher) {
    return null
  }
  if (voucher.discountType === 'percent') {
    return `${voucher.discountValue}% OFF`
  }
  return `₱${Number(voucher.discountValue).toLocaleString('en-PH')} OFF`
}

async function copyVoucher(codeValue: string) {
  if (!import.meta.client) {
    return
  }
  try {
    await navigator.clipboard.writeText(codeValue)
    voucherCopied.value = true
    copyPulse.value = true
    window.setTimeout(() => {
      copyPulse.value = false
    }, 450)
    window.setTimeout(() => {
      voucherCopied.value = false
    }, 2000)
  }
  catch {
    voucherCopied.value = false
    copyPulse.value = false
  }
}

function goToSlide(index: number) {
  if (index === slideIndex.value) {
    return
  }
  const total = activeAds.value.length
  if (total < 2) {
    slideIndex.value = index
    return
  }
  // Prefer the shorter path; forward = swipe left, back = swipe right.
  const forward = (index - slideIndex.value + total) % total
  const backward = (slideIndex.value - index + total) % total
  slideDirection.value = forward <= backward ? 'left' : 'right'
  slideIndex.value = index
  startCarousel()
}
</script>

<template>
  <div class="min-h-screen bg-[#f3f1ec] px-4 py-10 sm:py-14">
    <div class="mx-auto flex w-full max-w-md flex-col items-center">
      <img
        src="/logo.png?v=12"
        alt="JRY Rentals"
        class="h-24 w-auto object-contain sm:h-28"
        width="280"
        height="132"
      >
      <p class="mt-4 max-w-sm text-center text-base font-medium leading-6 text-[#12201a] sm:text-lg">
        {{ data?.subtitle || 'Rent. Create. Explore.' }}
      </p>

      <p
        v-if="error"
        class="mt-8 w-full rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-center text-sm text-red-800"
      >
        Links could not be loaded. Try again in a moment.
      </p>

      <ul
        v-else
        class="mt-8 flex w-full flex-col gap-3"
      >
        <li
          v-for="link in data?.links || []"
          :key="link.uuid"
        >
          <a
            :href="link.url"
            target="_blank"
            rel="noopener noreferrer"
            class="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-full px-5 py-3 text-center text-sm font-medium shadow-sm transition hover:opacity-90"
            :style="buttonStyle(link.buttonColor)"
            @click="markOpened(link.uuid)"
          >
            <UIcon
              v-if="socialButtonIconName(link.icon)"
              :name="socialButtonIconName(link.icon)!"
              class="size-4 shrink-0"
            />
            <span>{{ link.label }}</span>
            <UIcon
              v-if="requiredLinkUuids.includes(link.uuid) && openedLinks.includes(link.uuid)"
              name="i-lucide-check"
              class="size-4 shrink-0 opacity-80"
            />
          </a>
        </li>
        <li
          v-if="!(data?.links || []).length"
          class="rounded-2xl border border-dashed border-stone-300 bg-white/70 px-4 py-8 text-center text-sm text-stone-500"
        >
          No links yet.
        </li>
      </ul>

      <section
        v-if="giveawayLive"
        class="mt-8 w-full rounded-[1.25rem] border border-stone-200 bg-white p-5"
        aria-label="Follow and win"
      >
        <h2 class="text-sm font-semibold text-[#12201a]">
          Follow &amp; try the giveaway
        </h2>
        <p class="mt-1 text-xs leading-5 text-stone-500">
          Open each required social button, confirm you followed, then draw once today.
          Wins are random — there may be no winner today. One voucher per account; you must
          create or sign in to claim, and it only works on that account.
        </p>

        <ol class="mt-4 space-y-2 text-sm text-stone-700">
          <li class="flex items-start gap-2">
            <UIcon
              :name="requiredOpened ? 'i-lucide-circle-check' : 'i-lucide-circle'"
              class="mt-0.5 size-4 shrink-0"
              :class="requiredOpened ? 'text-emerald-600' : 'text-stone-300'"
            />
            <span>Open the required social links above</span>
          </li>
          <li class="flex items-start gap-2">
            <label class="flex items-start gap-2">
              <input
                v-model="followed"
                type="checkbox"
                class="mt-1 size-4 rounded border-stone-300"
                :disabled="Boolean(drawResult) || alreadyAttempted"
              >
              <span>I followed JRY Rentals on those apps</span>
            </label>
          </li>
        </ol>

        <button
          v-if="!drawResult && !claimedPrize"
          type="button"
          class="mt-4 inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#12201a] px-5 text-sm font-medium text-white transition hover:bg-[#1a2d25] disabled:cursor-not-allowed disabled:opacity-40"
          :disabled="!canDraw"
          @click="runDraw"
        >
          {{ drawing ? 'Drawing…' : 'Try my luck' }}
        </button>

        <p
          v-if="giveawayError"
          class="mt-3 text-sm text-red-700"
        >
          {{ giveawayError }}
        </p>

        <div
          v-if="drawResult"
          class="mt-4 rounded-xl px-4 py-3 text-sm"
          :class="drawResult.outcome === 'win' ? 'bg-emerald-50 text-emerald-900' : 'bg-stone-50 text-stone-700'"
        >
          <p class="font-medium">
            {{ drawResult.message }}
          </p>
        </div>

        <div
          v-if="wonPrize"
          class="mt-4 rounded-xl border border-dashed border-stone-300 bg-[#faf9f7] px-4 py-4 text-center"
        >
          <p class="text-[10px] font-semibold uppercase tracking-[0.24em] text-stone-400">
            {{ prizeRevealed ? (claimedPrize ? 'Your voucher' : 'Your prize') : 'Scratch to see your prize' }}
          </p>
          <ScratchCard
            v-model:revealed="prizeRevealed"
            class="mt-3"
            hint="Scratch here"
            @scratched="onPrizeScratched"
          >
            <div class="flex min-h-24 flex-col items-center justify-center rounded-xl bg-white px-3 py-4">
              <p
                v-if="claimedPrize"
                class="break-all font-mono text-2xl font-bold tracking-[0.12em] text-[#12201a]"
              >
                {{ claimedPrize.code }}
              </p>
              <p :class="claimedPrize ? 'mt-2 text-sm text-stone-500' : 'text-lg font-semibold text-[#12201a]'">
                {{ prizeLabel || 'A JRY Rentals voucher' }}
              </p>
            </div>
          </ScratchCard>

          <template v-if="prizeRevealed">
            <template v-if="claimedPrize">
              <p class="mt-3 text-sm text-stone-500">
                Works only on this account at checkout.
              </p>
              <button
                type="button"
                class="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-full bg-[#12201a] px-4 text-sm font-medium text-white"
                @click="copyVoucher(claimedPrize.code)"
              >
                <UIcon
                  :name="voucherCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                  class="size-4"
                />
                {{ voucherCopied ? 'Copied' : 'Copy code' }}
              </button>
              <p class="mt-3 text-xs leading-5 text-stone-500">
                Take a screenshot to keep your code. It is also saved under Your vouchers on your Profile page.
              </p>
            </template>
            <div
              v-else
              class="mt-3 grid gap-2 sm:grid-cols-2"
            >
              <button
                v-if="isAuthenticated"
                type="button"
                class="inline-flex min-h-11 items-center justify-center rounded-full bg-[#12201a] px-4 text-sm font-medium text-white sm:col-span-2"
                :disabled="claiming"
                @click="runClaim()"
              >
                {{ claiming ? 'Saving…' : 'Save voucher' }}
              </button>
              <template v-else>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center rounded-full bg-[#12201a] px-4 text-sm font-medium text-white"
                  @click="goClaimAuth('/register')"
                >
                  Create account to claim
                </button>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center justify-center rounded-full border border-stone-300 bg-white px-4 text-sm font-medium text-stone-800"
                  @click="goClaimAuth('/login')"
                >
                  Sign in to claim
                </button>
              </template>
            </div>
          </template>
        </div>
      </section>

      <section
        v-if="currentAd"
        class="mt-8 w-full"
        aria-label="Promotions"
      >
        <div class="relative w-full overflow-hidden">
          <Transition :name="slideDirection === 'left' ? 'promo-swipe-left' : 'promo-swipe-right'">
          <!-- Professional voucher ticket -->
          <article
            v-if="currentAd.voucher"
            :key="`voucher-${currentAd.uuid}`"
            class="social-voucher relative w-full overflow-hidden rounded-[1.25rem] bg-white"
          >
            <component
              :is="adHref(currentAd) ? 'a' : 'div'"
              :href="adHref(currentAd) || undefined"
              :target="adHref(currentAd) ? '_blank' : undefined"
              :rel="adHref(currentAd) ? 'noopener noreferrer' : undefined"
              class="social-voucher-hero relative block overflow-hidden bg-[#12201a]"
            >
              <img
                v-if="currentAd.imageUrl"
                :src="currentAd.imageUrl"
                :alt="currentAd.title || 'Promotion'"
                class="absolute inset-0 h-full w-full object-cover"
              >
              <span
                class="social-voucher-flare"
                aria-hidden="true"
              />
              <div
                class="relative z-[1] flex min-h-[9.75rem] items-stretch text-white"
                :class="currentAd.imageUrl ? 'bg-[#12201a]/70' : ''"
              >
                <div
                  v-if="voucherDiscountBadge(currentAd)"
                  class="flex w-[5.75rem] shrink-0 flex-col items-center justify-center border-r border-white/10 bg-white/[0.06] px-2 py-5 sm:w-24"
                >
                  <p class="text-[1.65rem] font-semibold leading-none tracking-tight tabular-nums">
                    {{ currentAd.voucher.discountType === 'percent'
                      ? `${currentAd.voucher.discountValue}%`
                      : `₱${Number(currentAd.voucher.discountValue).toLocaleString('en-PH')}` }}
                  </p>
                  <p class="mt-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/55">
                    Off
                  </p>
                </div>
                <div class="flex min-w-0 flex-1 flex-col justify-center px-5 py-6 sm:px-6">
                  <p class="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/45">
                    Special offer
                  </p>
                  <p class="social-voucher-title mt-1.5 text-xl font-semibold leading-snug tracking-tight sm:text-[1.35rem]">
                    {{ currentAd.title || currentAd.voucher.name || 'Special offer' }}
                  </p>
                  <p
                    v-if="currentAd.subtitle"
                    class="social-voucher-sub mt-1.5 text-sm leading-5 text-white/70"
                  >
                    {{ currentAd.subtitle }}
                  </p>
                </div>
              </div>
            </component>

            <!-- Ticket perforation -->
            <div
              class="social-voucher-perf relative"
              aria-hidden="true"
            >
              <span class="social-voucher-notch social-voucher-notch--left" />
              <span class="social-voucher-notch social-voucher-notch--right" />
              <span class="social-voucher-dots" />
            </div>

            <div class="px-5 pb-5 pt-5">
              <div
                class="social-voucher-code rounded-xl border border-dashed border-stone-300 bg-[#faf9f7] px-4 py-4 text-center"
                :class="{ 'social-voucher-code--pulse': copyPulse }"
              >
                <p class="text-[10px] font-semibold uppercase tracking-[0.24em] text-stone-400">
                  Voucher code
                </p>
                <p class="mt-2 break-all font-mono text-[1.55rem] font-bold leading-none tracking-[0.12em] text-[#12201a]">
                  {{ currentAd.voucher.code }}
                </p>
                <p class="mt-2 text-sm text-stone-500">
                  {{ currentAd.voucher.name }}
                </p>
              </div>

              <button
                type="button"
                class="social-voucher-copy mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#12201a] px-5 text-sm font-medium text-white transition hover:bg-[#1a2d25] active:scale-[0.98]"
                :class="{ 'social-voucher-copy--done': voucherCopied }"
                @click="copyVoucher(currentAd.voucher!.code)"
              >
                <UIcon
                  :name="voucherCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                  class="size-4"
                  :class="voucherCopied ? 'social-voucher-check' : ''"
                />
                {{ voucherCopied ? 'Code copied' : 'Copy code' }}
              </button>
              <p class="mt-3 text-center text-[11px] leading-4 text-stone-400">
                Use this code at checkout when you book.
              </p>
            </div>
          </article>

          <!-- Image / promo only -->
          <article
            v-else
            :key="`promo-${currentAd.uuid}`"
            class="relative w-full overflow-hidden rounded-[1.25rem] bg-white"
          >
            <component
              :is="adHref(currentAd) ? 'a' : 'div'"
              :href="adHref(currentAd) || undefined"
              :target="adHref(currentAd) ? '_blank' : undefined"
              :rel="adHref(currentAd) ? 'noopener noreferrer' : undefined"
              class="block"
            >
              <img
                v-if="currentAd.imageUrl"
                :src="currentAd.imageUrl"
                :alt="currentAd.title || 'Promotion'"
                class="block h-auto w-full bg-[#f3f1ec] object-contain"
              >
              <div
                v-else
                class="flex min-h-[9rem] w-full flex-col items-center justify-center bg-[#12201a] px-6 py-8 text-center text-white"
              >
                <p class="text-lg font-semibold tracking-tight">
                  {{ currentAd.title || 'Special offer' }}
                </p>
                <p
                  v-if="currentAd.subtitle"
                  class="mt-2 text-sm text-white/80"
                >
                  {{ currentAd.subtitle }}
                </p>
              </div>
            </component>
            <div
              v-if="currentAd.imageUrl && (currentAd.title || currentAd.subtitle)"
              class="px-5 py-4"
            >
              <p
                v-if="currentAd.title"
                class="text-sm font-semibold text-[#12201a]"
              >
                {{ currentAd.title }}
              </p>
              <p
                v-if="currentAd.subtitle"
                class="mt-1 text-sm text-stone-600"
              >
                {{ currentAd.subtitle }}
              </p>
            </div>
          </article>
          </Transition>
        </div>

        <div
          v-if="activeAds.length > 1"
          class="mt-4 flex items-center justify-center gap-2"
        >
          <button
            v-for="(ad, index) in activeAds"
            :key="ad.uuid"
            type="button"
            class="h-2 rounded-full transition-all duration-300"
            :class="index === slideIndex ? 'w-5 bg-[#12201a]' : 'w-2 bg-stone-300 hover:bg-stone-400'"
            :aria-label="`Show promotion ${index + 1}`"
            :aria-current="index === slideIndex ? 'true' : undefined"
            @click="goToSlide(index)"
          />
        </div>
      </section>

      <p class="mt-12 text-center text-xs text-stone-500">
        © {{ copyrightYear }} {{ APP_NAME }}. All rights reserved.
      </p>
    </div>
    <ClientOnly>
      <Teleport to="body">
        <canvas
          ref="confettiCanvas"
          class="pointer-events-none fixed inset-0 z-[80] h-dvh w-full"
          aria-hidden="true"
        />
      </Teleport>
    </ClientOnly>
  </div>
</template>

<style scoped>
.social-voucher-perf {
  height: 1.5rem;
  background: #fff;
}

.social-voucher-dots {
  position: absolute;
  left: 1.25rem;
  right: 1.25rem;
  top: 50%;
  border-top: 2px dashed #d6d3d1;
  transform: translateY(-50%);
}

.social-voucher-notch {
  position: absolute;
  top: 50%;
  z-index: 2;
  width: 1.35rem;
  height: 1.35rem;
  border-radius: 9999px;
  background: #f3f1ec;
}

.social-voucher-notch--left {
  left: 0;
  transform: translate(-50%, -50%);
  box-shadow: inset -1px 0 0 rgb(214 211 209);
}

.social-voucher-notch--right {
  right: 0;
  transform: translate(50%, -50%);
  box-shadow: inset 1px 0 0 rgb(214 211 209);
}

.social-voucher-flare {
  pointer-events: none;
  position: absolute;
  inset: 0;
  z-index: 2;
  background: linear-gradient(
    115deg,
    transparent 28%,
    rgba(255, 255, 255, 0.18) 46%,
    rgba(255, 255, 255, 0.05) 52%,
    transparent 68%
  );
  transform: translateX(-130%);
  animation: voucher-flare 5s ease-in-out 0.8s infinite;
}

.social-voucher-code--pulse {
  animation: code-flash 450ms ease;
}

.social-voucher-copy--done {
  background: #1a3d2e;
}

.social-voucher-check {
  animation: check-pop 350ms cubic-bezier(0.22, 1, 0.36, 1);
}

.promo-swipe-left-enter-active,
.promo-swipe-left-leave-active,
.promo-swipe-right-enter-active,
.promo-swipe-right-leave-active {
  transition: transform 620ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.promo-swipe-left-leave-active,
.promo-swipe-right-leave-active {
  position: absolute;
  inset-inline: 0;
  top: 0;
  width: 100%;
}

.promo-swipe-left-enter-from {
  transform: translate3d(100%, 0, 0);
}

.promo-swipe-left-enter-to,
.promo-swipe-left-leave-from {
  transform: translate3d(0, 0, 0);
}

.promo-swipe-left-leave-to {
  transform: translate3d(-100%, 0, 0);
}

.promo-swipe-right-enter-from {
  transform: translate3d(-100%, 0, 0);
}

.promo-swipe-right-enter-to,
.promo-swipe-right-leave-from {
  transform: translate3d(0, 0, 0);
}

.promo-swipe-right-leave-to {
  transform: translate3d(100%, 0, 0);
}

@keyframes voucher-flare {
  0%,
  62% {
    transform: translateX(-130%);
  }
  100% {
    transform: translateX(130%);
  }
}

@keyframes code-flash {
  0% {
    background: #faf9f7;
    border-color: #d6d3d1;
  }
  40% {
    background: #e8efe9;
    border-color: #12201a;
  }
  100% {
    background: #faf9f7;
    border-color: #d6d3d1;
  }
}

@keyframes check-pop {
  0% {
    transform: scale(0.6);
  }
  70% {
    transform: scale(1.15);
  }
  100% {
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .social-voucher-flare,
  .social-voucher-code--pulse,
  .social-voucher-check {
    animation: none !important;
  }

  .promo-swipe-left-enter-active,
  .promo-swipe-left-leave-active,
  .promo-swipe-right-enter-active,
  .promo-swipe-right-leave-active {
    transition: none !important;
  }
}
</style>
