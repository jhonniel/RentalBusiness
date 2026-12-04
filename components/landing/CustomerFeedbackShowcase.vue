<script setup lang="ts">
import FeedbackStarRating from '~/components/feedback/FeedbackStarRating.vue'
import type { PublicLandingFeedback, PublicLandingFeedbackList } from '~/types/feedback'

const DESKTOP_PAGE_SIZE = 4
const MOBILE_PAGE_SIZE = 1
const ROTATE_MS = 3200
const GAP_MS = 40
const DESKTOP_MQ = '(min-width: 640px)'

const { data } = await useFetch<PublicLandingFeedbackList>('/api/feedback/showcase', {
  fatal: false,
})

const items = computed(() => data.value?.items ?? [])
const layoutSeed = ref(0)
const busy = ref(false)
const isDesktop = ref(false)
const slotItems = ref<Array<PublicLandingFeedback | null>>([])
const leaveWaiters = new Map<number, () => void>()
const enterWaiters = new Map<number, () => void>()
let rotateTimer: ReturnType<typeof setInterval> | undefined
let stepTimer: ReturnType<typeof setTimeout> | undefined
let swapCursor = 0
let desktopMq: MediaQueryList | undefined

const pageSize = computed(() => (isDesktop.value ? DESKTOP_PAGE_SIZE : MOBILE_PAGE_SIZE))

function onDesktopMqChange(event: MediaQueryListEvent) {
  syncDesktop(event.matches)
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    stepTimer = setTimeout(resolve, ms)
  })
}

function shuffle<T>(list: T[]) {
  const next = [...list]
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const left = next[i]!
    next[i] = next[j]!
    next[j] = left
  }
  return next
}

function seedSlots() {
  const unique = new Map<string, PublicLandingFeedback>()
  for (const item of items.value) {
    if (!unique.has(item.uuid)) {
      unique.set(item.uuid, item)
    }
  }
  const size = Math.min(pageSize.value, unique.size)
  const pool = shuffle([...unique.values()]).slice(0, size)
  slotItems.value = Array.from({ length: pool.length }, (_, index) => pool[index] ?? null)
  swapCursor = 0
}

/** Never reuse a feedback that is already visible in another slot. */
function pickReplacement(slotIndex: number, currentUuid: string) {
  const othersShown = new Set(
    slotItems.value.flatMap((item, index) => {
      if (index === slotIndex || !item) {
        return []
      }
      return [item.uuid]
    }),
  )
  const pool = items.value.filter(item => item.uuid !== currentUuid && !othersShown.has(item.uuid))
  if (!pool.length) {
    return null
  }
  return pool[Math.floor(Math.random() * pool.length)] ?? null
}

function waitForLeave(index: number) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      leaveWaiters.delete(index)
      resolve()
    }, isDesktop.value ? 900 : 650)
    leaveWaiters.set(index, () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function waitForEnter(index: number) {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      enterWaiters.delete(index)
      resolve()
    }, isDesktop.value ? 850 : 700)
    enterWaiters.set(index, () => {
      clearTimeout(timer)
      resolve()
    })
  })
}

function onAfterLeave(index: number) {
  leaveWaiters.get(index)?.()
  leaveWaiters.delete(index)
}

function onAfterEnter(index: number) {
  enterWaiters.get(index)?.()
  enterWaiters.delete(index)
}

/** Keep visible slots on screen — only one shrinks out and grows in a new random feedback. */
async function swapOneSlot() {
  if (busy.value || items.value.length < 2 || slotItems.value.length < 1) {
    return
  }
  busy.value = true

  const count = slotItems.value.length
  const slotIndex = swapCursor % count
  swapCursor = (swapCursor + 1) % count

  const current = slotItems.value[slotIndex]
  if (!current) {
    busy.value = false
    return
  }

  const next = pickReplacement(slotIndex, current.uuid)
  if (!next || next.uuid === current.uuid || slotItems.value.some((item, index) => index !== slotIndex && item?.uuid === next.uuid)) {
    busy.value = false
    return
  }

  const leaveDone = waitForLeave(slotIndex)
  const enterDone = waitForEnter(slotIndex)

  // Keep slot placement stable while content swaps — changing seed mid-leave feels like a toggle.
  const updated = slotItems.value.slice()
  updated[slotIndex] = next
  slotItems.value = updated

  await leaveDone
  await sleep(GAP_MS)
  await enterDone

  busy.value = false
}

function syncDesktop(matches: boolean) {
  const wasDesktop = isDesktop.value
  isDesktop.value = matches
  if (wasDesktop === matches && slotItems.value.length) {
    return
  }
  if (items.value.length) {
    seedSlots()
  }
}

watch(items, (list) => {
  if (!list.length) {
    slotItems.value = []
    return
  }
  if (!slotItems.value.length) {
    seedSlots()
  }
}, { immediate: true })

onMounted(() => {
  layoutSeed.value = Date.now() % 10_000
  desktopMq = window.matchMedia(DESKTOP_MQ)
  syncDesktop(desktopMq.matches)
  desktopMq.addEventListener('change', onDesktopMqChange)
  if (!slotItems.value.length && items.value.length) {
    seedSlots()
  }
  rotateTimer = setInterval(() => {
    void swapOneSlot()
  }, ROTATE_MS)
})

onBeforeUnmount(() => {
  clearInterval(rotateTimer)
  clearTimeout(stepTimer)
  desktopMq?.removeEventListener('change', onDesktopMqChange)
  leaveWaiters.clear()
  enterWaiters.clear()
})

