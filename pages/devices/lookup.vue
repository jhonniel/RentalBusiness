<script setup lang="ts">
import type { PublicDeviceLookupAd, PublicDeviceLookupAdsResponse } from '~/types/device-lookup-ad'
import type { PublicDeviceLookupResponse, PublicDevicePage } from '~/types/registered-device'
import type { PublicSocialLink } from '~/types/social-link'
import { APP_NAME } from '~/utils/constants'
import { formatBookingDate, formatBusinessDateTime } from '~/utils/datetime'
import {
  DEFAULT_DEVICE_LOOKUP_ACCENT,
  DEFAULT_DEVICE_LOOKUP_THEME,
} from '~/utils/device-lookup-page'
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
import { promoQrPalette } from '~/utils/promo-qr'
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
  default: () => ({
    ads: [],
    theme: DEFAULT_DEVICE_LOOKUP_THEME,
    accentColor: DEFAULT_DEVICE_LOOKUP_ACCENT,
  }),
})
const activeAds = computed(() => (promoPage.value?.ads || []).filter(ad => ad.isActive && (ad.imageUrl || ad.title)))
const slideIndex = ref(0)
const slideDirection = ref<'left' | 'right'>('left')
const currentAd = computed(() => activeAds.value[slideIndex.value] || null)

const palette = computed(() => promoQrPalette(
  promoPage.value?.theme || DEFAULT_DEVICE_LOOKUP_THEME,
  promoPage.value?.accentColor || DEFAULT_DEVICE_LOOKUP_ACCENT,
))
const look = computed(() => palette.value.look)
const isChristmas = computed(() => look.value.skin === 'christmas')
const cardRadius = computed(() => look.value.cardRadius || '1rem')
const buttonRadius = computed(() => look.value.squareButtons ? '0' : '0.75rem')

type SeasonalParticle = {
  id: number
  layer: 'front' | 'back'
  left: string
  delay: string
  duration: string
  size: string
  opacity: number
  drift: string
}

function seasonalParticles(count: number, frontEvery: number): SeasonalParticle[] {
  return Array.from({ length: count }, (_, index) => {
    const front = index % frontEvery === 0
    return {
      id: index,
      layer: front ? 'front' as const : 'back' as const,
      left: `${((index * 37) + 5) % 100}%`,
      delay: `${-((index * 0.41) % 10)}s`,
      duration: `${6.5 + (index % 8) * (front ? 0.85 : 1.15)}s`,
      size: `${(front ? 0.42 : 0.26) + (index % 5) * (front ? 0.16 : 0.12)}rem`,
      opacity: (front ? 0.55 : 0.32) + (index % 4) * 0.1,
      drift: `${(index % 2 === 0 ? 1 : -1) * (10 + (index % 6) * (front ? 14 : 9))}px`,
    }
  })
}

const christmasSnowflakes = seasonalParticles(48, 3)
const christmasSnowBack = christmasSnowflakes.filter(flake => flake.layer === 'back')
const christmasSnowFront = christmasSnowflakes.filter(flake => flake.layer === 'front')

