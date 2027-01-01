<script setup lang="ts">
defineProps<{
  open: boolean
  loading: boolean
}>()

const emit = defineEmits<{
  start: []
  cancel: []
  confirm: []
}>()
</script>

<template>
  <UButton
    v-if="!open"
    color="neutral"
    variant="outline"
    size="xs"
    @click="emit('start')"
  >
    Restore
  </UButton>
  <span
    v-else
    class="flex max-w-xs flex-col items-stretch gap-2 sm:max-w-sm sm:items-end"
  >
    <span class="text-xs leading-snug text-stone-700 sm:text-right">
      Restore this account? They can sign in again.
    </span>
    <span class="flex flex-wrap justify-end gap-2">
      <UButton
        size="xs"
        :loading="loading"
        @click="emit('confirm')"
      >
        Confirm restore
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :disabled="loading"
        @click="emit('cancel')"
      >
        Keep deleted
      </UButton>
    </span>
  </span>
</template>
