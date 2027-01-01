<script setup lang="ts">
import type { ReportComparison } from '~/types/report'

withDefaults(defineProps<{
  label: string
  value: string
  fitValue?: string
  hint?: string
  icon: string
  iconClass?: string
  spark?: number[]
  sparkColor?: string
  comparison?: ReportComparison
  inverted?: boolean
  emptyLabel?: string
  odometer?: number
}>(), {
  hint: undefined,
  fitValue: undefined,
  iconClass: 'bg-blue-500 text-white',
  spark: undefined,
  sparkColor: '#2563eb',
  comparison: undefined,
  inverted: false,
  emptyLabel: undefined,
  odometer: undefined,
})
</script>

<template>
  <article class="flex h-full min-w-0 flex-col rounded-2xl border border-stone-200 bg-white p-3 shadow-sm sm:p-4">
    <div class="flex items-start gap-2.5">
      <span
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-full"
        :class="iconClass"
      >
        <UIcon
          :name="icon"
          class="size-4"
        />
      </span>
      <div class="min-w-0 flex-1">
        <div class="flex items-start justify-between gap-2">
          <p class="min-w-0 text-sm font-medium leading-5 text-stone-500">
            {{ label }}
          </p>
          <div class="flex shrink-0 items-center gap-1">
            <AdminDeltaBadge
              v-if="comparison"
              :delta="comparison.delta"
              :comparison="comparison.label"
              :empty-label="emptyLabel"
              :inverted="inverted"
            />
            <slot name="action" />
          </div>
        </div>
      </div>
    </div>
    <div
      v-if="odometer === undefined"
      class="flex flex-1 flex-col justify-center pl-[2.625rem]"
    >
      <AdminFitValue
        :value="value"
        :fit-value="fitValue"
        wide
      >
        <AdminCount :value="value" />
      </AdminFitValue>
      <p
        v-if="hint"
        class="mt-1 text-xs text-stone-500"
      >
        {{ hint }}
      </p>
    </div>
    <div
      v-else
      class="mt-2 flex flex-1 flex-col items-center justify-center text-center"
    >
      <AdminOdometer
        :value="odometer"
        large
      />
      <p
        v-if="hint"
        class="mt-1.5 text-xs text-stone-500"
      >
        {{ hint }}
      </p>
    </div>
    <div
      v-if="spark?.length"
      class="mt-auto pt-2"
    >
      <AdminSparkline
        :values="spark"
        :color="sparkColor"
      />
    </div>
  </article>
</template>
