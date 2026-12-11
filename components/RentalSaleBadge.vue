<script setup lang="ts">
withDefaults(defineProps<{
  compact?: boolean
}>(), {
  compact: false,
})
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center rounded-full bg-rose-600 font-semibold tracking-wide text-white uppercase"
    :class="compact ? 'px-1.5 py-0.5 text-[9px] leading-none' : 'px-2 py-0.5 text-[10px] leading-none'"
    title="Booked during a sale"
  >Sale</span>
</template>
