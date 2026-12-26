<script setup lang="ts">
defineProps<{
  day: number
  closed?: boolean
  disabled?: boolean
  showStatus?: boolean
  available?: boolean
  ownHold?: boolean
  onSale?: boolean
}>()
</script>

<template>
  <span class="relative flex size-full flex-col items-center justify-center leading-none">
    <span :class="closed && !showStatus ? 'text-stone-400 line-through' : disabled ? 'text-stone-400' : ''">
      {{ day }}
    </span>
    <span
      v-if="showStatus"
      class="mt-0.5 size-1.5 rounded-full"
      :class="available ? 'bg-emerald-500' : 'bg-stone-400'"
      aria-hidden="true"
    />
    <span
      v-if="showStatus && onSale"
      class="mt-0.5 text-[8px] font-semibold uppercase leading-none tracking-wide text-[#9b2c2c]"
    >
      SALE
    </span>
    <span
      v-if="ownHold"
      class="absolute right-0 top-0 size-1.5 rounded-full bg-orange-500 ring-1 ring-white"
      title="Your draft or pending booking"
      aria-hidden="true"
    />
  </span>
</template>
