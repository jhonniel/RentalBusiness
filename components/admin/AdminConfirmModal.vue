<script setup lang="ts">
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'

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
  <UModal
    v-model:open="open"
    :title="title"
    :description="description || undefined"
    :fullscreen="false"
    :transition="false"
    :ui="{
      content: modalContentFit('max-w-md'),
      header: 'shrink-0 pr-12',
      footer: `${MODAL_FOOTER_SAFE} !flex-col-reverse !items-stretch gap-2 sm:!flex-row sm:!items-center sm:!justify-end`,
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
