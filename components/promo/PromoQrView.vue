<script setup lang="ts">
import type { PublicPromoQr } from '~/types/promo-qr'
import type { PublicSocialAdVoucher } from '~/types/social-link'
import type { PromoGiveawayStatus } from '~/composables/usePromoGiveaway'
import { APP_NAME } from '~/utils/constants'
import ScratchCard from '~/components/ScratchCard.vue'
import { modalContentFit } from '~/utils/modal-ui'
import {
  PROMO_QR_SCRATCHED_STORAGE_KEY,
  isPromoQrInternalUrl,
  promoQrButtonRadius,
  promoQrPalette,
  promoQrScratchedToken,
} from '~/utils/promo-qr'
import { resolveSocialButtonColor, socialButtonIconName, socialButtonTextColor } from '~/utils/social-link'

const props = withDefaults(defineProps<{
  promo: PublicPromoQr
  /** Admin live preview: fits its box and its buttons do not leave the page. */
  preview?: boolean
  /** Random giveaway: the voucher the server gave this visitor, once there is one. */
  prize?: PublicSocialAdVoucher | null
  giveawayStatus?: PromoGiveawayStatus
  /** Why there is no voucher (nothing left to give, or the request failed). */
  giveawayMessage?: string
  /** "Follow us" buttons this visitor already opened. */
  openedLinkUuids?: string[]
}>(), {
  preview: false,
  prize: null,
  giveawayStatus: 'idle',
  giveawayMessage: '',
  openedLinkUuids: () => [],
})

const emit = defineEmits<{
  /** The visitor tapped one of the required "follow us" buttons. */
  linkOpened: [uuid: string]
  /** The visitor asked for their giveaway voucher. */
  draw: []
}>()

const palette = computed(() => promoQrPalette(props.promo.theme, props.promo.accentColor, props.promo.imageUrl))
const look = computed(() => palette.value.look)
const buttonRadius = computed(() => promoQrButtonRadius(props.promo.buttonShape, look.value))
const centered = computed(() => props.promo.textAlign === 'center')
const onCard = computed(() => palette.value.cardBackground !== 'transparent')
const isChristmas = computed(() => look.value.skin === 'christmas')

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

/** Soft flakes for the Christmas page: positions and timing stay fixed so the fall loops smoothly. */
const christmasSnowflakes = seasonalParticles(48, 3)
const christmasSnowBack = christmasSnowflakes.filter(flake => flake.layer === 'back')
const christmasSnowFront = christmasSnowflakes.filter(flake => flake.layer === 'front')

// The Poster style uses the photo as the page background, so it is not repeated inside the page.
const inlineImage = computed(() => props.promo.theme === 'poster' ? null : props.promo.imageUrl)
const heroImageUrl = computed(() => props.promo.imageUrl || null)

// Live preview in admin keeps system fonts so Social Media is not blocked by Google Fonts.
// On the public page, fonts and the photo start early without blocking first paint.
useHead({
  link: computed(() => {
    const links: Array<Record<string, string>> = []
    if (!props.preview && look.value.fontUrl) {
      const href = look.value.fontUrl
      links.push(
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'preload', as: 'style', href },
        { rel: 'stylesheet', href, media: 'print', onload: 'this.media=\'all\'' },
      )
    }
    if (!props.preview && heroImageUrl.value) {
      links.push({ rel: 'preload', as: 'image', href: heroImageUrl.value })
    }
    return links
  }),
})
const internalButton = computed(() => isPromoQrInternalUrl(props.promo.buttonUrl))
const copyrightYear = new Date().getFullYear()

const voucherCopied = ref(false)

// One voucher for everyone comes with the page. A random giveaway voucher arrives later, from the server.
const voucher = computed(() => props.promo.giveaway ? props.prize : props.promo.voucher)
// Scratch mode: the voucher code hides under a scratch card that opens as a popup. A giveaway always scratches.
const scratchMode = computed(() => props.promo.giveaway
  ? true
  : props.promo.scratchVoucher && Boolean(props.promo.voucher))
const voucherRevealed = ref(!scratchMode.value)

// Random giveaway, before the voucher is drawn.
const requiredLinks = computed(() => props.promo.giveaway?.requiredLinks ?? [])
const remainingLinks = computed(() => requiredLinks.value.filter(link => !props.openedLinkUuids.includes(link.uuid)).length)
const giveawayBusy = computed(() => ['idle', 'checking', 'drawing'].includes(props.giveawayStatus))
const canDraw = computed(() => props.giveawayStatus === 'ready' && remainingLinks.value === 0)
const giveawayButtonLabel = computed(() => {
  if (props.giveawayStatus === 'drawing') {
    return 'Getting your voucher…'
  }
  if (giveawayBusy.value) {
    return 'Checking…'
  }
  if (remainingLinks.value > 0) {
    return remainingLinks.value === 1 ? 'Open 1 more button' : `Open ${remainingLinks.value} more buttons`
  }
  return 'Get my voucher'
})
// While the "follow us" buttons sit in the giveaway box, they are not repeated at the bottom.
const listedSocialLinks = computed(() => {
  if (!props.promo.giveaway || voucher.value) {
    return props.promo.socialLinks
  }
  const required = new Set(requiredLinks.value.map(link => link.uuid))
  return props.promo.socialLinks.filter(link => !required.has(link.uuid))
})

function onRequiredLinkClick(uuid: string) {
  if (!props.preview) {
    emit('linkOpened', uuid)
  }
}
const scratchOpen = ref(false)
const { canvas: confettiCanvas, celebrate } = useConfettiBurst()
const revealSound = useRevealSound()

// The "ta-da" is fetched while the scratch card is on screen, so it plays the moment the code shows.
watch(scratchOpen, (open) => {
  if (open && !voucherRevealed.value) {
    revealSound.prepare()
  }
})

// The reveal animation plays only when the code is uncovered just now, not when it was scratched earlier.
const REVEAL_ANIMATION_MS = 2600
const revealPlaying = ref(false)
let revealTimer: ReturnType<typeof setTimeout> | null = null
const voucherChars = computed(() => Array.from(voucher.value?.code ?? ''))
// Letters land one after another. Long codes go faster so the whole code is readable within a second.
const charStepMs = computed(() => Math.min(70, Math.round(700 / Math.max(voucherChars.value.length, 1))))
// Long codes get smaller letters so they stay on one line inside the coupon.
const voucherCodeSize = computed(() => {
  const length = voucherChars.value.length
  if (length > 18) {
    return 'text-lg'
  }
  return length > 15 ? 'text-xl' : 'text-2xl'
})

