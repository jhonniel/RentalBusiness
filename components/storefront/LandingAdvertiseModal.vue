<script setup lang="ts">
import type { PublicLandingAdvertise, PublicLandingAdvertiseResponse } from '~/types/landing-advertise'
import {
  hasSeenLandingAdvertise,
  markLandingAdvertiseSeen,
} from '~/utils/landing-advertise'
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'

const SLIDE_MS = 480
const AUTOPLAY_MS = 4500

const open = ref(false)
const items = ref<PublicLandingAdvertise[]>([])
const index = ref(0)
const trackIndex = ref(0)
const sliding = ref(false)
const animateTrack = ref(true)
const hoveringPhotos = ref(false)
const reduceMotion = ref(false)
const jumping = ref(false)

const viewportEl = ref<HTMLElement | null>(null)
const trackEl = ref<HTMLElement | null>(null)
const slideWidth = ref(0)

let autoplayTimer: ReturnType<typeof setInterval> | null = null
let slideFallbackTimer: ReturnType<typeof setTimeout> | null = null
let jumpFrame = 0
let resizeObserver: ResizeObserver | null = null

const current = computed(() => items.value[index.value] ?? null)
const title = computed(() => current.value?.title?.trim() || 'Advertise')
const body = computed(() => current.value?.body?.trim() || '')
const linkUrl = computed(() => current.value?.linkUrl?.trim() || '')
const hasMany = computed(() => items.value.length > 1)
const currentImages = computed(() => {
  const images = current.value?.images?.filter(image => image.url) ?? []
  if (images.length) {
    return images
  }
  return current.value?.imageUrl
    ? [{ uuid: `${current.value.uuid}-cover`, url: current.value.imageUrl, sortOrder: 0 }]
    : []
})
const hasManyImages = computed(() => currentImages.value.length > 1)
const loopedImages = computed(() => {
  const images = currentImages.value
  if (images.length < 2) {
    return images
  }
  return [...images, ...images]
})
const trackStyle = computed(() => {
  const offset = slideWidth.value > 0
    ? trackIndex.value * slideWidth.value
    : trackIndex.value * 100
  const unit = slideWidth.value > 0 ? 'px' : '%'
  return {
    transform: `translate3d(-${offset}${unit}, 0, 0)`,
    transition: animateTrack.value && !reduceMotion.value && !jumping.value
      ? `transform ${SLIDE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
      : 'none',
  }
})
const slideStyle = computed(() => (
  slideWidth.value > 0
    ? { width: `${slideWidth.value}px`, minWidth: `${slideWidth.value}px` }
    : undefined
))
const imageListKey = computed(() => currentImages.value.map(image => image.uuid).join('|'))

function measureSlideWidth() {
  slideWidth.value = viewportEl.value?.clientWidth || 0
}

function bindViewport() {
  measureSlideWidth()
  resizeObserver?.disconnect()
  resizeObserver = null
  if (!viewportEl.value || typeof ResizeObserver === 'undefined') {
    return
  }
  resizeObserver = new ResizeObserver(() => {
    measureSlideWidth()
  })
  resizeObserver.observe(viewportEl.value)
}

function closeAdvertise() {
  open.value = false
  stopAutoplay()
  markLandingAdvertiseSeen()
}

function showPrevious() {
  if (!items.value.length) {
    return
  }
  index.value = (index.value - 1 + items.value.length) % items.value.length
}

function showNext() {
  if (!items.value.length) {
    return
  }
  index.value = (index.value + 1) % items.value.length
}

function cancelJump() {
  if (jumpFrame) {
    cancelAnimationFrame(jumpFrame)
    jumpFrame = 0
  }
  jumping.value = false
}

function resetTrack() {
  cancelJump()
  sliding.value = false
  animateTrack.value = false
  trackIndex.value = 0
  clearSlideFallback()
  measureSlideWidth()
  nextTick(() => {
    measureSlideWidth()
    jumpFrame = requestAnimationFrame(() => {
      jumpFrame = 0
      animateTrack.value = true
    })
  })
}

function clearSlideFallback() {
  if (slideFallbackTimer) {
    clearTimeout(slideFallbackTimer)
    slideFallbackTimer = null
  }
}

function jumpWithoutAnimation(nextIndex: number, after?: () => void) {
  jumping.value = true
  animateTrack.value = false
  trackIndex.value = nextIndex
  const el = trackEl.value
  if (el) {
    el.style.transition = 'none'
  }
  nextTick(() => {
    measureSlideWidth()
    const track = trackEl.value
    if (track) {
      void track.offsetWidth
    }
    jumpFrame = requestAnimationFrame(() => {
      jumpFrame = requestAnimationFrame(() => {
        jumpFrame = 0
        if (track) {
          track.style.transition = ''
        }
        jumping.value = false
        animateTrack.value = true
        sliding.value = false
        after?.()
      })
    })
  })
}

function settleTrack() {
  if (jumping.value) {
    return
  }
  const total = currentImages.value.length
  if (total < 2) {
    sliding.value = false
    return
  }
  if (trackIndex.value >= total) {
    jumpWithoutAnimation(trackIndex.value - total)
    return
  }
  if (trackIndex.value < 0) {
    jumpWithoutAnimation(trackIndex.value + total)
    return
  }
  sliding.value = false
}

function moveTrack(step: 1 | -1) {
  if (!hasManyImages.value || sliding.value || jumping.value) {
    return
  }
  measureSlideWidth()
  sliding.value = true
  animateTrack.value = !reduceMotion.value
  trackIndex.value += step
  clearSlideFallback()
  slideFallbackTimer = setTimeout(() => {
    settleTrack()
  }, reduceMotion.value ? 0 : SLIDE_MS + 40)
  startAutoplay()
}

function showPreviousImage() {
  if (!hasManyImages.value || sliding.value || jumping.value) {
    return
  }
  if (trackIndex.value <= 0) {
    jumpWithoutAnimation(currentImages.value.length, () => {
      moveTrack(-1)
    })
    return
  }
  moveTrack(-1)
}

function showNextImage() {
  moveTrack(1)
}

function onTrackTransitionEnd(event: TransitionEvent) {
  if (jumping.value || event.target !== event.currentTarget || event.propertyName !== 'transform') {
    return
  }
  clearSlideFallback()
  settleTrack()
}

function stopAutoplay() {
  if (autoplayTimer) {
    clearInterval(autoplayTimer)
    autoplayTimer = null
  }
}

function startAutoplay() {
  stopAutoplay()
  if (!open.value || !hasManyImages.value || hoveringPhotos.value || reduceMotion.value) {
    return
  }
  autoplayTimer = setInterval(() => {
    showNextImage()
  }, AUTOPLAY_MS)
}

function onPhotoPointerEnter() {
  hoveringPhotos.value = true
  stopAutoplay()
}

function onPhotoPointerLeave() {
  hoveringPhotos.value = false
  startAutoplay()
}

watch(index, () => {
  resetTrack()
  startAutoplay()
})

watch(imageListKey, () => {
  resetTrack()
  startAutoplay()
})

watch(viewportEl, async (el) => {
  if (!el) {
    resizeObserver?.disconnect()
    resizeObserver = null
    return
  }
  await nextTick()
  bindViewport()
  resetTrack()
})

watch(open, (value) => {
  if (value) {
    startAutoplay()
    return
  }
  stopAutoplay()
})

onMounted(async () => {
  reduceMotion.value = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  if (hasSeenLandingAdvertise()) {
    return
  }

  try {
    const next = await fetchPublicCached<PublicLandingAdvertiseResponse>('/api/advertise')
    const ads = (next.items ?? []).filter(item => item.isActive)
    if (!ads.length) {
      return
    }
    items.value = ads
    index.value = 0
    resetTrack()
    open.value = true
    markLandingAdvertiseSeen()
  }
  catch {
    // Landing stays usable if the advertise cannot load.
  }
})

onBeforeUnmount(() => {
  stopAutoplay()
  clearSlideFallback()
  cancelJump()
  resizeObserver?.disconnect()
  resizeObserver = null
})
</script>

<template>
  <UModal
    v-model:open="open"
    :title="title"
    :description="body || title"
    :fullscreen="false"
    :close="false"
    :ui="{
      overlay: 'bg-[#12201a]/50 backdrop-blur-[3px]',
      content: `${modalContentFit('max-w-[28rem]')} overflow-hidden bg-white p-0 shadow-[0_24px_60px_rgba(18,32,26,0.22)]`,
    }"
    @update:open="(value) => { if (!value) closeAdvertise() }"
  >
    <template #content>
      <div class="flex max-h-[calc(100dvh-1.5rem)] flex-col">
        <div class="relative shrink-0 border-b border-[#12201a]/8 bg-white">
          <button
            type="button"
            class="absolute right-3 top-3 z-10 flex size-9 items-center justify-center rounded-full bg-white text-[#12201a] shadow-sm ring-1 ring-[#12201a]/10 hover:bg-[#f4f6f5]"
            aria-label="Close advertise"
            @click="closeAdvertise"
          >
            <UIcon
              name="i-lucide-x"
              class="size-4"
            />
          </button>
          <div
            v-if="loopedImages.length"
            ref="viewportEl"
            class="relative overflow-hidden"
            @pointerenter="onPhotoPointerEnter"
            @pointerleave="onPhotoPointerLeave"
          >
            <div
              ref="trackEl"
              class="flex"
              :style="trackStyle"
              @transitionend="onTrackTransitionEnd"
            >
              <div
                v-for="(image, slide) in loopedImages"
                :key="`${image.uuid}-${slide}`"
                class="flex min-h-40 w-full shrink-0 grow-0 basis-full items-center justify-center px-5 py-6 sm:min-h-48 sm:px-6"
                :style="slideStyle"
              >
                <img
                  :src="image.url"
                  :alt="title"
                  class="max-h-[34dvh] w-full object-contain"
                >
              </div>
            </div>
            <div
              v-if="hasManyImages"
              class="absolute inset-x-3 bottom-3 z-[1] flex items-center justify-between"
            >
              <button
                type="button"
                class="flex size-8 items-center justify-center rounded-full bg-white/95 text-[#12201a] shadow-sm ring-1 ring-[#12201a]/10 hover:bg-white"
                aria-label="Previous advertise photo"
                @click="showPreviousImage"
              >
                <UIcon
                  name="i-lucide-chevron-left"
                  class="size-4"
                />
              </button>
              <button
                type="button"
                class="flex size-8 items-center justify-center rounded-full bg-white/95 text-[#12201a] shadow-sm ring-1 ring-[#12201a]/10 hover:bg-white"
                aria-label="Next advertise photo"
                @click="showNextImage"
              >
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4"
                />
              </button>
            </div>
          </div>
        </div>

        <div
          class="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
          aria-hidden="true"
        >
          <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5b6b64]">
            JRY Rentals
          </p>
          <p class="mt-2 text-xl font-semibold tracking-tight text-[#12201a]">
            {{ title }}
          </p>
          <p
            v-if="body"
            class="mt-3 whitespace-pre-line text-sm leading-6 text-[#3b4a44]"
          >
            {{ body }}
          </p>
        </div>

        <div
          class="flex shrink-0 items-center justify-between gap-3 border-t border-[#12201a]/8 px-5 py-4 sm:px-6"
          :class="MODAL_FOOTER_SAFE"
        >
          <div
            v-if="hasMany"
            class="flex items-center gap-2"
          >
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-chevron-left"
              aria-label="Previous advertise"
              class="rounded-full"
              @click="showPrevious"
            />
            <p class="min-w-12 text-center text-xs tabular-nums text-[#5b6b64]">
              {{ index + 1 }} / {{ items.length }}
            </p>
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-chevron-right"
              aria-label="Next advertise"
              class="rounded-full"
              @click="showNext"
            />
          </div>
          <div
            v-else
            class="hidden sm:block"
          />
          <div
            class="flex items-center gap-2"
            :class="hasMany ? '' : 'ml-auto w-full sm:w-auto'"
          >
            <UButton
              v-if="linkUrl"
              :to="linkUrl"
              target="_blank"
              rel="noopener noreferrer"
              color="neutral"
              size="lg"
              class="min-w-28 flex-1 justify-center rounded-full bg-[#12201a] px-5 text-white hover:bg-[#1b2d26] sm:flex-none"
              @click="closeAdvertise"
            >
              Read more
            </UButton>
            <UButton
              color="neutral"
              size="lg"
              :variant="linkUrl ? 'outline' : 'solid'"
              class="min-w-28 justify-center rounded-full px-5"
              :class="linkUrl
                ? 'flex-1 sm:flex-none'
                : 'w-full bg-[#12201a] text-white hover:bg-[#1b2d26] sm:w-auto'"
              @click="closeAdvertise"
            >
              Close
            </UButton>
          </div>
        </div>
      </div>
    </template>
  </UModal>
</template>
