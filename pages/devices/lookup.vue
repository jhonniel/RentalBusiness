<script setup lang="ts">
import type { PublicDeviceLookupAd, PublicDeviceLookupAdsResponse } from '~/types/device-lookup-ad'
import type { PublicDeviceLookupResponse, PublicDevicePage } from '~/types/registered-device'
import type { PublicSocialLink } from '~/types/social-link'
import { APP_NAME } from '~/utils/constants'
import { formatBookingDate, formatBusinessDateTime } from '~/utils/datetime'
import {
  RENTAL_BOOKING_CODE_BODY_DIGITS,
  RENTAL_BOOKING_CODE_BODY_MAX_LENGTH,
  RENTAL_BOOKING_CODE_PREFIX,
  formatLockedJryBookingCodeBodyInput,
  formatLockedJryBookingCodeInput,
  isRentalBookingCodeBodyKeyAllowed,
  rentalBookingCodeBody,
  rentalBookingCodeDateStamp,
} from '~/utils/rental'
import {
  deviceCustomerGreetingParts,
  deviceLookupPath,
  wifiJoinUri,
} from '~/utils/registered-device'
import { socialButtonIconName } from '~/utils/social-link'

definePageMeta({
  layout: 'blank',
})

const unlockStorageKey = 'device-lookup:rental-code'

const { data: socialPage } = await useFetch<{ links: PublicSocialLink[] }>('/api/social-links', {
  lazy: true,
  server: false,
  default: () => ({ links: [] }),
})
const socialLinks = computed(() => (socialPage.value?.links || []).filter(link => link.isActive && link.url))

const { data: promoPage } = await useFetch<PublicDeviceLookupAdsResponse>('/api/devices/lookup/promos', {
  lazy: true,
  server: false,
  default: () => ({ ads: [] }),
})
const activeAds = computed(() => (promoPage.value?.ads || []).filter(ad => ad.isActive && (ad.imageUrl || ad.title)))
const slideIndex = ref(0)
const slideDirection = ref<'left' | 'right'>('left')
const currentAd = computed(() => activeAds.value[slideIndex.value] || null)

watch(activeAds, (ads) => {
  if (slideIndex.value >= ads.length) {
    slideIndex.value = 0
  }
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

function goToSlide(index: number) {
  if (index === slideIndex.value) {
    return
  }
  slideDirection.value = index > slideIndex.value ? 'left' : 'right'
  slideIndex.value = index
  startCarousel()
}

function adHref(ad: PublicDeviceLookupAd) {
  return ad.linkUrl || ''
}

onMounted(startCarousel)
onBeforeUnmount(stopCarousel)
watch(activeAds, startCarousel)

const devices = ref<PublicDevicePage[]>([])
const selectedIndex = ref(0)
const rentalCode = ref(RENTAL_BOOKING_CODE_PREFIX)
const unlockError = ref('')
const unlocking = ref(false)
const lastAutoChecked = ref('')

const data = computed(() => devices.value[selectedIndex.value] || null)
const rentalCodeBody = computed(() => rentalBookingCodeBody(rentalCode.value))
const bookingCodePlaceholder = computed(() => `${rentalBookingCodeDateStamp()}-12345`)

function onRentalCodeKeydown(event: KeyboardEvent) {
  if (!isRentalBookingCodeBodyKeyAllowed(event)) {
    event.preventDefault()
  }
}

function onRentalCodeBeforeInput(event: Event) {
  const inputEvent = event as InputEvent
  if (inputEvent.inputType === 'insertText' && inputEvent.data && /\D/.test(inputEvent.data)) {
    event.preventDefault()
  }
}

function onRentalCodeInput(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) {
    return
  }
  // Numbers only; auto `-` after 8 date digits; backspace hides the dash with the 8th digit.
  rentalCode.value = formatLockedJryBookingCodeBodyInput(input.value, rentalCodeBody.value)
  // If letters were pasted/typed, force the DOM back to the digits-only body.
  if (input.value !== rentalCodeBody.value) {
    input.value = rentalCodeBody.value
  }
  if (unlockError.value) {
    unlockError.value = ''
  }

  const bodyDigits = rentalCodeBody.value.replace(/\D/g, '')
  if (bodyDigits.length < RENTAL_BOOKING_CODE_BODY_DIGITS) {
    lastAutoChecked.value = ''
    return
  }
  if (unlocking.value || lastAutoChecked.value === rentalCode.value) {
    return
  }
  lastAutoChecked.value = rentalCode.value
  void unlockWithCode(rentalCode.value)
}

useSiteMeta({
  title: 'Device lookup',
  description: 'Enter your rental booking code to view bag and Wi‑Fi details for your assigned device.',
  path: deviceLookupPath(),
})

async function unlockWithCode(entered: string) {
  const trimmed = formatLockedJryBookingCodeInput(entered).replace(/-$/, '')
  if (!trimmed || trimmed === 'JRY' || trimmed === 'LUM') {
    unlockError.value = 'Enter your rental booking code.'
    return
  }
  rentalCode.value = formatLockedJryBookingCodeInput(entered)

  unlocking.value = true
  unlockError.value = ''
  try {
    const response = await $fetch<PublicDeviceLookupResponse>('/api/devices/lookup', {
      method: 'POST',
      body: { rentalCode: trimmed },
    })
    devices.value = response.devices || []
    selectedIndex.value = 0
    rentalCode.value = trimmed
    if (import.meta.client) {
      sessionStorage.setItem(unlockStorageKey, trimmed)
    }
  }
  catch (error: unknown) {
    devices.value = []
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string, statusMessage?: string } }).data
      : null
    unlockError.value = payload?.message
      || payload?.statusMessage
      || 'No active device found for that booking code.'
    if (import.meta.client) {
      sessionStorage.removeItem(unlockStorageKey)
    }
  }
  finally {
    unlocking.value = false
  }
}