function scratchedToken() {
  return voucher.value ? promoQrScratchedToken(props.promo.code, voucher.value.uuid) : ''
}

function onVoucherScratched() {
  revealPlaying.value = true
  if (revealTimer) {
    clearTimeout(revealTimer)
  }
  revealTimer = setTimeout(() => {
    revealPlaying.value = false
  }, REVEAL_ANIMATION_MS)
  void celebrate()
  revealSound.play()
  // Remembered for this tab so a reload does not ask for a second scratch.
  try {
    sessionStorage.setItem(PROMO_QR_SCRATCHED_STORAGE_KEY, scratchedToken())
  }
  catch {
    // Private browsing can block storage; the code is already on screen.
  }
}

/** Shows the scratch popup for a hidden voucher, unless this tab already scratched it. */
function presentVoucher() {
  if (props.preview || !scratchMode.value || !voucher.value) {
    return
  }
  let scratchedBefore = false
  try {
    scratchedBefore = sessionStorage.getItem(PROMO_QR_SCRATCHED_STORAGE_KEY) === scratchedToken()
  }
  catch {
    scratchedBefore = false
  }
  if (scratchedBefore) {
    voucherRevealed.value = true
  }
  else {
    voucherRevealed.value = false
    scratchOpen.value = true
  }
}

onMounted(presentVoucher)

// A giveaway voucher arrives after the page is open (for example after coming back from Facebook).
watch(() => voucher.value?.uuid, (uuid, previous) => {
  if (uuid && uuid !== previous) {
    presentVoucher()
  }
})

onBeforeUnmount(() => {
  if (revealTimer) {
    clearTimeout(revealTimer)
  }
})

// The admin preview follows the switch as it is turned on and off.
watch(scratchMode, (value) => {
  if (props.preview) {
    voucherRevealed.value = !value
  }
})

const voucherAmount = computed(() => {
  const shown = voucher.value
  if (!shown) {
    return ''
  }
  return shown.discountType === 'percent'
    ? `${shown.discountValue}% OFF`
    : `₱${Number(shown.discountValue).toLocaleString('en-PH')} OFF`
})

const buttonStyle = computed(() => ({
  backgroundColor: palette.value.buttonBackground,
  color: palette.value.buttonText,
  borderRadius: buttonRadius.value,
  boxShadow: look.value.buttonShadow || undefined,
  backgroundImage: look.value.buttonImage || undefined,
}))

// Join Wi-Fi is a second, quieter button: an outline in the promotion's own colors.
const wifiButtonStyle = computed(() => ({
  borderColor: palette.value.surfaceBorder,
  borderRadius: buttonRadius.value,
  color: palette.value.text,
}))

/**
 * The scratch popup uses the same style as the page: colors, corners, fonts, and button look,
 * so claiming the voucher still matches Aesthetic, Pixel, Indie, Christmas, and the rest.
 */
const couponStyle = computed(() => {
  const colors = palette.value
  const shape = look.value
  const accent = colors.accent
  const stub = colors.dark
    ? `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${accent} 35%, transparent) 0%, transparent 55%), linear-gradient(160deg, color-mix(in srgb, ${accent} 55%, #0b1020) 0%, #0b1020 75%)`
    : `radial-gradient(120% 90% at 0% 0%, color-mix(in srgb, ${accent} 28%, transparent) 0%, transparent 55%), linear-gradient(160deg, color-mix(in srgb, ${accent} 45%, #1d3a2e) 0%, #12201a 70%)`
  const codeBg = colors.cardBackground === 'transparent' || colors.cardBackground.startsWith('rgba')
    ? (colors.dark ? '#1a1c2c' : '#ffffff')
    : colors.cardBackground
  return {
    'fontFamily': shape.fontFamily || undefined,
    '--promo-coupon-radius': shape.squareButtons ? '0' : '1rem',
    '--promo-coupon-shadow': shape.cardShadow !== 'none' ? shape.cardShadow : '0 1px 2px rgb(18 32 26 / 14%), 0 12px 24px -8px rgb(18 32 26 / 24%)',
    '--promo-coupon-stub-bg': stub,
    '--promo-coupon-stub-label': colorMixSoft(accent),
    '--promo-coupon-amount': '#f6d77a',
    '--promo-coupon-body-bg': colors.surface,
    '--promo-coupon-body-text': colors.muted,
    '--promo-coupon-code-bg': codeBg,
    '--promo-coupon-code-border': colors.surfaceBorder,
    '--promo-coupon-code-text': colors.dark ? '#ffffff' : colors.text,
    '--promo-coupon-name': colors.muted,
  } as Record<string, string | undefined>
})

function colorMixSoft(accent: string) {
  return `color-mix(in srgb, ${accent} 55%, #ffffff)`
}

const claimCopyStyle = computed(() => ({
  ...buttonStyle.value,
  width: '100%',
  minHeight: '2.75rem',
}))

const claimDoneStyle = computed(() => ({
  width: '100%',
  minHeight: '2.5rem',
  borderRadius: buttonRadius.value,
  color: palette.value.text,
  border: `1px solid ${palette.value.surfaceBorder}`,
  backgroundColor: 'transparent',
}))

function socialStyle(linkColor: string | null | undefined) {
  const background = resolveSocialButtonColor(linkColor, props.promo.socialButtonColor)
  return {
    backgroundColor: background,
    color: socialButtonTextColor(background),
    borderRadius: buttonRadius.value,
    backgroundImage: look.value.buttonImage || undefined,
    // Dark buttons need an outline to stay visible on a dark page.
    boxShadow: look.value.buttonShadow || (palette.value.dark ? '0 0 0 1px rgba(255, 255, 255, 0.28)' : undefined),
  }
}

async function copyVoucher() {
  const code = voucher.value?.code
  if (!code || !import.meta.client) {
    return
  }
  try {
    await navigator.clipboard.writeText(code)
    voucherCopied.value = true
    window.setTimeout(() => {
      voucherCopied.value = false
    }, 2000)
  }
  catch {
    voucherCopied.value = false
  }
}
</script>

