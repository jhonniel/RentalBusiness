<script setup lang="ts">
export interface AreaSeries {
  key: string
  label: string
  color: string
  values: number[]
}

const props = withDefaults(defineProps<{
  labels: string[]
  series: AreaSeries[]
  format?: (value: number) => string
  formatAxis?: (value: number) => string
  formatTick?: (label: string) => string
}>(), {
  format: (value: number) => String(value),
  formatAxis: undefined,
  formatTick: (label: string) => label,
})

const active = ref<number | null>(null)
const root = ref<HTMLElement | null>(null)
const { play, replay } = useChartPlay(root)
const uid = useId()

function niceMax(raw: number) {
  if (raw <= 0) {
    return 1
  }
  const power = 10 ** Math.floor(Math.log10(raw))
  const scaled = raw / power
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return nice * power
}

const axis = (value: number) => (props.formatAxis ?? props.format)(value)

const max = computed(() => niceMax(Math.max(
  0,
  ...props.series.flatMap(row => row.values),
)))

const focused = computed(() => {
  if (active.value === null) {
    return null
  }
  const index = active.value
  const label = props.labels[index] || ''
  return {
    label,
    rows: props.series.map(row => ({
      key: row.key,
      label: row.label,
      color: row.color,
      value: row.values[index] ?? 0,
    })),
  }
})

const summary = computed(() => props.labels.map((label, index) => {
  const parts = props.series.map(row => `${row.label} ${props.format(row.values[index] ?? 0)}`).join(', ')
  return `${label}: ${parts}`
}).join(' · '))

function xAt(index: number) {
  const count = Math.max(1, props.labels.length)
  return ((index + 0.5) / count) * 100
}

function yAt(value: number) {
  return 100 - Math.max(0, Math.min(100, (value / max.value) * 100))
}

function linePath(values: number[]) {
  return values.map((value, index) => `${index === 0 ? 'M' : 'L'}${xAt(index)},${yAt(value)}`).join(' ')
}

function areaPath(values: number[]) {
  if (!values.length) {
    return ''
  }
  const line = linePath(values)
  const lastX = xAt(values.length - 1)
  const firstX = xAt(0)
  return `${line} L${lastX},100 L${firstX},100 Z`
}

const paths = computed(() => props.series.map(row => ({
  ...row,
  line: linePath(row.values),
  area: areaPath(row.values),
  gradientId: `${uid}-${row.key}`,
})))

const animationKey = computed(() => props.series
  .map(row => `${row.key}:${row.values.join(',')}`)
  .join('|'))

watch(animationKey, () => replay())

function hover(event: PointerEvent, index: number | null) {
  if (event.pointerType === 'mouse') {
    active.value = index
  }
}
</script>

<template>
  <div ref="root">
    <div class="flex min-h-11 items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="truncate text-sm text-stone-500">
          <template v-if="focused">
            <span class="font-medium text-stone-900">{{ formatTick(focused.label) }}</span>
          </template>
          <template v-else>
            Monthly area
          </template>
        </p>
        <div
          v-if="focused"
          class="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-600"
        >
          <span
            v-for="row in focused.rows"
            :key="row.key"
            class="inline-flex items-center gap-1.5"
          >
            <span
              class="size-2 rounded-full"
              :style="{ backgroundColor: row.color }"
            />
            <span>{{ row.label }}</span>
            <span class="font-medium tabular-nums text-stone-900">{{ format(row.value) }}</span>
          </span>
        </div>
      </div>
      <ul class="flex shrink-0 flex-wrap justify-end gap-2">
        <li
          v-for="row in series"
          :key="row.key"
          class="inline-flex items-center gap-1.5 text-[11px] text-stone-500"
        >
          <span
            class="size-2 rounded-full"
            :style="{ backgroundColor: row.color }"
          />
          {{ row.label }}
        </li>
      </ul>
    </div>

    <div class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
      <div class="flex h-44 flex-col justify-between text-right text-[11px] tabular-nums text-stone-400 sm:h-52">
        <span>{{ axis(max) }}</span>
        <span>{{ axis(max / 2) }}</span>
        <span>{{ axis(0) }}</span>
      </div>

      <div
        class="relative h-44 sm:h-52"
        role="img"
        :aria-label="summary"
      >
        <div class="pointer-events-none absolute inset-0 flex flex-col justify-between">
          <span class="border-t border-stone-100" />
          <span class="border-t border-stone-100" />
          <span class="border-t border-stone-300" />
        </div>

        <svg
          :key="animationKey"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          class="pointer-events-none absolute inset-0 size-full overflow-visible"
          :class="play ? 'area-reveal' : 'area-hold'"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              v-for="row in paths"
              :id="row.gradientId"
              :key="row.gradientId"
              x1="0"
              x2="0"
              y1="0"
              y2="1"
            >
              <stop
                offset="0%"
                :stop-color="row.color"
                stop-opacity="0.35"
              />
              <stop
                offset="100%"
                :stop-color="row.color"
                stop-opacity="0.02"
              />
            </linearGradient>
          </defs>
          <path
            v-for="row in paths"
            :key="`${row.key}-area`"
            :d="row.area"
            :fill="`url(#${row.gradientId})`"
          />
          <path
            v-for="row in paths"
            :key="`${row.key}-line`"
            :d="row.line"
            fill="none"
            :stroke="row.color"
            stroke-width="2.25"
            stroke-linejoin="round"
            stroke-linecap="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>

        <span
          v-if="active !== null"
          class="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-stone-300"
          :style="{ left: `${xAt(active)}%` }"
        />

        <template
          v-for="(row, seriesIndex) in series"
          :key="`${row.key}-dots`"
        >
          <span
            v-for="(value, index) in row.values"
            :key="`${row.key}-dot-${index}`"
            class="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-sm transition-[width,height] duration-150"
            :class="[
              active === index ? 'size-3' : 'size-2',
              play ? 'chart-fade' : 'opacity-0',
            ]"
            :style="{
              left: `${xAt(index)}%`,
              top: `${yAt(value)}%`,
              backgroundColor: row.color,
              animationDelay: `${180 + seriesIndex * 40 + index * 30}ms`,
            }"
          />
        </template>

        <div class="absolute inset-0 flex">
          <button
            v-for="(label, index) in labels"
            :key="label"
            type="button"
            data-compact
            class="h-full min-w-0 flex-1 focus-visible:outline-none"
            :aria-label="formatTick(label)"
            :title="formatTick(label)"
            @pointerenter="hover($event, index)"
            @pointerleave="hover($event, null)"
            @focus="active = index"
            @blur="active = null"
            @click="active = index"
          />
        </div>
      </div>

      <span />
      <div class="mt-1.5 flex">
        <span
          v-for="(label, index) in labels"
          :key="label"
          class="min-w-0 flex-1 truncate text-center text-[10px] tabular-nums sm:text-[11px]"
          :class="active === index ? 'font-semibold text-stone-900' : 'text-stone-400'"
        >{{ formatTick(label) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.area-hold {
  clip-path: inset(-10% 100% -10% 0);
}

.area-reveal {
  animation: area-reveal 950ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes area-reveal {
  from {
    clip-path: inset(-10% 100% -10% 0);
  }
  to {
    clip-path: inset(-10% 0 -10% 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .area-reveal {
    animation: none;
  }
}
</style>