async function onUnlockSubmit() {
  await unlockWithCode(rentalCode.value)
}

function clearLookup() {
  devices.value = []
  selectedIndex.value = 0
  unlockError.value = ''
  rentalCode.value = RENTAL_BOOKING_CODE_PREFIX
  if (import.meta.client) {
    sessionStorage.removeItem(unlockStorageKey)
  }
}

onMounted(() => {
  const saved = sessionStorage.getItem(unlockStorageKey)
  if (saved && !devices.value.length) {
    rentalCode.value = saved
    void unlockWithCode(saved)
  }
})

const copyrightYear = new Date().getFullYear()
const greeting = computed(() => {
  const booking = data.value?.booking
  if (!booking) {
    return null
  }
  return deviceCustomerGreetingParts(booking.customerFirstName)
})

const passwordCopied = ref(false)
const joinHint = ref('')
let copiedTimer: ReturnType<typeof setTimeout> | null = null

async function copyWifiPassword() {
  const text = data.value?.wifiPassword?.trim() || ''
  if (!text || !import.meta.client) {
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    passwordCopied.value = true
    if (copiedTimer) {
      clearTimeout(copiedTimer)
    }
    copiedTimer = setTimeout(() => {
      passwordCopied.value = false
    }, 1800)
  }
  catch {
    passwordCopied.value = false
  }
}

async function joinWifi() {
  const name = data.value?.wifiName?.trim() || ''
  const password = data.value?.wifiPassword?.trim() || ''
  if (!name || !password || !import.meta.client) {
    return
  }

  joinHint.value = ''
  await copyWifiPassword()

  const uri = wifiJoinUri(name, password)
  const android = /Android/i.test(navigator.userAgent)
  if (android && uri) {
    window.location.href = uri
    return
  }

  joinHint.value = 'Password copied. Open Wi‑Fi settings and paste it.'
}
</script>