<template>
  <div
    class="relative w-full"
    :class="[preview ? 'overflow-hidden rounded-2xl' : 'min-h-dvh', `promo-skin-${look.skin}`]"
    :style="{ background: palette.pageBackground, color: palette.text, fontFamily: look.fontFamily || undefined }"
  >
    <div
      v-if="isChristmas"
      class="promo-christmas-snow promo-christmas-snow-back pointer-events-none absolute inset-0 z-0 overflow-hidden"
      aria-hidden="true"
    >
      <span
        v-for="flake in christmasSnowBack"
        :key="flake.id"
        class="promo-christmas-flake absolute top-0 rounded-full bg-white"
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
    <div
      class="relative z-[1] mx-auto flex w-full max-w-md flex-col px-4"
      :class="[
        centered ? 'items-center text-center' : 'items-start text-left',
        preview ? 'py-6' : 'py-10 sm:py-14',
      ]"
    >
      <div :class="palette.dark ? 'rounded-2xl bg-white px-4 py-2' : ''">
        <img
          src="/logo.png?v=12"
          :alt="APP_NAME"
          class="w-auto object-contain"
          :class="preview ? 'h-12' : 'h-20 sm:h-24'"
          width="280"
          height="132"
          decoding="async"
          :fetchpriority="preview ? 'low' : 'high'"
        >
      </div>

      <article
        class="mt-6 w-full overflow-hidden"
        :class="onCard ? 'border' : ''"
        :style="{
          backgroundColor: palette.cardBackground,
          borderColor: palette.cardBorder,
          borderRadius: look.cardRadius,
          borderWidth: onCard ? look.cardBorderWidth : undefined,
          boxShadow: onCard ? look.cardShadow : undefined,
          backgroundImage: onCard && look.cardImage ? look.cardImage : undefined,
          backdropFilter: onCard && look.cardBlur ? look.cardBlur : undefined,
          WebkitBackdropFilter: onCard && look.cardBlur ? look.cardBlur : undefined,
        }"
      >
        <img
          v-if="inlineImage"
          :src="inlineImage"
          :alt="promo.headline"
          class="block h-auto w-full object-contain"
          :class="onCard ? '' : 'rounded-[1.25rem]'"
          decoding="async"
          :loading="preview ? 'lazy' : 'eager'"
          :fetchpriority="preview ? 'low' : 'high'"
        >

        <div :class="onCard ? 'px-5 py-6' : (inlineImage ? 'pt-6' : '')">
          <p
            v-if="promo.badge"
            class="inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em]"
            :style="{ backgroundColor: palette.badgeBackground, color: palette.badgeText }"
          >
            {{ promo.badge }}
          </p>

          <h1
            class="text-balance text-2xl font-semibold leading-tight tracking-tight sm:text-[1.75rem]"
            :class="promo.badge ? 'mt-3' : ''"
            :style="{ fontFamily: look.headingFamily || undefined }"
          >
            {{ promo.headline }}
          </h1>

          <p
            v-if="promo.message"
            class="mt-3 whitespace-pre-line text-sm leading-6 sm:text-base"
            :style="{ color: palette.muted }"
          >
            {{ promo.message }}
          </p>

          <ul
            v-if="promo.highlights.length"
            class="mt-5 inline-flex flex-col gap-2.5 text-left text-sm leading-5"
          >
            <li
              v-for="(line, index) in promo.highlights"
              :key="`${index}-${line}`"
              class="flex items-start gap-2.5"
            >
              <UIcon
                :name="look.highlightIcon"
                class="mt-0.5 size-4 shrink-0"
                :style="{ color: palette.accent }"
              />
              <span>{{ line }}</span>
            </li>
          </ul>

          <div
            v-if="voucher"
            class="mt-6 rounded-xl border border-dashed px-4 py-4 text-center"
            :style="{ backgroundColor: palette.surface, borderColor: palette.surfaceBorder }"
          >
            <p
              class="text-[10px] font-semibold uppercase tracking-[0.24em]"
              :style="{ color: palette.muted }"
            >
              <!-- The discount is part of the surprise: it shows with the code, not before. -->
              Voucher code<template v-if="voucherRevealed">
                · {{ voucherAmount }}
              </template>
            </p>
            <template v-if="voucherRevealed">
              <p class="mt-2 break-all font-mono text-[1.55rem] font-bold leading-none tracking-[0.12em]">
                {{ voucher.code }}
              </p>
              <p
                class="mt-2 text-sm"
                :style="{ color: palette.muted }"
              >
                {{ voucher.name }}
              </p>
              <button
                type="button"
                class="mt-3 inline-flex min-h-10 items-center justify-center gap-2 border px-4 text-sm font-medium transition hover:opacity-80"
                :style="{ borderColor: palette.surfaceBorder, borderRadius: buttonRadius, color: palette.text }"
                @click="copyVoucher"
              >
                <UIcon
                  :name="voucherCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                  class="size-4"
                />
                {{ voucherCopied ? 'Code copied' : 'Copy code' }}
              </button>
              <p
                class="mt-3 text-[11px] leading-4"
                :style="{ color: palette.muted }"
              >
                Use this code at checkout when you book.
              </p>
            </template>
            <template v-else>
              <div
                v-if="promo.voucherLogoUrl"
                class="mt-3 flex max-h-28 items-center justify-center"
              >
                <img
                  :src="promo.voucherLogoUrl"
                  alt=""
                  class="max-h-28 w-full object-contain"
                  decoding="async"
                  loading="lazy"
                >
              </div>
              <p
                v-else-if="promo.voucherLabel"
                class="mt-3 text-center text-sm font-semibold"
              >
                {{ promo.voucherLabel }}
              </p>
              <div
                class="promo-scratch-foil mt-3 flex min-h-14 items-center justify-center gap-2 rounded-xl px-3 py-3"
                aria-hidden="true"
              >
                <span class="shrink-0 text-sm leading-none sm:text-base">✦</span>
                <span class="min-w-0 text-center text-xs font-bold uppercase leading-snug tracking-wide sm:text-sm sm:tracking-[0.14em]">
                  Your voucher code
                </span>
                <span class="shrink-0 text-sm leading-none sm:text-base">✦</span>
              </div>
              <p
                v-if="preview"
                class="mt-3 text-[11px] leading-4"
                :style="{ color: palette.muted }"
              >
                Opens a popup where people scratch to see the code.
              </p>
              <button
                v-else
                type="button"
                class="mt-3 inline-flex min-h-10 items-center justify-center gap-2 border px-4 text-sm font-medium transition hover:opacity-80"
                :style="{ borderColor: palette.surfaceBorder, borderRadius: buttonRadius, color: palette.text }"
                @click="scratchOpen = true"
              >
                <UIcon
                  name="i-lucide-gift"
                  class="size-4"
                />
                Reveal my voucher
              </button>
            </template>
          </div>

          <!-- Random giveaway, before this visitor has a voucher. The voucher itself is never in the page. -->
          <div
            v-else-if="promo.giveaway"
            class="mt-6 rounded-xl border border-dashed px-4 py-4 text-center"
            :style="{ backgroundColor: palette.surface, borderColor: palette.surfaceBorder }"
          >
            <p
              class="text-[10px] font-semibold uppercase tracking-[0.24em]"
              :style="{ color: palette.muted }"
            >
              Surprise voucher
            </p>
            <div
              v-if="promo.voucherLogoUrl"
              class="mt-3 flex max-h-28 items-center justify-center"
            >
              <img
                :src="promo.voucherLogoUrl"
                alt=""
                class="max-h-28 w-full object-contain"
                decoding="async"
                loading="lazy"
              >
            </div>
            <p
              v-else-if="promo.voucherLabel"
              class="mt-3 text-center text-sm font-semibold"
            >
              {{ promo.voucherLabel }}
            </p>
            <div
              class="promo-scratch-foil mt-3 flex min-h-14 items-center justify-center gap-2 rounded-xl px-3 py-3"
              aria-hidden="true"
            >
              <span class="shrink-0 text-sm leading-none sm:text-base">✦</span>
              <span class="min-w-0 text-center text-xs font-bold uppercase leading-snug tracking-wide sm:text-sm sm:tracking-[0.14em]">
                Your voucher code
              </span>
              <span class="shrink-0 text-sm leading-none sm:text-base">✦</span>
            </div>

            <p
              v-if="!preview && giveawayStatus === 'unavailable'"
              class="mt-3 text-sm leading-5"
            >
              {{ giveawayMessage }}
            </p>
            <template v-else>
              <template v-if="requiredLinks.length">
                <p class="mt-4 text-sm font-semibold">
                  Follow us to get your voucher
                </p>
                <p
                  class="mt-1 text-[11px] leading-4"
                  :style="{ color: palette.muted }"
                >
                  Tap each button, follow us, then come back to this page.
                </p>
                <ul class="mt-3 flex flex-col gap-2">
                  <li
                    v-for="link in requiredLinks"
                    :key="link.uuid"
                  >
                    <component
                      :is="preview ? 'span' : 'a'"
                      :href="preview ? undefined : link.url"
                      :target="preview ? undefined : '_blank'"
                      :rel="preview ? undefined : 'noopener noreferrer'"
                      class="flex min-h-11 w-full items-center justify-center gap-2.5 px-4 py-2.5 text-center text-sm font-medium transition hover:opacity-90"
                      :style="socialStyle(link.buttonColor)"
                      @click="onRequiredLinkClick(link.uuid)"
                    >
                      <UIcon
                        v-if="socialButtonIconName(link.icon)"
                        :name="socialButtonIconName(link.icon)!"
                        class="size-4 shrink-0"
                      />
                      <span>{{ link.label }}</span>
                      <UIcon
                        v-if="openedLinkUuids.includes(link.uuid)"
                        name="i-lucide-circle-check"
                        class="size-4 shrink-0"
                        aria-label="Opened"
                      />
                    </component>
                  </li>
                </ul>
              </template>

              <template v-if="!preview">
                <p
                  v-if="giveawayMessage"
                  class="mt-3 text-sm leading-5"
                  role="alert"
                >
                  {{ giveawayMessage }}
                </p>
                <button
                  type="button"
                  class="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 px-3 py-2.5 text-center text-xs font-semibold leading-snug transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 sm:px-4 sm:text-sm"
                  :style="buttonStyle"
                  :disabled="!canDraw"
                  @click="emit('draw')"
                >
                  <UIcon
                    :name="giveawayBusy ? 'i-lucide-loader-circle' : 'i-lucide-gift'"
                    class="size-4 shrink-0"
                    :class="giveawayBusy ? 'animate-spin' : ''"
                  />
                  <span class="min-w-0 text-balance">{{ giveawayButtonLabel }}</span>
                </button>
              </template>
            </template>
          </div>

          <template v-if="promo.buttonLabel && promo.buttonUrl">
            <span
              v-if="preview"
              class="mt-6 inline-flex min-h-12 w-full items-center justify-center px-5 py-3 text-center text-sm font-semibold"
              :style="buttonStyle"
            >
              {{ promo.buttonLabel }}
            </span>
            <NuxtLink
              v-else-if="internalButton"
              :to="promo.buttonUrl"
              class="mt-6 inline-flex min-h-12 w-full items-center justify-center px-5 py-3 text-center text-sm font-semibold transition hover:opacity-90"
              :style="buttonStyle"
            >
              {{ promo.buttonLabel }}
            </NuxtLink>
            <a
              v-else
              :href="promo.buttonUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="mt-6 inline-flex min-h-12 w-full items-center justify-center px-5 py-3 text-center text-sm font-semibold transition hover:opacity-90"
              :style="buttonStyle"
            >
              {{ promo.buttonLabel }}
            </a>
          </template>

          <!-- Loaded only for promotions that have Wi-Fi set. -->
          <LazyPromoWifiJoin
            v-if="promo.wifi"
            :class="promo.buttonLabel && promo.buttonUrl ? 'mt-3' : 'mt-6'"
            :wifi="promo.wifi"
            :button-style="wifiButtonStyle"
            :preview="preview"
          />
        </div>
      </article>

      <ul
        v-if="listedSocialLinks.length"
        class="mt-6 flex w-full flex-col gap-3"
        aria-label="Follow us"
      >
        <li
          v-for="link in listedSocialLinks"
          :key="link.uuid"
        >
          <component
            :is="preview ? 'span' : 'a'"
            :href="preview ? undefined : link.url"
            :target="preview ? undefined : '_blank'"
            :rel="preview ? undefined : 'noopener noreferrer'"
            class="flex min-h-12 w-full items-center justify-center gap-2.5 px-5 py-3 text-center text-sm font-medium transition hover:opacity-90"
            :style="socialStyle(link.buttonColor)"
          >
            <UIcon
              v-if="socialButtonIconName(link.icon)"
              :name="socialButtonIconName(link.icon)!"
              class="size-4 shrink-0"
            />
            <span>{{ link.label }}</span>
          </component>
        </li>
      </ul>

      <p
        class="w-full text-center text-xs"
        :class="preview ? 'mt-6' : 'mt-12'"
        :style="{ color: palette.muted }"
      >
        © {{ copyrightYear }} {{ APP_NAME }}. All rights reserved.
      </p>
    </div>

    <div
      v-if="isChristmas"
      class="promo-christmas-snow promo-christmas-snow-front pointer-events-none absolute inset-0 z-20 overflow-hidden"
      aria-hidden="true"
    >
      <span
        v-for="flake in christmasSnowFront"
        :key="flake.id"
        class="promo-christmas-flake absolute top-0 rounded-full bg-white"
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
    <template v-if="!preview && scratchMode && voucher">
      <UModal
        v-model:open="scratchOpen"
        :title="voucherRevealed ? 'Here is your voucher' : 'You got a voucher!'"
        :description="voucherRevealed
          ? 'Use this code at checkout when you book.'
          : 'Scratch the gold strip with your finger or mouse to reveal your voucher code.'"
        :fullscreen="false"
        :transition="false"
        :ui="{
          content: `${modalContentFit('max-w-sm')} flex flex-col overflow-hidden`,
          // Keep the title on screen on phones: header stays put, only the coupon scrolls.
          header: 'shrink-0 pr-12 pt-[max(0.75rem,env(safe-area-inset-top))]',
          body: 'min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain',
          title: 'text-pretty text-base leading-snug sm:text-lg',
          description: 'text-pretty text-sm',
        }"
      >
        <template #body>
          <!-- Skin class travels with the teleported popup so Pixel, Indie, Y2K and the rest still style the claim. -->
          <div
            class="text-center"
            :class="`promo-skin-${look.skin}`"
            :style="couponStyle"
          >
            <!-- The coupon drops in when the popup opens. The pop after the scratch sits on its own
                 element, so ending it never replays the drop. -->
            <div class="promo-coupon-enter">
              <div
                class="relative"
                :class="revealPlaying ? 'promo-reveal-stage' : ''"
              >
                <template v-if="revealPlaying">
                  <span
                    class="promo-reveal-ring"
                    aria-hidden="true"
                  />
                  <span
                    class="promo-reveal-ring promo-reveal-ring--late"
                    aria-hidden="true"
                  />
                </template>

                <div class="promo-coupon">
                  <!-- Stub: what the coupon is worth. The discount stays a surprise until the code is revealed. -->
                  <div class="promo-coupon-stub relative overflow-hidden px-4 pt-5 pb-6">
                    <p class="promo-coupon-stub-label relative flex items-center justify-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.24em]">
                      <UIcon
                        name="i-lucide-ticket"
                        class="size-3.5 shrink-0"
                      />
                      {{ APP_NAME }} voucher
                    </p>
                    <p class="promo-coupon-amount relative mt-2 text-[2.1rem] font-extrabold leading-none tracking-tight">
                      <!-- Only the words grow, so the pop never widens the popup. -->
                      <span
                        v-if="voucherRevealed"
                        class="inline-block"
                        :class="revealPlaying ? 'promo-reveal-amount' : ''"
                      >{{ voucherAmount }}</span>
                      <span
                        v-else
                        class="inline-block tracking-[0.18em]"
                        aria-label="Your discount is hidden until you scratch"
                      >? ? ?</span>
                    </p>
                    <span
                      class="promo-coupon-shine"
                      aria-hidden="true"
                    />
                  </div>

                  <!-- Tear-off part: the code, under the scratch foil. -->
                  <div class="promo-coupon-body relative px-4 pt-5 pb-4">
                    <span
                      class="promo-coupon-notch promo-coupon-notch--left"
                      aria-hidden="true"
                    />
                    <span
                      class="promo-coupon-notch promo-coupon-notch--right"
                      aria-hidden="true"
                    />
                    <p class="promo-coupon-body-label text-[10px] font-semibold uppercase tracking-[0.24em]">
                      {{ voucherRevealed ? 'Your voucher code' : 'Your code is under the gold strip' }}
                    </p>
                    <ScratchCard
                      v-model:revealed="voucherRevealed"
                      class="relative mt-2.5"
                      hint="Scratch here"
                      @scratched="onVoucherScratched"
                    >
                      <div
                        class="promo-coupon-code relative flex min-h-24 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-3 py-4"
                        :class="revealPlaying ? 'promo-reveal-box' : ''"
                      >
                        <span
                          v-if="revealPlaying"
                          class="promo-reveal-burst"
                          aria-hidden="true"
                        />
                        <p
                          v-if="revealPlaying"
                          class="promo-coupon-code-text relative select-all break-all font-mono font-bold tracking-[0.12em]"
                          :class="voucherCodeSize"
                        >
                          <span
                            v-for="(char, index) in voucherChars"
                            :key="index"
                            class="promo-reveal-char"
                            :style="{ animationDelay: `${160 + index * charStepMs}ms` }"
                          >{{ char }}</span>
                        </p>
                        <p
                          v-else
                          class="promo-coupon-code-text relative select-all break-all font-mono font-bold tracking-[0.12em]"
                          :class="voucherCodeSize"
                        >
                          {{ voucher.code }}
                        </p>
                        <p
                          class="promo-coupon-name relative mt-2 text-sm"
                          :class="revealPlaying ? 'promo-reveal-rise' : ''"
                          :style="revealPlaying ? { animationDelay: '820ms' } : undefined"
                        >
                          {{ voucher.name }}
                        </p>
                        <span
                          v-if="revealPlaying"
                          class="promo-reveal-sweep"
                          aria-hidden="true"
                        />
                      </div>
                    </ScratchCard>
                  </div>
                </div>
              </div>
            </div>
            <div
              v-if="voucherRevealed"
              class="mt-6 grid gap-2"
              :class="revealPlaying ? 'promo-reveal-rise' : ''"
              :style="revealPlaying ? { animationDelay: '1000ms' } : undefined"
            >
              <button
                type="button"
                class="inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold transition hover:opacity-90"
                :style="claimCopyStyle"
                @click="copyVoucher"
              >
                <UIcon
                  :name="voucherCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                  class="size-4"
                />
                {{ voucherCopied ? 'Code copied' : 'Copy code' }}
              </button>
              <button
                type="button"
                class="inline-flex items-center justify-center px-5 text-sm font-medium transition hover:opacity-80"
                :style="claimDoneStyle"
                @click="scratchOpen = false"
              >
                Done
              </button>
            </div>
          </div>
        </template>
      </UModal>
      <ClientOnly>
        <Teleport to="body">
          <canvas
            ref="confettiCanvas"
            class="pointer-events-none fixed inset-0 z-[80] h-dvh w-full"
            aria-hidden="true"
          />
        </Teleport>
      </ClientOnly>
    </template>
  </div>
