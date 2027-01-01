<script setup lang="ts">
type StatTone = 'default' | 'dark' | 'accent' | 'warn'

withDefaults(defineProps<{
  label: string
  value: string
  hint?: string
  icon?: string
  to?: string
  tone?: StatTone
  wide?: boolean
  fitWide?: boolean
  valueTone?: 'good' | 'bad' | null
  odometer?: number
  large?: boolean
  centered?: boolean
  middle?: boolean
  fitValue?: string
}>(), {
  odometer: undefined,
  large: false,
  centered: false,
  middle: false,
  fitValue: undefined,
  hint: undefined,
  icon: undefined,
  to: undefined,
  tone: 'default',
  wide: false,
  fitWide: undefined,
  valueTone: null,
})

const fittedSize = ref<string>()

function onFit(size: string) {
  fittedSize.value = size
}

const TONES: Record<StatTone, string> = {
  default: 'border-stone-200 bg-white text-stone-900',
  dark: 'border-transparent bg-[#12201a] text-white',
  accent: 'border-lumen-100 bg-lumen-50 text-stone-900',
  warn: 'border-amber-200 bg-amber-50 text-stone-900',
}
</script>

<template>
  <component
    :is="to && !$slots.corner ? resolveComponent('NuxtLink') : 'article'"
    :to="to && !$slots.corner ? to : undefined"
    class="group relative flex min-w-0 flex-col gap-3 rounded-2xl border p-4 transition-colors sm:p-5"
    :class="[
      TONES[tone],
      wide ? 'col-span-2' : 'col-span-1',
      $slots.default || middle ? 'h-full' : 'justify-between',
      to ? (tone === 'dark' ? 'hover:bg-[#1a2d25]' : 'hover:border-stone-300') : '',
    ]"
  >
    <NuxtLink
      v-if="to && $slots.corner"
      :to="to"
      class="absolute inset-0 rounded-2xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      :class="tone === 'dark' ? 'focus-visible:outline-white' : 'focus-visible:outline-stone-900'"
      :aria-label="label"
    />
    <div
      class="flex items-start justify-between gap-2"
      :class="$slots.corner ? 'relative z-10 pointer-events-none' : ''"
    >
      <p
        class="flex min-w-0 items-center gap-1.5 text-[11px] font-medium uppercase leading-4 tracking-wider"
        :class="tone === 'dark' ? 'text-white/60' : 'text-stone-500'"
      >
        <UIcon
          v-if="icon && $slots.corner"
          :name="icon"
          class="size-4 shrink-0"
        />
        {{ label }}
      </p>
      <div :class="$slots.corner ? 'pointer-events-auto' : ''">
        <slot name="corner">
          <UIcon
            v-if="icon"
            :name="icon"
            class="size-4 shrink-0"
            :class="tone === 'dark' ? 'text-white/60' : 'text-stone-400'"
          />
        </slot>
      </div>
    </div>
    <div
      class="relative min-w-0"
      :class="[
        $slots.corner ? 'relative z-10 pointer-events-none' : '',
        centered ? 'text-center' : '',
        middle || $slots.default ? 'flex flex-1 flex-col justify-center' : '',
      ]"
    >
      <AdminOdometer
        v-if="odometer !== undefined"
        :value="odometer"
        :large="large"
        :font-size="fitValue ? fittedSize : undefined"
        class="mb-2"
      />
      <div
        v-if="odometer !== undefined && fitValue"
        class="pointer-events-none absolute inset-x-0 top-0 opacity-0"
        aria-hidden="true"
      >
        <AdminFitValue
          :value="fitValue"
          :fit-value="fitValue"
          :large="large"
          @fit="onFit"
        />
      </div>
      <AdminFitValue
        v-else-if="odometer === undefined"
        :value="value"
        :fit-value="fitValue"
        :wide="fitWide ?? wide"
        :large="large"
        :class="valueTone === 'bad' ? 'text-red-600' : valueTone === 'good' ? 'text-emerald-700' : ''"
      >
        <AdminCount :value="value" />
      </AdminFitValue>
      <div
        v-if="$slots.badge"
        class="mt-2 flex min-w-0 flex-wrap items-center gap-1.5"
        :class="centered ? 'justify-center' : ''"
      >
        <slot name="badge" />
      </div>
      <p
        v-if="hint"
        class="mt-1 text-xs"
        :class="tone === 'dark' ? 'text-white/60' : 'text-stone-500'"
      >
        {{ hint }}
      </p>
    </div>
    <div
      v-if="$slots.default"
      class="mt-auto pt-2"
    >
      <slot />
    </div>
  </component>
</template>
