<script setup lang="ts">
const props = withDefaults(defineProps<{
  value: number
  max: number
  label?: string
  hint?: string
  format?: (value: number) => string
  tone?: 'default' | 'good' | 'warn'
  compact?: boolean
}>(), {
  label: 'Progress',
  hint: undefined,
  format: (value: number) => String(value),
  tone: 'default',
  compact: false,
})

const RADIUS = 42
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const root = ref<HTMLElement | null>(null)
const { play, replay } = useChartPlay(root)

const ratio = computed(() => {
  if (props.max <= 0) {
    return props.value > 0 ? 1 : 0
  }
  return Math.max(0, Math.min(1, props.value / props.max))
})

const percent = computed(() => Math.round(ratio.value * 100))
const dash = computed(() => `${ratio.value * CIRCUMFERENCE} ${CIRCUMFERENCE}`)

const stroke = computed(() => {
  if (props.tone === 'good' || percent.value >= 100) {
    return '#0f766e'
  }
  if (props.tone === 'warn' || percent.value < 50) {
    return '#d97706'
  }
  return '#1d4e3a'
})

watch(() => `${props.value}/${props.max}`, () => replay())
</script>

<template>
  <div
    ref="root"
    class="flex flex-col items-center"
    :class="compact ? 'gap-2' : 'gap-3'"
  >
    <div
      class="relative"
      :class="compact ? 'size-28 sm:size-32 @max-[20rem]:size-28 @max-[16rem]:size-24 @max-[13rem]:size-20 @max-[11rem]:size-14' : 'size-40 sm:size-44'"
    >
      <svg
        viewBox="0 0 100 100"
        class="size-full -rotate-90"
        role="img"
        :aria-label="`${label}: ${percent}%`"
      >
        <circle
          cx="50"
          cy="50"
          :r="RADIUS"
          fill="none"
          class="stroke-stone-100"
          stroke-width="12"
        />
        <circle
          cx="50"
          cy="50"
          :r="RADIUS"
          fill="none"
          stroke-linecap="round"
          stroke-width="12"
          :stroke="stroke"
          :stroke-dasharray="dash"
          stroke-dashoffset="0"
          :class="play ? 'ring-draw' : 'ring-hold'"
        />
      </svg>
      <div class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          class="font-semibold tabular-nums text-stone-900"
          :class="compact ? 'text-2xl @max-[16rem]:text-xl @max-[12rem]:text-base' : 'text-3xl'"
        >
          <AdminCount :value="`${percent}%`" />
        </span>
        <span class="mt-0.5 max-w-[6.5rem] text-[11px] text-stone-500">{{ label }}</span>
      </div>
    </div>
    <div class="text-center">
      <p class="text-sm font-medium tabular-nums text-stone-900">
        {{ format(value) }}
        <span class="font-normal text-stone-400">/ {{ format(max) }}</span>
      </p>
      <p
        v-if="hint"
        class="mt-1 text-xs text-stone-500"
      >
        {{ hint }}
      </p>
    </div>
  </div>
</template>

<style scoped>
.ring-draw {
  animation: ring-draw 900ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.ring-hold {
  stroke-dasharray: 0 264;
}

@keyframes ring-draw {
  from {
    stroke-dasharray: 0 264;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ring-draw {
    animation: none;
  }
}
</style>