<template>
  <div class="device-page min-h-screen bg-[#0f1a15] text-stone-100">
    <div class="device-glow pointer-events-none absolute inset-x-0 top-0 h-72 opacity-70" />

    <main class="relative mx-auto flex min-h-screen w-full max-w-lg flex-col items-center px-5 pb-10 pt-10 sm:px-6">
      <img
        src="/logo-on-dark.png?v=12"
        :alt="APP_NAME"
        class="h-24 w-auto object-contain sm:h-28"
        width="280"
        height="132"
      >
      <p class="mt-4 max-w-sm text-center text-base font-medium leading-6 text-emerald-100/90 sm:text-lg">
        Rent. Create. Explore.
      </p>

      <template v-if="!data">
        <header class="mt-8 w-full text-center">
          <h1 class="text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Device lookup
          </h1>
          <p class="mt-2 text-sm leading-6 text-stone-400 sm:text-base">
            Enter your active rental booking code to view the assigned bag and Wi‑Fi details.
          </p>
        </header>

        <section class="mt-8 w-full overflow-hidden rounded-2xl border border-emerald-400/15 bg-gradient-to-b from-white/[0.06] to-white/[0.02] shadow-[0_20px_50px_-28px_rgba(0,0,0,0.65)]">
          <div class="border-b border-white/10 px-5 py-5 sm:px-6">
            <h2 class="text-xl font-semibold tracking-tight text-white sm:text-2xl">
              Unlock with booking code
            </h2>
          </div>

          <form
            class="space-y-5 px-5 py-5 sm:px-6 sm:py-6"
            @submit.prevent="onUnlockSubmit"
          >
            <div class="space-y-2.5">
              <label
                for="lookup-rental-code"
                class="block text-sm font-medium text-stone-200"
              >
                Enter rental booking code
              </label>
              <div
                class="flex items-center rounded-xl border bg-[#0b1410]/80 transition-colors"
                :class="unlockError
                  ? 'border-red-400/50 ring-1 ring-red-400/30'
                  : 'border-white/12 focus-within:border-emerald-400/45 focus-within:ring-1 focus-within:ring-emerald-400/25'"
              >
                <span
                  class="shrink-0 select-none pl-4 font-mono text-base tracking-[0.08em] text-white sm:text-lg"
                  aria-hidden="true"
                >{{ RENTAL_BOOKING_CODE_PREFIX }}</span>
                <input
                  id="lookup-rental-code"
                  :value="rentalCodeBody"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  :placeholder="bookingCodePlaceholder"
                  :maxlength="RENTAL_BOOKING_CODE_BODY_MAX_LENGTH"
                  :disabled="unlocking"
                  :aria-label="`Rental booking code starting with ${RENTAL_BOOKING_CODE_PREFIX}`"
                  class="min-w-0 flex-1 rounded-xl border-0 bg-transparent py-3.5 pr-4 font-mono text-base tracking-[0.08em] text-white outline-none placeholder:text-stone-600 disabled:opacity-60 sm:text-lg"
                  @keydown="onRentalCodeKeydown"
                  @beforeinput="onRentalCodeBeforeInput"
                  @input="onRentalCodeInput"
                >
              </div>
              <p
                v-if="unlockError"
                class="text-sm leading-5 text-red-300"
                role="alert"
              >
                {{ unlockError }}
              </p>
            </div>

            <button
              type="submit"
              class="inline-flex w-full items-center justify-center rounded-xl bg-emerald-500 px-4 py-3.5 text-base font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="unlocking"
            >
              <span
                v-if="unlocking"
                class="mr-2 size-4 animate-spin rounded-full border-2 border-emerald-950/30 border-t-emerald-950"
                aria-hidden="true"
              />
              {{ unlocking ? 'Getting details' : 'Show device details' }}
            </button>
          </form>
        </section>

        <section
          v-if="currentAd"
          class="mt-6 w-full"
          aria-label="Promotions"
        >
          <div class="relative overflow-hidden">
            <Transition :name="slideDirection === 'left' ? 'promo-swipe-left' : 'promo-swipe-right'">
              <article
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
                      {{ currentAd.title || 'Announcement' }}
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
              :class="index === slideIndex ? 'w-5 bg-emerald-400' : 'w-2 bg-white/25 hover:bg-white/40'"
              :aria-label="`Show promotion ${index + 1}`"
              :aria-current="index === slideIndex ? 'true' : undefined"
              @click="goToSlide(index)"
            />
          </div>
        </section>

        <nav
          v-if="socialLinks.length"
          class="mt-6 flex flex-wrap items-center justify-center gap-3"
          aria-label="Social links"
        >
          <a
            v-for="link in socialLinks"
            :key="link.uuid"
            :href="link.url"
            :aria-label="link.label"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex size-11 items-center justify-center rounded-full border border-white/12 bg-white/[0.06] text-stone-200 transition hover:border-emerald-400/40 hover:bg-white/[0.1] hover:text-white"
          >
            <UIcon
              :name="socialButtonIconName(link.icon) || 'i-lucide-link'"
              class="size-5"
            />
          </a>
        </nav>
      </template>

      <template v-else>
        <div
          v-if="devices.length > 1"
          class="mt-6 flex w-full flex-wrap justify-center gap-2"
        >
          <button
            v-for="(device, index) in devices"
            :key="`${device.assetCode}-${index}`"
            type="button"
            class="rounded-full border px-3 py-1.5 text-sm transition"
            :class="index === selectedIndex
              ? 'border-emerald-400/50 bg-emerald-500/20 text-white'
              : 'border-white/12 bg-white/[0.04] text-stone-300 hover:border-white/25'"
            @click="selectedIndex = index"
          >
            {{ device.label }}
          </button>
        </div>

        <p
          v-if="greeting"
          class="mt-6 w-full text-center text-xl leading-8 tracking-normal text-stone-300 sm:mt-7 sm:text-2xl"
          :class="devices.length > 1 ? 'mt-4' : ''"
        >
          <template v-if="greeting.firstName">
            <span>{{ greeting.salutation }},</span>
            <span class="ml-1.5 font-semibold text-white">{{ greeting.firstName }}</span>
          </template>
          <span v-else>{{ greeting.salutation }}</span>
        </p>
        <header
          class="w-full text-center"
          :class="greeting || devices.length > 1 ? 'mt-3' : 'mt-6 sm:mt-8'"
        >
          <p class="text-sm text-emerald-100/90 sm:text-base">
            {{ data.productName }}
          </p>
          <h1 class="mt-1 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            {{ data.label }}
          </h1>
        </header>

        <section
          v-if="data.bagPin || data.wifiName || data.wifiPassword"
          class="mt-6 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-5 sm:mt-8 sm:px-6 sm:py-6"
        >
          <h2 class="text-center text-base font-semibold text-white sm:text-lg">
            Details
          </h2>
          <dl class="mt-4 divide-y divide-white/10 text-center">
            <div
              v-if="data.bagPin"
              class="flex flex-col items-center gap-1 py-4 first:pt-0 last:pb-0"
            >
              <dt class="text-xs font-medium uppercase tracking-[0.14em] text-stone-400">
                Bag Pin
              </dt>
              <dd class="font-mono text-3xl font-semibold tracking-[0.2em] text-white">
                {{ data.bagPin }}
              </dd>
            </div>
            <div
              v-if="data.wifiName"
              class="flex flex-col items-center gap-1 py-4 first:pt-0 last:pb-0"
            >
              <dt class="text-xs font-medium uppercase tracking-[0.14em] text-stone-400">
                Wi‑Fi Name
              </dt>
              <dd class="max-w-full break-all text-lg font-semibold text-white sm:text-xl">
                {{ data.wifiName }}
              </dd>
            </div>
            <div
              v-if="data.wifiPassword"
              class="flex flex-col items-center gap-1 py-4 first:pt-0 last:pb-0"
            >
              <dt class="text-xs font-medium uppercase tracking-[0.14em] text-stone-400">
                Wi‑Fi Password
              </dt>
              <dd class="flex max-w-full items-center justify-center gap-2">
                <span class="min-w-0 break-all font-mono text-lg font-semibold tracking-wide text-white sm:text-xl">
                  {{ data.wifiPassword }}
                </span>
                <button
                  type="button"
                  class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-stone-300 transition hover:bg-white/10 hover:text-white"
                  :aria-label="passwordCopied ? 'Wi‑Fi password copied' : 'Copy Wi‑Fi password'"
                  @click="copyWifiPassword"
                >
                  <UIcon
                    :name="passwordCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                    class="size-4"
                  />
                </button>
              </dd>
              <div
                v-if="data.wifiName"
                class="mt-3 w-full md:hidden"
              >
                <button
                  type="button"
                  class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-emerald-950 transition hover:bg-emerald-400"
                  @click="joinWifi"
                >
                  <UIcon
                    name="i-lucide-wifi"
                    class="size-4"
                  />
                  Join Wi‑Fi
                </button>
                <p
                  v-if="joinHint"
                  class="mt-2 text-center text-xs leading-5 text-stone-400"
                >
                  {{ joinHint }}
                </p>
              </div>
            </div>
          </dl>
        </section>

        <section class="mt-4 w-full rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-5 sm:mt-5 sm:px-6 sm:py-6">
          <h2 class="text-center text-base font-semibold text-white sm:text-lg">
            What’s in the bag
          </h2>
          <ul
            v-if="data.bagContents.length"
            class="mx-auto mt-4 max-w-xs space-y-2.5 text-sm leading-6 text-stone-100 sm:max-w-sm sm:text-base"
          >
            <li
              v-for="(item, index) in data.bagContents"
              :key="`${index}-${item}`"
              class="flex items-start justify-center gap-2.5 text-left"
            >
              <span class="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-300/90" />
              <span class="min-w-0 flex-1">{{ item }}</span>
            </li>
          </ul>
          <p
            v-else
            class="mt-3 text-center text-sm text-stone-400"
          >
            No bag contents listed for this unit.
          </p>
        </section>

        <section
          v-if="data.booking"
          class="mt-4 w-full rounded-2xl border border-amber-300/20 bg-amber-400/10 px-4 py-5 sm:mt-5 sm:px-6 sm:py-6"
        >
          <h2 class="text-center text-sm font-medium text-amber-100/80 sm:text-base">
            Return Date and Time
          </h2>
          <p class="mt-3 text-center text-2xl font-semibold tracking-tight text-amber-50 sm:text-3xl">
            {{ data.booking.returnAt
              ? formatBusinessDateTime(data.booking.returnAt)
              : formatBookingDate(data.booking.endsOn) }}
          </p>
        </section>

        <button
          type="button"
          class="mt-6 text-sm text-stone-400 underline-offset-2 hover:text-stone-200 hover:underline"
          @click="clearLookup"
        >
          Look up another booking
        </button>
      </template>

      <p class="mt-auto pt-12 text-center text-xs text-stone-500">
        © {{ copyrightYear }} {{ APP_NAME }}
      </p>
    </main>
  </div>
</template>

<style scoped>
.device-page {
  position: relative;
  overflow: hidden;
}

.device-glow {
  background:
    radial-gradient(ellipse 80% 50% at 50% -10%, rgba(52, 211, 153, 0.28), transparent 70%),
    radial-gradient(ellipse 60% 40% at 100% 20%, rgba(16, 185, 129, 0.12), transparent 60%);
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
</style>
