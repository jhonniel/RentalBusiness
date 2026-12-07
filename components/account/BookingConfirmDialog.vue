<script setup lang="ts">
import { FACEBOOK_URL } from '~/utils/constants'
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'

const open = defineModel<boolean>('open', { required: true })

defineProps<{
  bookingCode: string
}>()

const emit = defineEmits<{
  copy: []
}>()

const { canvas, celebrate, clear } = useConfettiBurst()

watch(open, (value) => {
  if (value) {
    void celebrate()
    return
  }
  clear()
})
</script>

<template>
  <Teleport to="body">
    <canvas
      v-show="open"
      ref="canvas"
      class="pointer-events-none fixed inset-0 z-[80] h-dvh w-full"
      aria-hidden="true"
    />
  </Teleport>
  <UModal
    v-model:open="open"
    title="Message us to confirm your booking"
    description="Your payment is noted. Message our Facebook page so the shop can confirm this booking."
    :fullscreen="false"
    :transition="false"
    :ui="{
      content: modalContentFit('max-w-md'),
      header: 'shrink-0 pr-12',
      body: 'min-h-0 overflow-y-auto overscroll-contain',
      footer: `${MODAL_FOOTER_SAFE} !flex-col !items-stretch gap-2 sm:!flex-row`,
    }"
  >
    <template #body>
      <p class="text-sm leading-6 text-[#3b4a44]">
        Send us a message on our Facebook page with your booking code
        <span class="font-semibold text-[#12201a]">{{ bookingCode }}</span>
        and a screenshot of your payment.
      </p>
    </template>
    <template #footer>
      <UButton
        :to="FACEBOOK_URL"
        target="_blank"
        rel="noopener noreferrer"
        size="lg"
        icon="i-lucide-facebook"
        class="w-full justify-center rounded-full bg-[#1877f2] hover:bg-[#166fe5] sm:flex-1"
      >
        Message us on Facebook
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        size="lg"
        icon="i-lucide-copy"
        class="w-full justify-center rounded-full sm:w-auto"
        @click="emit('copy')"
      >
        Copy code
      </UButton>
    </template>
  </UModal>
</template>
