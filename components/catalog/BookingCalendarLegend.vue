<script setup lang="ts">
defineProps<{
  onSale?: boolean
}>()
</script>

<template>
  <p class="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 px-1 pb-0.5 text-[10px] leading-4 text-stone-500">
    <span class="inline-flex items-center gap-1">
      <span
        class="size-1.5 rounded-full bg-emerald-500"
        aria-hidden="true"
      />
      Available
    </span>
    <span class="inline-flex items-center gap-1">
      <span
        class="size-1.5 rounded-full bg-stone-400"
        aria-hidden="true"
      />
      Not available
    </span>
    <span class="inline-flex items-center gap-1">
      <span
        class="size-1.5 rounded-full bg-orange-500"
        aria-hidden="true"
      />
      Your booking
    </span>
    <span
      v-if="onSale"
      class="font-semibold uppercase tracking-wide text-[#9b2c2c]"
    >
      SALE
    </span>
  </p>
</template>
