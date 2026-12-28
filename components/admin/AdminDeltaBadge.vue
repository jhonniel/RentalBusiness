<script setup lang="ts">
import type { SalesDelta } from '~/types/analytics'

const props = defineProps<{
  delta: SalesDelta
  comparison?: string
  shareOf?: string
  /** A rise is bad, as with expenses. */
  inverted?: boolean
  emptyLabel?: string
}>()

const COUNT_MS = 900
const DELAY_MS = 250

const shownPercent = ref(0)
const visible = ref(false)
let frame = 0
let timer: ReturnType<typeof setTimeout> | undefined

const sign = computed(() => props.shareOf && props.delta.direction === 'down' ? '-' : '')
const label = computed(() => props.delta.percent === null ? 'New' : `${sign.value}${shownPercent.value}%`)
const finalLabel = computed(() => props.delta.percent === null ? 'New' : `${sign.value}${props.delta.percent}%`)
const description = computed(() => {
  if (props.shareOf) {
    return `${finalLabel.value} of ${props.shareOf}`
  }
  if (props.delta.percent === null) {
    return `No ${props.emptyLabel ?? 'sales'} ${props.comparison}`
  }
  if (props.delta.direction === 'flat') {
    return `Same as ${props.comparison}`
  }
  return `${props.delta.direction === 'up' ? 'Up' : 'Down'} ${props.delta.percent}% vs ${props.comparison}`
})

function stop() {
  cancelAnimationFrame(frame)
  clearTimeout(timer)
}

function play() {
  stop()
  const target = props.delta.percent ?? 0
  visible.value = true
  if (!target || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shownPercent.value = target
    return
  }

  shownPercent.value = 0
  timer = setTimeout(() => {
    const start = performance.now()
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / COUNT_MS)
      shownPercent.value = Math.round(target * (1 - (1 - progress) ** 3))
      if (progress < 1) {
        frame = requestAnimationFrame(step)
      }
    }
    frame = requestAnimationFrame(step)
  }, DELAY_MS)
}

watch(() => [props.delta.percent, props.delta.direction], play)
onMounted(play)
onUnmounted(stop)
</script>

<template>
  <span
    class="delta-badge inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold leading-4 tabular-nums text-white"
    :class="{
      'delta-badge--in': visible,
      'bg-emerald-600': inverted ? delta.direction === 'down' : delta.direction === 'up' && shareOf,
      'bg-[#e2572b]': !inverted && delta.direction === 'up' && !shareOf,
      'bg-red-600': inverted ? delta.direction === 'up' : delta.direction === 'down',
      'bg-stone-500': delta.direction === 'flat',
    }"
    :title="description"
    role="img"
    :aria-label="description"
  >
    <span
      v-if="delta.direction !== 'flat'"
      class="delta-arrow inline-flex"
      :class="delta.direction === 'down' ? 'delta-arrow--down' : 'delta-arrow--up'"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 10 8"
        class="delta-triangle h-2 w-2.5 fill-current"
      ><path d="M5 0l5 8H0z" /></svg>
    </span>
    <span
      class="inline-grid"
      aria-hidden="true"
    >
      <span class="invisible col-start-1 row-start-1">{{ finalLabel }}</span>
      <span class="col-start-1 row-start-1">{{ label }}</span>
    </span>
  </span>
</template>

<style scoped>
.delta-badge {
  transform-origin: left center;
}

.delta-badge:not(.delta-badge--in) {
  opacity: 0;
}

.delta-badge--in {
  animation: delta-pop 520ms cubic-bezier(0.34, 1.56, 0.64, 1) 200ms both;
}

.delta-badge--in .delta-arrow--up {
  animation: delta-arrow-up 600ms ease-out 450ms both;
}

.delta-arrow--down .delta-triangle {
  transform: rotate(180deg);
}

.delta-badge--in .delta-arrow--down {
  animation: delta-arrow-down 600ms ease-out 450ms both;
}

.delta-badge--in .delta-arrow--down .delta-triangle {
  animation: delta-flip 600ms cubic-bezier(0.34, 1.4, 0.64, 1) 500ms both;
}

@keyframes delta-flip {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(180deg);
  }
}

@keyframes delta-pop {
  from {
    opacity: 0;
    transform: translateY(6px) scale(0.6);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes delta-arrow-up {
  0% {
    opacity: 0;
    transform: translateY(6px);
  }

  60% {
    opacity: 1;
    transform: translateY(-2px);
  }

  100% {
    opacity: 1;
    transform: none;
  }
}

@keyframes delta-arrow-down {
  0% {
    opacity: 0;
    transform: translateY(-6px);
  }

  60% {
    opacity: 1;
    transform: translateY(2px);
  }

  100% {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .delta-badge--in,
  .delta-badge--in .delta-arrow,
  .delta-badge--in .delta-arrow--down .delta-triangle {
    animation: none;
  }
}
</style>
