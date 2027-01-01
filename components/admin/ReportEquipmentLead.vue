<script setup lang="ts">
import type { ReportBreakdownPoint } from '~/types/report'

import { maskCountedAmount } from '~/utils/count-up'

const props = defineProps<{
  items: ReportBreakdownPoint[]
  imageUrl?: string | null
  concealed?: boolean
}>()

const { formatMoney } = useCurrency()
const lead = computed(() => props.items[0] ?? null)
const rest = computed(() => props.items.slice(1))
const max = computed(() => Math.max(1, ...props.items.map(item => item.value)))

function money(value: number) {
  const shown = formatMoney(value)
  return props.concealed ? maskCountedAmount(shown) : shown
}

function bookings(count: number) {
  return `${count} booking${count === 1 ? '' : 's'}`
}
</script>

<template>
  <div v-if="lead">
    <div class="flex items-center gap-4">
      <div class="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-stone-50">
        <img
          v-if="imageUrl"
          :src="imageUrl"
          :alt="lead.label"
          class="size-full object-contain"
        >
        <UIcon
          v-else
          name="i-lucide-package"
          class="size-8 text-stone-400"
        />
      </div>
      <div class="min-w-0 flex-1">
        <p class="truncate text-base font-semibold text-stone-900">
          {{ lead.label }}
        </p>
        <p class="mt-0.5 text-sm text-stone-500">
          {{ bookings(lead.count) }}
        </p>
        <p class="mt-2 text-xl font-semibold tabular-nums text-stone-900">
          {{ money(lead.value) }}
        </p>
        <span class="mt-3 block h-2.5 overflow-hidden rounded-full bg-stone-100">
          <span
            class="chart-grow-x block h-full rounded-full bg-blue-500"
            :style="{ width: `${(lead.value / max) * 100}%` }"
          />
        </span>
      </div>
    </div>
    <ul
      v-if="rest.length"
      class="mt-4 space-y-3"
    >
      <li
        v-for="item in rest"
        :key="item.label"
        class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-sm"
      >
        <span class="truncate text-stone-700">{{ item.label }}</span>
        <span class="font-medium tabular-nums text-stone-900">{{ money(item.value) }}</span>
        <span class="col-span-2 text-xs text-stone-500">{{ bookings(item.count) }}</span>
      </li>
    </ul>
  </div>
  <p
    v-else
    class="text-sm text-stone-500"
  >
    No confirmed bookings in this range.
  </p>
</template>
