<script setup lang="ts">
import { needsExternalPdfViewer } from '~/utils/pdf-preview'

const props = defineProps<{
  src: string
  filename: string
}>()

const externalViewer = ref(false)

onMounted(() => {
  externalViewer.value = needsExternalPdfViewer()
})

function download() {
  const link = document.createElement('a')
  link.href = props.src
  link.download = props.filename
  link.rel = 'noopener'
  link.click()
}

function openPdf() {
  // Anchor + user gesture opens the system/browser PDF viewer more reliably than window.open on iOS.
  const link = document.createElement('a')
  link.href = props.src
  link.target = '_blank'
  link.rel = 'noopener'
  link.click()
}

function printPdf() {
  if (externalViewer.value) {
    openPdf()
    return
  }
  const frame = document.getElementById('waiver-pdf-frame') as HTMLIFrameElement | null
  frame?.contentWindow?.focus()
  frame?.contentWindow?.print()
}
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="externalViewer"
      class="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-sm text-amber-950"
    >
      <p class="font-medium">
        Phone browsers cannot show this PDF inside the page.
      </p>
      <p class="mt-1 text-amber-900/80">
        Tap Open PDF to view it in your phone’s PDF viewer, or Download to save a copy.
      </p>
      <div class="mt-4 flex flex-col gap-2 sm:flex-row">
        <UButton
          icon="i-lucide-external-link"
          class="w-full justify-center sm:w-auto"
          @click="openPdf"
        >
          Open PDF
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          class="w-full justify-center sm:w-auto"
          @click="download"
        >
          Download PDF
        </UButton>
      </div>
    </div>

    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UButton
        icon="i-lucide-download"
        @click="download"
      >
        Download PDF
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-printer"
        @click="printPdf"
      >
        Print
      </UButton>
    </div>

    <iframe
      v-if="!externalViewer"
      id="waiver-pdf-frame"
      :src="src"
      title="Waiver PDF"
      class="h-[calc(100dvh-11rem)] min-h-[36rem] w-full rounded-xl border border-stone-200 bg-white"
    />
  </div>
</template>
