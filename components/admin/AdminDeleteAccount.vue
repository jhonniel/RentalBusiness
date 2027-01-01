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
    color="error"
    variant="ghost"
    size="xs"
    @click="emit('start')"
  >
    Delete
  </UButton>
  <span
    v-else
    class="flex max-w-xs flex-col items-stretch gap-2 sm:max-w-sm sm:items-end"
  >
    <span class="text-xs leading-snug text-red-800 sm:text-right">
      Delete this account? They can no longer sign in. Past bookings stay on record. You can restore it later.
    </span>
    <span class="flex flex-wrap justify-end gap-2">
      <UButton
        color="error"
        size="xs"
        :loading="loading"
        @click="emit('confirm')"
      >
        Confirm delete
      </UButton>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        :disabled="loading"
        @click="emit('cancel')"
      >
        Keep
      </UButton>
    </span>
  </span>
</template>