const AVATAR_TONES = [
  'bg-[#12201a] text-white',
  'bg-[#2f4a3d] text-white',
  'bg-[#4a6b5a] text-white',
  'bg-[#1d3a55] text-white',
  'bg-[#5b4636] text-white',
  'bg-[#3d4f6b] text-white',
] as const

function productLabel(item: PublicLandingFeedback) {
  if (!item.products.length) {
    return 'Rental'
  }
  if (item.products.length === 1) {
    return item.products[0]!
  }
  return `${item.products[0]} +${item.products.length - 1}`
}

function avatarInitials(name: string) {
  const parts = name.replace(/\*/g, '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) {
    return 'C'
  }
  const letters = parts.slice(0, 2).map(part => part[0]?.toUpperCase() || '').join('')
  return letters || 'C'
}

function avatarTone(uuid: string) {
  let hash = 0
  for (let i = 0; i < uuid.length; i += 1) {
    hash = (hash + uuid.charCodeAt(i) * (i + 1)) % AVATAR_TONES.length
  }
  return AVATAR_TONES[hash] ?? AVATAR_TONES[0]
}

function seedNumber(text: string) {
  let hash = 0
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) - hash) + text.charCodeAt(i)
    hash |= 0
  }
  return Math.abs(hash)
}

function slotFloatDelay(index: number) {
  return {
    '--bubble-delay': `${(index % 4) * 220}ms`,
  } as Record<string, string>
}

/** Per-feedback random lean — lives on the swapping shell so each review looks different. */
function bubblePlacement(uuid: string) {
  const seed = seedNumber(`${uuid}:${layoutSeed.value}`)
  const rise = isDesktop.value
    ? ([-22, 14, -10, 26, -18, 8, 20, -14, 6, -24][seed % 10] ?? 0)
    : ([-12, 10, -8, 16, -14, 6, 12, -6][seed % 8] ?? 0)
  const tilt = isDesktop.value
    ? ((seed % 11) - 5) * 0.75
    : ((seed % 9) - 4) * 1.2
  const nudge = isDesktop.value
    ? ((seed % 13) - 6) * 2.2
    : ((seed % 7) - 3) * 5
  return {
    '--bubble-rise': `${rise}px`,
    '--bubble-tilt': `${tilt}deg`,
    '--bubble-nudge': `${nudge}px`,
  } as Record<string, string>
}
</script>

<template>
  <div
    v-if="items.length"
    class="mt-12 border-t border-[#12201a]/8 pt-10"
  >
    <div class="mx-auto flex max-w-7xl flex-col items-center gap-2 text-center">
      <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#5b6b64]">
        Customer feedback
      </p>
      <h3 class="text-xl font-semibold tracking-tight text-[#12201a]">
        What renters say
      </h3>
    </div>

    <div class="relative mx-auto mt-6 max-w-7xl sm:mt-8 sm:pt-6">
      <div
        class="grid grid-cols-1 items-stretch gap-3 pb-2 sm:grid-cols-2 sm:items-start sm:gap-5 sm:pb-8 sm:pt-4 lg:grid-cols-4"
        :class="{ 'mx-auto max-w-sm px-3 pb-6 pt-5': !isDesktop }"
      >
        <div
          v-for="(item, index) in slotItems"
          :key="`slot-${index}`"
          class="feedback-bubble-row feedback-bubble-scatter min-w-0"
          :class="{ 'feedback-bubble-scatter--paused': busy }"
          :style="slotFloatDelay(index)"
        >
          <Transition
            name="feedback-bubble-swap"
            mode="out-in"
            @after-leave="onAfterLeave(index)"
            @after-enter="onAfterEnter(index)"
          >
            <div
              v-if="item"
              :key="item.uuid"
              class="feedback-bubble-swap-shell"
              :style="bubblePlacement(item.uuid)"
            >
              <div class="feedback-bubble-shadow">
                <article class="feedback-bubble-card feedback-bubble-card--scratch flex h-[10rem] w-full flex-col bg-[#eef0ef] px-4 py-3.5 text-left sm:h-[10.25rem] sm:px-5 sm:py-4">
                  <div class="flex shrink-0 items-start gap-3">
                    <div
                      class="flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold tracking-wide ring-2 ring-white/80"
                      :class="avatarTone(item.uuid)"
                      aria-hidden="true"
                    >
                      {{ avatarInitials(item.displayName) }}
                    </div>
                    <div class="min-w-0 flex-1">
                      <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p class="truncate text-sm font-semibold tracking-wide text-[#12201a]">
                          {{ item.displayName }}
                        </p>
                        <div
                          v-if="item.averageRating !== null"
                          class="inline-flex items-center gap-1.5"
                        >
                          <FeedbackStarRating
                            :model-value="item.averageRating"
                            read-only
                            size="sm"
                            label="Customer rating"
                          />
                          <span class="text-xs font-semibold tabular-nums text-[#12201a]">
                            {{ item.averageRating.toFixed(1) }}
                          </span>
                        </div>
                      </div>
                      <p class="mt-0.5 truncate text-[11px] font-medium text-[#5b6b64]">
                        {{ productLabel(item) }}
                      </p>
                    </div>
                  </div>
                  <p
                    v-if="item.comment"
                    class="mt-2.5 line-clamp-2 text-sm leading-6 text-[#3b4a44]"
                  >
                    {{ item.comment }}
                  </p>
                  <p
                    v-else
                    class="mt-2.5 line-clamp-2 text-sm leading-6 text-[#5b6b64]"
                  >
                    Rated their rental experience.
                  </p>
                </article>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </div>
  </div>
</template>
