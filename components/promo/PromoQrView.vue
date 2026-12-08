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
const buttonRadius = computed(() => promoQrButtonRadius(props.promo.buttonShape))
const centered = computed(() => props.promo.textAlign === 'center')
const onCard = computed(() => palette.value.cardBackground !== 'transparent')
// The Poster style uses the photo as the page background, so it is not repeated inside the page.
const inlineImage = computed(() => props.promo.theme === 'poster' ? null : props.promo.imageUrl)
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
    return remainingLinks.value === 1 ? 'Open 1 more button to unlock' : `Open ${remainingLinks.value} more buttons to unlock`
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
}))

function socialStyle(linkColor: string | null | undefined) {
  const background = resolveSocialButtonColor(linkColor, props.promo.socialButtonColor)
  return {
    backgroundColor: background,
    color: socialButtonTextColor(background),
    borderRadius: buttonRadius.value,
    // Dark buttons need an outline to stay visible on a dark page.
    boxShadow: palette.value.dark ? '0 0 0 1px rgba(255, 255, 255, 0.28)' : undefined,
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
    class="w-full"
    :class="preview ? 'overflow-hidden rounded-2xl' : 'min-h-dvh'"
    :style="{ background: palette.pageBackground, color: palette.text }"
  >
    <div
      class="mx-auto flex w-full max-w-md flex-col px-4"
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
        >
      </div>

      <article
        class="mt-6 w-full overflow-hidden"
        :class="onCard ? 'rounded-[1.25rem] border' : ''"
        :style="{ backgroundColor: palette.cardBackground, borderColor: palette.cardBorder }"
      >
        <img
          v-if="inlineImage"
          :src="inlineImage"
          :alt="promo.headline"
          class="block h-auto w-full object-contain"
          :class="onCard ? '' : 'rounded-[1.25rem]'"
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
                name="i-lucide-circle-check"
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
              Voucher code · {{ voucherAmount }}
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
                class="promo-scratch-foil mt-3 flex min-h-14 items-center justify-center rounded-xl px-3 text-[13px] font-bold uppercase tracking-[0.2em]"
                aria-hidden="true"
              >
                ✦ Scratch to reveal ✦
              </div>
              <p
                v-if="preview"
                class="mt-3 text-[11px] leading-4"
                :style="{ color: palette.muted }"
              >
                Opens as a popup. People scratch it to see the code.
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
              class="promo-scratch-foil mt-3 flex min-h-14 items-center justify-center rounded-xl px-3 text-[13px] font-bold uppercase tracking-[0.2em]"
              aria-hidden="true"
            >
              ✦ Your voucher ✦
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
                  Follow us to unlock your voucher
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
                  class="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                  :style="buttonStyle"
                  :disabled="!canDraw"
                  @click="emit('draw')"
                >
                  <UIcon
                    :name="giveawayBusy ? 'i-lucide-loader-circle' : 'i-lucide-gift'"
                    class="size-4 shrink-0"
                    :class="giveawayBusy ? 'animate-spin' : ''"
                  />
                  {{ giveawayButtonLabel }}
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

    <template v-if="!preview && scratchMode && voucher">
      <UModal
        v-model:open="scratchOpen"
        :title="voucherRevealed ? 'Here is your voucher' : 'You got a voucher!'"
        :description="voucherRevealed
          ? 'Use this code at checkout when you book.'
          : 'Scratch the gold strip with your finger or mouse to reveal your voucher code.'"
        :fullscreen="false"
        :transition="false"
        :ui="{ content: modalContentFit('max-w-sm'), header: 'shrink-0 pr-12', body: 'overflow-x-hidden' }"
      >
        <template #body>
          <div class="text-center">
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

                <!-- Stub: what the coupon is worth. -->
                <div class="promo-coupon-stub relative overflow-hidden px-4 pt-5 pb-6">
                  <p class="relative flex items-center justify-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.24em] text-[#f3d374]/80">
                    <UIcon
                      name="i-lucide-ticket"
                      class="size-3.5 shrink-0"
                    />
                    {{ APP_NAME }} voucher
                  </p>
                  <p class="relative mt-2 text-[2.1rem] font-extrabold leading-none tracking-tight text-[#f6d77a]">
                    <!-- Only the words grow, so the pulse never widens the popup. -->
                    <span
                      class="inline-block"
                      :class="revealPlaying ? 'promo-reveal-amount' : ''"
                    >{{ voucherAmount }}</span>
                  </p>
                  <span
                    class="promo-coupon-shine"
                    aria-hidden="true"
                  />
                </div>

                <!-- Tear-off part: the code, under the scratch foil. -->
                <div class="promo-coupon-body relative px-4 pt-5 pb-4">
                  <p class="text-[10px] font-semibold uppercase tracking-[0.24em] text-[#7a6a3f]">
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
                        class="relative select-all break-all font-mono font-bold tracking-[0.12em] text-[#12201a]"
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
                        class="relative select-all break-all font-mono font-bold tracking-[0.12em] text-[#12201a]"
                        :class="voucherCodeSize"
                      >
                        {{ voucher.code }}
                      </p>
                      <p
                        class="relative mt-2 text-sm text-stone-500"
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
            <div
              v-if="voucherRevealed"
              class="mt-6 grid gap-2"
              :class="revealPlaying ? 'promo-reveal-rise' : ''"
              :style="revealPlaying ? { animationDelay: '1000ms' } : undefined"
            >
              <UButton
                color="neutral"
                size="lg"
                class="min-h-11 w-full justify-center rounded-full"
                :icon="voucherCopied ? 'i-lucide-check' : 'i-lucide-copy'"
                @click="copyVoucher"
              >
                {{ voucherCopied ? 'Code copied' : 'Copy code' }}
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                class="w-full justify-center"
                @click="scratchOpen = false"
              >
                Done
              </UButton>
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
/* Same gold foil as the scratch card, shown where the hidden code will appear. */
.promo-scratch-foil {
  background: linear-gradient(120deg, #f7e3a1 0%, #e3ad3a 28%, #fff4c8 50%, #d79f2c 72%, #f3d374 100%);
  color: #5b3d05;
}

/*
 * Coupon in the scratch popup: a green stub on top of a cream tear-off part,
 * a half circle bitten out of each side where they meet, and a dashed tear line between them.
 * It swings down into place when the popup opens, and a glint keeps crossing the stub.
 */
.promo-coupon-enter {
  --promo-coupon-notch: 0.75rem;
  filter: drop-shadow(0 1px 1px rgb(18 32 26 / 14%)) drop-shadow(0 12px 20px rgb(18 32 26 / 16%));
  transform-origin: 50% 0;
  animation: promo-coupon-enter 760ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.promo-coupon-stub {
  border-radius: 1rem 1rem 0 0;
  background:
    radial-gradient(120% 90% at 0% 0%, rgb(243 211 116 / 22%) 0%, transparent 55%),
    linear-gradient(160deg, #1d3a2e 0%, #12201a 70%);
  /* Each half of the mask cuts a quarter circle out of its own bottom corner. */
  -webkit-mask:
    radial-gradient(circle at 0 100%, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 100%, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) right / 51% 100% no-repeat;
  mask:
    radial-gradient(circle at 0 100%, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 100%, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) right / 51% 100% no-repeat;
}

.promo-coupon-body {
  border-radius: 0 0 1rem 1rem;
  background-color: #fdf7e7;
  -webkit-mask:
    radial-gradient(circle at 0 0, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 0, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) right / 51% 100% no-repeat;
  mask:
    radial-gradient(circle at 0 0, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) left / 51% 100% no-repeat,
    radial-gradient(circle at 100% 0, transparent calc(var(--promo-coupon-notch) - 0.5px), #000 var(--promo-coupon-notch)) right / 51% 100% no-repeat;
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
  border-color: #e3c877;
  background-color: #ffffff;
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

@keyframes promo-reveal-amount {
  0% {
    transform: scale(1);
    color: #f6d77a;
    text-shadow: 0 0 0 rgb(246 215 122 / 0%);
  }
  35% {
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
