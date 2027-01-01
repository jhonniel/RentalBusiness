<script setup lang="ts">
import type { ReportBarItem } from '~/types/report'
import { maskCountedAmount } from '~/utils/count-up'

const props = withDefaults(defineProps<{
  items: ReportBarItem[]
  format?: 'money' | 'count'
  emptyText?: string
  capitalize?: boolean
  concealed?: boolean
}>(), {
  format: 'money',
  emptyText: 'Nothing in this range.',
  capitalize: false,
  concealed: false,
})

const { formatMoney } = useCurrency()

function total(item: ReportBarItem) {
  return item.segments.reduce((sum, segment) => sum + segment.value, 0)
}

const max = computed(() => Math.max(1, ...props.items.map(total)))

function display(value: number) {
  const shown = props.format === 'money' ? formatMoney(value) : String(value)
  return props.concealed && props.format === 'money' ? maskCountedAmount(shown) : shown
}
</script>

<template>
  <ul
    v-if="items.length"
    class="space-y-4"
  >
    <li
      v-for="(item, itemIndex) in items"
      :key="item.label"
      class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm"
    >
      <span class="min-w-0">
        <span
          class="block truncate font-medium text-stone-800"
          :class="capitalize ? 'capitalize' : ''"
        >{{ item.label.replaceAll('_', ' ') }}</span>
        <span
          v-if="item.hint"
          class="block text-xs text-stone-500"
        >{{ item.hint }}</span>
      </span>
      <span class="text-right font-semibold tabular-nums text-stone-900">{{ display(total(item)) }}</span>
      <span class="col-span-2 flex h-2.5 overflow-hidden rounded-full bg-stone-100">
        <span
          class="chart-grow-x flex h-full"
          :style="{ width: `${(total(item) / max) * 100}%`, animationDelay: `${itemIndex * 60}ms` }"
        >
          <span
            v-for="(segment, index) in item.segments"
            :key="index"
            class="block h-full"
            :class="segment.class"
            :style="{ width: `${total(item) ? (segment.value / total(item)) * 100 : 0}%` }"
          />
        </span>
      </span>
    </li>
  </ul>
  <p
    v-else
    class="text-sm text-stone-500"
  >
    {{ emptyText }}
  </p>
</template>