useHead({
  link: computed(() => {
    if (!look.value.fontUrl) {
      return []
    }
    const href = look.value.fontUrl
    return [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
      { rel: 'stylesheet', href },
    ]
  }),
})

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
  <div
    class="device-page relative min-h-screen overflow-hidden"
    :class="`device-skin-${look.skin}`"
    :style="{
      background: palette.pageBackground,
      color: palette.text,
      fontFamily: look.fontFamily || undefined,
    }"
  >
    <div
      v-if="isChristmas"
      class="device-christmas-snow device-christmas-snow-back pointer-events-none absolute inset-0 z-0 overflow-hidden"
      aria-hidden="true"
    >
      <span
        v-for="flake in christmasSnowBack"
        :key="`snow-back-${flake.id}`"
        class="device-christmas-flake absolute top-0 rounded-full bg-white"
        :style="{
          left: flake.left,
          width: flake.size,
          height: flake.size,
          opacity: flake.opacity,
          animationDelay: flake.delay,
          animationDuration: flake.duration,
          '--flake-drift': flake.drift,
        }"
      />
    </div>

    <main class="relative z-[1] mx-auto flex min-h-screen w-full max-w-lg flex-col items-center px-5 pb-10 pt-10 sm:px-6">
      <div :class="palette.dark ? 'rounded-2xl bg-white px-4 py-2' : ''">
        <img
          src="/logo.png?v=12"
          :alt="APP_NAME"
          class="h-24 w-auto object-contain sm:h-28"
          width="280"
          height="132"
        >
      </div>
      <p
        class="mt-4 max-w-sm text-center text-base font-medium leading-6 sm:text-lg"
        :style="{ color: palette.muted }"
      >
        Rent. Create. Explore.
      </p>

      <template v-if="!data">
        <header class="mt-8 w-full text-center">
          <h1
            class="text-3xl font-semibold tracking-tight sm:text-4xl"
            :style="{
              color: palette.text,
              fontFamily: look.headingFamily || undefined,
            }"
          >
            Device lookup
          </h1>
          <p
            class="mt-2 text-sm leading-6 sm:text-base"
            :style="{ color: palette.muted }"
          >
            Enter your active rental booking code to view the assigned bag and Wi‑Fi details.
          </p>
        </header>

        <section
          class="mt-8 w-full overflow-hidden border"
          :style="{
            borderRadius: cardRadius,
            borderColor: palette.surfaceBorder,
            borderWidth: look.cardBorderWidth,
            background: palette.surface,
            boxShadow: look.cardShadow !== 'none' ? look.cardShadow : undefined,
            backgroundImage: look.cardImage || undefined,
            backdropFilter: look.cardBlur || undefined,
            WebkitBackdropFilter: look.cardBlur || undefined,
          }"
        >
          <div
            class="border-b px-5 py-5 sm:px-6"
            :style="{ borderColor: palette.surfaceBorder }"
          >
            <h2
              class="text-xl font-semibold tracking-tight sm:text-2xl"
              :style="{ color: palette.text }"
            >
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
                class="block text-sm font-medium"
                :style="{ color: palette.text }"
              >
                Enter rental booking code
              </label>
              <div
                class="flex items-center rounded-xl border transition-colors"
                :class="unlockError ? 'ring-1 ring-red-400/40' : ''"
                :style="{
                  borderColor: unlockError ? '#f87171' : palette.surfaceBorder,
                  background: palette.dark ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.72)',
                  borderRadius: buttonRadius,
                }"
              >
                <span
                  class="shrink-0 select-none pl-4 font-mono text-base tracking-[0.08em] sm:text-lg"
                  :style="{ color: palette.text }"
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
                  class="min-w-0 flex-1 border-0 bg-transparent py-3.5 pr-4 font-mono text-base tracking-[0.08em] outline-none disabled:opacity-60 sm:text-lg"
                  :style="{
                    color: palette.text,
                    borderRadius: buttonRadius,
                  }"
                  @keydown="onRentalCodeKeydown"
                  @beforeinput="onRentalCodeBeforeInput"
                  @input="onRentalCodeInput"
                >
              </div>
              <p
                v-if="unlockError"
                class="text-sm leading-5 text-red-500"
                role="alert"
              >
                {{ unlockError }}
              </p>
            </div>

            <button
              type="submit"
              class="inline-flex w-full items-center justify-center px-4 py-3.5 text-base font-semibold transition disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="unlocking"
              :style="{
                background: palette.buttonBackground,
                color: palette.buttonText,
                borderRadius: buttonRadius,
                boxShadow: look.buttonShadow || undefined,
                backgroundImage: look.buttonImage || undefined,
              }"
            >
              <span
                v-if="unlocking"
                class="mr-2 size-4 animate-spin rounded-full border-2 border-current/30 border-t-current"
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
                class="relative w-full overflow-hidden"
                :style="{
                  borderRadius: cardRadius,
                  background: palette.cardBackground === 'transparent' ? palette.surface : palette.cardBackground,
                  border: `1px solid ${palette.cardBorder}`,
                  boxShadow: look.cardShadow !== 'none' ? look.cardShadow : undefined,
                }"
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
                    class="block h-auto w-full object-contain"
                    :style="{ background: palette.surface }"
                  >
                  <div
                    v-else
                    class="flex min-h-[9rem] w-full flex-col items-center justify-center px-6 py-8 text-center"
                    :style="{
                      background: palette.buttonBackground,
                      color: palette.buttonText,
                    }"
                  >
                    <p class="text-lg font-semibold tracking-tight">
                      {{ currentAd.title || 'Announcement' }}
                    </p>
                    <p
                      v-if="currentAd.subtitle"
                      class="mt-2 text-sm opacity-80"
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
                    class="text-sm font-semibold"
                    :style="{ color: palette.text }"
                  >
                    {{ currentAd.title }}
                  </p>
                  <p
                    v-if="currentAd.subtitle"
                    class="mt-1 text-sm"
                    :style="{ color: palette.muted }"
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
              :style="{
                width: index === slideIndex ? '1.25rem' : '0.5rem',
                background: index === slideIndex ? palette.accent : `${palette.muted}55`,
              }"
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
            class="inline-flex size-11 items-center justify-center border transition"
            :style="{
              borderRadius: look.squareButtons ? '0.5rem' : '9999px',
              borderColor: palette.surfaceBorder,
              background: palette.surface,
              color: palette.text,
            }"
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
            class="border px-3 py-1.5 text-sm transition"
            :style="{
              borderRadius: look.squareButtons ? '0.375rem' : '9999px',
              borderColor: index === selectedIndex ? palette.accent : palette.surfaceBorder,
              background: index === selectedIndex ? palette.badgeBackground : palette.surface,
              color: index === selectedIndex ? palette.badgeText : palette.text,
            }"
            @click="selectedIndex = index"
          >
            {{ device.label }}
          </button>
        </div>

        <p
          v-if="greeting"
          class="mt-6 w-full text-center text-xl leading-8 tracking-normal sm:mt-7 sm:text-2xl"
          :class="devices.length > 1 ? 'mt-4' : ''"
          :style="{ color: palette.muted }"
        >
          <template v-if="greeting.firstName">
            <span>{{ greeting.salutation }},</span>
            <span
              class="ml-1.5 font-semibold"
              :style="{ color: palette.text }"
            >{{ greeting.firstName }}</span>
          </template>
          <span v-else>{{ greeting.salutation }}</span>
        </p>
        <header
          class="w-full text-center"
          :class="greeting || devices.length > 1 ? 'mt-3' : 'mt-6 sm:mt-8'"
        >
          <p
            class="text-sm sm:text-base"
            :style="{ color: palette.muted }"
          >
            {{ data.productName }}
          </p>
          <h1
            class="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl"
            :style="{
              color: palette.text,
              fontFamily: look.headingFamily || undefined,
            }"
          >
            {{ data.label }}
          </h1>
        </header>

        <section
          v-if="data.bagPin || data.wifiName || data.wifiPassword"
          class="mt-6 w-full border px-4 py-5 sm:mt-8 sm:px-6 sm:py-6"
          :style="{
            borderRadius: cardRadius,
            borderColor: palette.surfaceBorder,
            borderWidth: look.cardBorderWidth,
            background: palette.surface,
            boxShadow: look.cardShadow !== 'none' ? look.cardShadow : undefined,
            backgroundImage: look.cardImage || undefined,
          }"
        >
          <h2
            class="text-center text-base font-semibold sm:text-lg"
            :style="{ color: palette.text }"
          >
            Details
          </h2>
          <dl
            class="mt-4 divide-y text-center"
            :style="{ borderColor: palette.surfaceBorder }"
          >
            <div
              v-if="data.bagPin"
              class="flex flex-col items-center gap-1 py-4 first:pt-0 last:pb-0"
              :style="{ borderColor: palette.surfaceBorder }"
            >
              <dt
                class="text-xs font-medium uppercase tracking-[0.14em]"
                :style="{ color: palette.muted }"
              >
                Bag Pin
              </dt>
              <dd
                class="font-mono text-3xl font-semibold tracking-[0.2em]"
                :style="{ color: palette.text }"
              >
                {{ data.bagPin }}
              </dd>
            </div>
            <div
              v-if="data.wifiName"
              class="flex flex-col items-center gap-1 border-t py-4 first:pt-0 last:pb-0"
              :style="{ borderColor: palette.surfaceBorder }"
            >
              <dt
                class="text-xs font-medium uppercase tracking-[0.14em]"
                :style="{ color: palette.muted }"
              >
                Wi‑Fi Name
              </dt>
              <dd
                class="max-w-full break-all text-lg font-semibold sm:text-xl"
                :style="{ color: palette.text }"
              >
                {{ data.wifiName }}
              </dd>
            </div>
            <div
              v-if="data.wifiPassword"
              class="flex flex-col items-center gap-1 border-t py-4 first:pt-0 last:pb-0"
              :style="{ borderColor: palette.surfaceBorder }"
            >
              <dt
                class="text-xs font-medium uppercase tracking-[0.14em]"
                :style="{ color: palette.muted }"
              >
                Wi‑Fi Password
              </dt>
              <dd class="flex max-w-full items-center justify-center gap-2">
                <span
                  class="min-w-0 break-all font-mono text-lg font-semibold tracking-wide sm:text-xl"
                  :style="{ color: palette.text }"
                >
                  {{ data.wifiPassword }}
                </span>
                <button
                  type="button"
                  class="inline-flex size-9 shrink-0 items-center justify-center transition"
                  :style="{
                    borderRadius: buttonRadius,
                    color: palette.muted,
                  }"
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
                  class="inline-flex w-full items-center justify-center gap-2 px-4 py-3 text-sm font-semibold transition"
                  :style="{
                    background: palette.buttonBackground,
                    color: palette.buttonText,
                    borderRadius: buttonRadius,
                    boxShadow: look.buttonShadow || undefined,
                    backgroundImage: look.buttonImage || undefined,
                  }"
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
                  class="mt-2 text-center text-xs leading-5"
                  :style="{ color: palette.muted }"
                >
                  {{ joinHint }}
                </p>
              </div>
            </div>
          </dl>
        </section>

        <section
          class="mt-4 w-full border px-4 py-5 sm:mt-5 sm:px-6 sm:py-6"
          :style="{
            borderRadius: cardRadius,
            borderColor: palette.surfaceBorder,
            borderWidth: look.cardBorderWidth,
            background: palette.surface,
            boxShadow: look.cardShadow !== 'none' ? look.cardShadow : undefined,
            backgroundImage: look.cardImage || undefined,
          }"
        >
          <h2
            class="text-center text-base font-semibold sm:text-lg"
            :style="{ color: palette.text }"
          >
            What’s in the bag
          </h2>
          <ul
            v-if="data.bagContents.length"
            class="mx-auto mt-4 max-w-xs space-y-2.5 text-sm leading-6 sm:max-w-sm sm:text-base"
            :style="{ color: palette.text }"
          >
            <li
              v-for="(item, index) in data.bagContents"
              :key="`${index}-${item}`"
              class="flex items-start justify-center gap-2.5 text-left"
            >
              <UIcon
                :name="look.highlightIcon"
                class="mt-0.5 size-4 shrink-0"
                :style="{ color: palette.accent }"
              />
              <span class="min-w-0 flex-1">{{ item }}</span>
            </li>
          </ul>
          <p
            v-else
            class="mt-3 text-center text-sm"
            :style="{ color: palette.muted }"
          >
            No bag contents listed for this unit.
          </p>
        </section>

        <section
          v-if="data.booking"
          class="mt-4 w-full border px-4 py-5 sm:mt-5 sm:px-6 sm:py-6"
          :style="{
            borderRadius: cardRadius,
            borderColor: `${palette.accent}55`,
            background: palette.badgeBackground,
          }"
        >
          <h2
            class="text-center text-sm font-medium sm:text-base"
            :style="{ color: palette.badgeText }"
          >
            Return Date and Time
          </h2>
          <p
            class="mt-3 text-center text-2xl font-semibold tracking-tight sm:text-3xl"
            :style="{ color: palette.text }"
          >
            {{ data.booking.returnAt
              ? formatBusinessDateTime(data.booking.returnAt)
              : formatBookingDate(data.booking.endsOn) }}
          </p>
        </section>

        <button
          type="button"
          class="mt-6 text-sm underline-offset-2 hover:underline"
          :style="{ color: palette.muted }"
          @click="clearLookup"
        >
          Look up another booking
        </button>
      </template>

      <p
        class="mt-auto pt-12 text-center text-xs"
        :style="{ color: palette.muted }"
      >
        © {{ copyrightYear }} {{ APP_NAME }}
      </p>
    </main>

    <div
      v-if="isChristmas"
      class="device-christmas-snow device-christmas-snow-front pointer-events-none absolute inset-0 z-20 overflow-hidden"
      aria-hidden="true"
    >
      <span
        v-for="flake in christmasSnowFront"
        :key="`snow-front-${flake.id}`"
        class="device-christmas-flake absolute top-0 rounded-full bg-white"
        :style="{
          left: flake.left,
          width: flake.size,
          height: flake.size,
          opacity: flake.opacity,
          animationDelay: flake.delay,
          animationDuration: flake.duration,
          '--flake-drift': flake.drift,
        }"
      />
    </div>
  </div>