</template>

<style scoped>
/* Pixel: the pixel font is wide, so every size on the page steps down to stay readable. */
.promo-skin-pixel h1 {
  font-size: 1.05rem;
  line-height: 1.7;
  letter-spacing: 0;
  font-weight: 400;
}

.promo-skin-pixel :where(p, li, span, a, button) {
  font-size: 0.64rem;
  line-height: 1.9;
  letter-spacing: 0;
  font-weight: 400;
}

/* Y2K: a card with a chrome-pink-to-cyan edge, a tech headline, and glossy buttons. */
.promo-skin-y2k h1 {
  font-size: 1.4rem;
  line-height: 1.3;
  letter-spacing: 0.01em;
  font-weight: 800;
}

.promo-skin-y2k article {
  border-color: transparent !important;
  background:
    linear-gradient(rgba(255, 255, 255, 0.84), rgba(255, 255, 255, 0.84)) padding-box,
    linear-gradient(135deg, #ff3fb4 0%, #7c5cff 50%, #22d3ee 100%) border-box !important;
}

/* Indie: a photocopied sheet pinned a little crooked, a strip of tape on top, and an ink-stamp badge. */
.promo-skin-indie h1 {
  font-size: 1.6rem;
  line-height: 1.2;
  letter-spacing: -0.01em;
  font-weight: 400;
}

.promo-skin-indie article {
  position: relative;
  transform: rotate(-0.7deg);
}

/* A short strip of masking tape, not a banner: soft torn ends, see-through yellow. */
.promo-skin-indie article::before {
  content: '';
  position: absolute;
  z-index: 1;
  top: 0.4rem;
  left: 50%;
  width: 4.75rem;
  height: 0.9rem;
  background:
    linear-gradient(90deg, rgba(255, 255, 255, 0.28) 0%, transparent 18%, transparent 82%, rgba(0, 0, 0, 0.06) 100%),
    rgba(236, 205, 120, 0.72);
  box-shadow: 0 1px 1px rgba(27, 27, 27, 0.18);
  transform: translateX(-50%) rotate(-1.5deg);
  clip-path: polygon(
    0 18%,
    3% 0,
    97% 4%,
    100% 22%,
    100% 78%,
    97% 100%,
    3% 96%,
    0 80%
  );
}

.promo-skin-indie article > div {
  padding-top: 1.85rem;
}

.promo-skin-indie p.inline-flex {
  border: 2px solid currentColor;
  border-radius: 0.125rem;
  transform: rotate(-2.5deg);
  letter-spacing: 0.18em;
}

.promo-skin-indie :is(a, button)[style*='box-shadow'] {
  border: 2px solid #1b1b1b;
}

.promo-skin-indie :is(a, button)[style*='box-shadow']:active {
  transform: translate(3px, 3px);
  box-shadow: none !important;
}

/* Art: buttons sit on a flat shadow and press into it, like the card. */
.promo-skin-art h1 {
  font-size: 1.6rem;
  line-height: 1.25;
  letter-spacing: 0.01em;
  font-weight: 400;
}

.promo-skin-art :is(a, button)[style*='box-shadow']:active {
  transform: translate(3px, 3px);
  box-shadow: none !important;
}

.promo-skin-art :is(a, button)[style*='box-shadow'] {
  border: 2px solid #161616;
}

/* Christmas: falling snow, a red and white candy-cane edge, and a festive headline. */
.promo-skin-christmas h1 {
  font-size: 1.85rem;
  line-height: 1.15;
  font-weight: 700;
}

.promo-skin-christmas article {
  border-color: transparent !important;
  background:
    linear-gradient(#fffaf1, #fffaf1) padding-box,
    repeating-linear-gradient(45deg, #c1121f 0, #c1121f 12px, #ffffff 12px, #ffffff 24px) border-box !important;
}

.promo-skin-christmas article::before {
  content: '❄  ✦  ❄  ✦  ❄';
  display: block;
  padding-top: 0.9rem;
  text-align: center;
  font-size: 0.8rem;
  letter-spacing: 0.35em;
  color: #1b7f4b;
}

.promo-christmas-flake {
  transform: translate3d(0, -12vh, 0);
  animation-name: promo-christmas-fall;
  animation-timing-function: linear;
  animation-iteration-count: infinite;
  animation-fill-mode: both;
  will-change: transform;
  box-shadow: 0 0 6px rgba(255, 255, 255, 0.55);
}

.promo-christmas-snow-front .promo-christmas-flake {
  box-shadow: 0 0 10px rgba(255, 255, 255, 0.75);
  filter: blur(0.15px);
}

@keyframes promo-christmas-fall {
  0% {
    transform: translate3d(0, -12vh, 0);
  }
  100% {
    transform: translate3d(var(--flake-drift, 16px), 112vh, 0);
  }
}

/* Valentine: soft rose card, heart-only border, and a script headline. */
.promo-skin-valentine h1 {
  font-size: 2.35rem;
  line-height: 1.2;
  font-weight: 400;
}

.promo-skin-valentine article {
  border-color: transparent !important;
  border-width: 1.1rem !important;
  background:
    linear-gradient(rgba(255, 255, 255, 0.92), rgba(255, 255, 255, 0.92)) padding-box,
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='22' height='22' viewBox='0 0 22 22'%3E%3Ctext x='11' y='16' text-anchor='middle' font-size='14' fill='%23e11d48'%3E%E2%99%A5%3C/text%3E%3C/svg%3E")
      border-box !important;
  background-repeat: no-repeat, repeat;
  background-clip: padding-box, border-box;
}

.promo-skin-valentine article::before {
  content: '♥  ♡  ♥  ♡  ♥';
  display: block;
  padding-top: 0.35rem;
  text-align: center;
  font-size: 0.8rem;
  letter-spacing: 0.35em;
  color: #e11d48;
}

.promo-skin-valentine .promo-coupon-stub {
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(255 228 230 / 35%) 0%, transparent 55%),
    linear-gradient(160deg, #e11d48 0%, #9f1239 70%) !important;
}

/* Easter: spring pastels and a dotted egg-like edge. */
.promo-skin-easter h1 {
  font-size: 1.7rem;
  line-height: 1.2;
  font-weight: 700;
  letter-spacing: 0.01em;
}

.promo-skin-easter article {
  border-color: transparent !important;
  background:
    linear-gradient(#fffef8, #fffef8) padding-box,
    repeating-linear-gradient(90deg, #86efac 0, #86efac 10px, #f9a8d4 10px, #f9a8d4 20px, #93c5fd 20px, #93c5fd 30px, #fde047 30px, #fde047 40px) border-box !important;
}

.promo-skin-easter article::before {
  content: '✦  Easter  ✦';
  display: block;
  padding-top: 0.85rem;
  text-align: center;
  font-size: 0.72rem;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: #7c3aed;
}

.promo-skin-easter .promo-coupon-stub {
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(253 224 71 / 28%) 0%, transparent 55%),
    linear-gradient(160deg, #34d399 0%, #059669 70%) !important;
}

/* Halloween: night card with a pumpkin-orange rim. */
.promo-skin-halloween h1 {
  font-size: 2rem;
  line-height: 1.15;
  font-weight: 400;
  letter-spacing: 0.02em;
  color: #fdba74;
}

.promo-skin-halloween article {
  border-color: #f97316 !important;
}

.promo-skin-halloween article::before {
  content: '🦇  BOO  🦇';
  display: block;
  padding-top: 0.85rem;
  text-align: center;
  font-size: 0.75rem;
  letter-spacing: 0.32em;
  color: #fdba74;
}

.promo-skin-halloween .promo-coupon-stub {
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(249 115 22 / 30%) 0%, transparent 55%),
    linear-gradient(160deg, #ea580c 0%, #7c2d12 70%) !important;
}

/* Summer: sunny beach card with a sky-blue rim. */
.promo-skin-summer h1 {
  font-size: 1.85rem;
  line-height: 1.15;
  font-weight: 700;
}

.promo-skin-summer article {
  border-color: #38bdf8 !important;
}

.promo-skin-summer article::before {
  content: '☀  Summer  ☀';
  display: block;
  padding-top: 0.85rem;
  text-align: center;
  font-size: 0.72rem;
  letter-spacing: 0.28em;
  text-transform: uppercase;
  color: #0284c7;
}

.promo-skin-summer .promo-coupon-stub {
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(253 224 71 / 35%) 0%, transparent 55%),
    linear-gradient(160deg, #0ea5e9 0%, #0369a1 70%) !important;
}

@media (prefers-reduced-motion: reduce) {
  .promo-christmas-snow {
    display: none;
  }
}

/* Claim popup follows each skin: square Pixel coupon, Y2K shine already on the buttons. */
.promo-skin-pixel .promo-coupon,
.promo-skin-pixel .promo-coupon-code,
.promo-skin-indie .promo-coupon,
.promo-skin-art .promo-coupon {
  border-radius: 0;
}

.promo-skin-pixel .promo-coupon-code,
.promo-skin-indie .promo-coupon-code,
.promo-skin-art .promo-coupon-code {
  border-radius: 0;
}

.promo-skin-indie .promo-coupon {
  transform: rotate(-0.6deg);
}

.promo-skin-y2k .promo-coupon {
  box-shadow: 0 0 0 4px rgba(255, 255, 255, 0.55), 0 18px 36px -14px rgba(255, 63, 180, 0.45);
}

.promo-skin-christmas .promo-coupon-stub {
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(243 211 116 / 22%) 0%, transparent 55%),
    linear-gradient(160deg, #1b7f4b 0%, #0f3d28 70%) !important;
}

/* Pixel buttons press down: they slide onto their shadow while held. */
.promo-skin-pixel :is(a, button)[style*='box-shadow']:active {
  transform: translate(4px, 4px);
  box-shadow: inset -4px -4px 0 rgba(0, 0, 0, 0.35), inset 4px 4px 0 rgba(255, 255, 255, 0.35) !important;
}

/* The voucher box and the Copy button keep a chunky pixel outline. */
.promo-skin-pixel [class*='border-dashed'] {
  border-style: solid;
  border-width: 4px;
}

.promo-skin-pixel button.border {
  border-width: 3px;
}

/* Everything on a pixel page has square corners, the badge and the voucher box included. */
.promo-skin-pixel [class*='rounded'] {
  border-radius: 0 !important;
}

.promo-skin-pixel .font-mono {
  font-size: 0.9rem;
  letter-spacing: 0.04em;
}

/* Gold ticket teaser on the page (the real scratch foil is only inside the claim popup). */
.promo-scratch-foil {
  background: linear-gradient(120deg, #f7e3a1 0%, #e3ad3a 28%, #fff4c8 50%, #d79f2c 72%, #f3d374 100%);
  color: #5b3d05;
}

/*
 * Coupon in the scratch popup: a green stub on top of a cream tear-off part,
 * a half circle bitten out of each side where they meet, and a dashed tear line between them.
 * It swings down into place when the popup opens, and a glint keeps crossing the stub.
 *
 * Kept cheap to draw on purpose. The scratch foil sits inside it and changes with every finger
 * movement, so a shadow filter or a cut-out mask here would be redone on each one and make
 * scratching stutter on phones. The shadow is a plain box shadow and the notches are plain circles.
 */
.promo-coupon-enter {
  transform-origin: 50% 0;
  animation: promo-coupon-enter 760ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.promo-coupon {
  --promo-coupon-notch: 0.75rem;
  position: relative;
  overflow: hidden;
  border-radius: var(--promo-coupon-radius, 1rem);
  box-shadow: var(--promo-coupon-shadow, 0 1px 2px rgb(18 32 26 / 14%), 0 12px 24px -8px rgb(18 32 26 / 24%));
}

.promo-coupon-stub {
  background: var(
    --promo-coupon-stub-bg,
    radial-gradient(120% 90% at 0% 0%, rgb(243 211 116 / 22%) 0%, transparent 55%),
    linear-gradient(160deg, #1d3a2e 0%, #12201a 70%)
  );
}

.promo-coupon-stub-label {
  color: var(--promo-coupon-stub-label, rgb(243 211 116 / 80%));
}

.promo-coupon-amount {
  color: var(--promo-coupon-amount, #f6d77a);
  font-family: inherit;
}

.promo-coupon-body {
  background-color: var(--promo-coupon-body-bg, #fdf7e7);
}

.promo-coupon-body-label {
  color: var(--promo-coupon-body-text, #7a6a3f);
}

.promo-coupon-code-text {
  color: var(--promo-coupon-code-text, #12201a);
}

.promo-coupon-name {
  color: var(--promo-coupon-name, #78716c);
}

/* A circle in the popup's own color, centered where the stub meets the tear-off part. Only its inner half shows. */
.promo-coupon-notch {
  position: absolute;
  top: calc(var(--promo-coupon-notch) * -1);
  width: calc(var(--promo-coupon-notch) * 2);
  height: calc(var(--promo-coupon-notch) * 2);
  border-radius: 9999px;
  background-color: var(--promo-coupon-notch-bg, var(--ui-bg, #ffffff));
  box-shadow: inset 0 1px 2px rgb(18 32 26 / 18%);
}

.promo-coupon-notch--left {
  left: calc(var(--promo-coupon-notch) * -1);
}

.promo-coupon-notch--right {
  right: calc(var(--promo-coupon-notch) * -1);
}

/* The tear line, running from one notch to the other. */
.promo-coupon-body::before {
  content: '';
  position: absolute;
  top: 0;
  right: calc(var(--promo-coupon-notch) + 0.375rem);
  left: calc(var(--promo-coupon-notch) + 0.375rem);
  border-top: 2px dashed rgb(18 32 26 / 32%);
}

.promo-coupon-code {
  border-color: var(--promo-coupon-code-border, #e3c877);
  background-color: var(--promo-coupon-code-bg, #ffffff);
  border-radius: var(--promo-coupon-radius, 0.75rem);
}

.promo-coupon-shine {
  position: absolute;
  top: -30%;
  bottom: -30%;
  left: 0;
  width: 34%;
  pointer-events: none;
  background: linear-gradient(100deg, transparent 0%, rgb(255 255 255 / 32%) 50%, transparent 100%);
  transform: translateX(-160%) skewX(-18deg);
  animation: promo-coupon-shine 3600ms ease-in-out 800ms infinite;
}

@keyframes promo-coupon-enter {
  0% {
    opacity: 0;
    transform: translateY(-34px) rotate(-5deg) scale(0.84);
  }
  /* The overshoot stays inside the popup's padding, so no scrollbar flashes. */
  50% {
    opacity: 1;
    transform: translateY(2px) rotate(1.2deg) scale(1.015);
  }
  76% {
    transform: translateY(-2px) rotate(-0.5deg) scale(0.995);
  }
  100% {
    opacity: 1;
    transform: none;
  }
}

@keyframes promo-coupon-shine {
  0% {
    transform: translateX(-160%) skewX(-18deg);
  }
  38%,
  100% {
    transform: translateX(460%) skewX(-18deg);
  }
}

/*
 * Voucher reveal, played once right after the scratch:
 * the coupon pops and throws two gold rings, rays spin out behind the code,
 * the letters drop into focus one by one, a glint crosses the code, then the buttons rise in.
 */
.promo-reveal-stage {
  animation: promo-reveal-pop 780ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.promo-reveal-ring {
  position: absolute;
  inset: 0;
  border-radius: 1rem;
  pointer-events: none;
  animation: promo-reveal-ring 1100ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

.promo-reveal-ring--late {
  animation-delay: 240ms;
}

.promo-reveal-box {
  animation: promo-reveal-flash 1600ms ease-out both;
}

.promo-reveal-burst {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 150%;
  aspect-ratio: 1;
  pointer-events: none;
  background: repeating-conic-gradient(from 0deg, rgba(227, 173, 58, 0.5) 0deg 7deg, transparent 7deg 20deg);
  -webkit-mask-image: radial-gradient(circle, #000 6%, transparent 60%);
  mask-image: radial-gradient(circle, #000 6%, transparent 60%);
  animation: promo-reveal-burst 2000ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

.promo-reveal-char {
  display: inline-block;
  animation: promo-reveal-char 640ms cubic-bezier(0.22, 1, 0.36, 1) both;
  will-change: transform, filter, opacity;
}

.promo-reveal-sweep {
  position: absolute;
  top: -20%;
  bottom: -20%;
  left: 0;
  width: 42%;
  pointer-events: none;
  background: linear-gradient(100deg, transparent 0%, rgba(255, 255, 255, 0.95) 50%, transparent 100%);
  animation: promo-reveal-sweep 950ms cubic-bezier(0.45, 0, 0.2, 1) 460ms both;
}

.promo-reveal-amount {
  animation: promo-reveal-amount 900ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.promo-reveal-rise {
  animation: promo-reveal-rise 520ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes promo-reveal-pop {
  0% {
    transform: scale(0.93);
  }
  36% {
    transform: scale(1.06);
  }
  66% {
    transform: scale(0.99);
  }
  100% {
    transform: scale(1);
  }
}

@keyframes promo-reveal-ring {
  0% {
    opacity: 1;
    box-shadow: 0 0 0 0 rgba(227, 173, 58, 0.85), 0 0 26px 4px rgba(227, 173, 58, 0.6);
  }
  100% {
    opacity: 0;
    box-shadow: 0 0 0 20px rgba(227, 173, 58, 0), 0 0 46px 12px rgba(227, 173, 58, 0);
  }
}

@keyframes promo-reveal-flash {
  0% {
    background-color: #fff4c8;
    border-color: #e3ad3a;
  }
  40% {
    background-color: #fdf1cb;
    border-color: #d79f2c;
  }
  100% {
    background-color: #ffffff;
    border-color: #e3c877;
  }
}

@keyframes promo-reveal-burst {
  0% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.3) rotate(0deg);
  }
  16% {
    opacity: 1;
  }
  100% {
    opacity: 0;
    transform: translate(-50%, -50%) scale(1.3) rotate(85deg);
  }
}

@keyframes promo-reveal-char {
  0% {
    opacity: 0;
    transform: translateY(0.55em) scale(1.7);
    filter: blur(10px);
    color: #d79f2c;
    text-shadow: 0 0 18px rgba(227, 173, 58, 0.9);
  }
  55% {
    opacity: 1;
    transform: translateY(-0.06em) scale(1.06);
    filter: blur(0);
    color: #a8770f;
    text-shadow: 0 0 14px rgba(227, 173, 58, 0.7);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
    filter: blur(0);
    color: #12201a;
    text-shadow: 0 0 0 rgba(227, 173, 58, 0);
  }
}

@keyframes promo-reveal-sweep {
  0% {
    transform: translateX(-140%) skewX(-18deg);
  }
  100% {
    transform: translateX(360%) skewX(-18deg);
  }
}

/* The discount appears at this moment, so it pops in from nothing. */
@keyframes promo-reveal-amount {
  0% {
    opacity: 0;
    transform: scale(0.5);
    color: #f6d77a;
    text-shadow: 0 0 0 rgb(246 215 122 / 0%);
  }
  35% {
    opacity: 1;
    transform: scale(1.14);
    color: #fff4c8;
    text-shadow: 0 0 18px rgb(246 215 122 / 75%);
  }
  100% {
    transform: scale(1);
    color: #f6d77a;
    text-shadow: 0 0 0 rgb(246 215 122 / 0%);
  }
}

@keyframes promo-reveal-rise {
  0% {
    opacity: 0;
    transform: translateY(10px);
  }
  100% {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Reduced motion: the code simply appears. */
@media (prefers-reduced-motion: reduce) {
  .promo-coupon-enter,
  .promo-reveal-stage,
  .promo-reveal-box,
  .promo-reveal-char,
  .promo-reveal-amount,
  .promo-reveal-rise {
    animation: none !important;
  }

  .promo-coupon-shine,
  .promo-reveal-ring,
  .promo-reveal-burst,
  .promo-reveal-sweep {
    display: none;
  }
}
</style>
