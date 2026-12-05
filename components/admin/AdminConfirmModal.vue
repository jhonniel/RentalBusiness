<script setup lang="ts">
const open = defineModel<boolean>('open', { required: true })

withDefaults(defineProps<{
  title: string
  description?: string
  confirmLabel?: string
  cancelLabel?: string
  confirmColor?: 'error' | 'primary' | 'neutral' | 'warning'
  loading?: boolean
}>(), {
  description: '',
  confirmLabel: 'Delete',
  cancelLabel: 'Cancel',
  confirmColor: 'error',
  loading: false,
})

const emit = defineEmits<{
  confirm: []
}>()

function onConfirm() {
  emit('confirm')
}
</script>

<template>
  <!--
    Center with inset-0 + m-auto + h-fit (not translate).
    Scale-in animations overwrite transform and were pinning the dialog to the top.
  -->
  <UModal
    v-model:open="open"
    :title="title"
    :description="description || undefined"
    :fullscreen="false"
    :transition="false"
    :ui="{
      content: 'fixed inset-0 z-50 m-auto h-fit max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md !translate-x-0 !translate-y-0 !top-0 !left-0 !right-0 !bottom-0 rounded-xl shadow-lg',
      header: 'shrink-0 pr-12',
      footer: 'shrink-0 !flex-col-reverse !items-stretch gap-2 sm:!flex-row sm:!items-center sm:!justify-end pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4',
    }"
  >
    <template #footer>
      <UButton
        color="neutral"
        variant="ghost"
        class="w-full justify-center sm:w-auto"
        :disabled="loading"
        @click="open = false"
      >
        {{ cancelLabel }}
      </UButton>
      <UButton
        :color="confirmColor"
        class="w-full justify-center sm:w-auto"
        :loading="loading"
        @click="onConfirm"
      >
        {{ confirmLabel }}
      </UButton>
    </template>
  </UModal>
</template>