</template>

<style scoped>
.device-christmas-flake {
  will-change: transform;
  animation-name: device-christmas-fall;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
}

.device-christmas-snow-front .device-christmas-flake {
  filter: drop-shadow(0 0 2px rgba(255, 255, 255, 0.35));
}

@keyframes device-christmas-fall {
  from {
    transform: translate3d(0, -10vh, 0);
  }
  to {
    transform: translate3d(var(--flake-drift, 12px), 110vh, 0);
  }
}

.device-skin-christmas h1 {
  letter-spacing: -0.02em;
}

.device-skin-valentine h1 {
  letter-spacing: -0.01em;
}

.device-skin-valentine section.border,
.device-skin-valentine article {
  border-color: transparent !important;
  border-width: 1.1rem !important;
  background:
    linear-gradient(rgba(255, 255, 255, 0.92), rgba(255, 255, 255, 0.92)) padding-box,
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'%3E%3Ctext x='11' y='16' text-anchor='middle' font-size='14' fill='%23e11d48'%3E%E2%99%A5%3C/text%3E%3C/svg%3E")
      border-box !important;
  background-repeat: no-repeat, repeat;
  background-clip: padding-box, border-box;
}

@media (prefers-reduced-motion: reduce) {
  .device-christmas-snow {
    display: none;
  }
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
