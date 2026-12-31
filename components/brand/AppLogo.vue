<script setup lang="ts">
import { APP_NAME } from '~/utils/constants'

withDefaults(defineProps<{
  compact?: boolean
  onDark?: boolean
  to?: string
}>(), {
  compact: false,
  onDark: false,
  to: '/',
})
</script>

<template>
  <NuxtLink
    :to="to"
    class="inline-flex w-fit shrink-0 items-center bg-transparent max-sm:min-h-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
    :class="onDark ? 'focus-visible:ring-white focus-visible:ring-offset-[#0f1c17]' : 'focus-visible:ring-[#12201a] focus-visible:ring-offset-white'"
  >
    <img
      :src="onDark ? '/logo-on-dark.png?v=12' : '/logo.png?v=12'"
      :alt="APP_NAME"
      class="w-auto max-w-36 bg-transparent object-contain sm:max-w-none"
      :class="compact ? 'h-8' : 'h-8 sm:h-10'"
      width="220"
      height="104"
    >
  </NuxtLink>
</template>
