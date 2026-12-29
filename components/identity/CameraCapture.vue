<script lang="ts">
const cameraStops = new Set<() => void>()
</script>

<script setup lang="ts">
// Module-scoped cameraStops lives in the first script block.
/* eslint-disable import/first */
import { identityGovernmentIdError, rememberCapturedIdAspect, scanGovernmentIdVideo } from '~/utils/browser-id-card'
import { identityFileBlurError } from '~/utils/browser-image-blur'
import { ID_CARD_MISSING_MESSAGE, ID_PREVIEW_ASPECT, governmentIdLiveHint, lerpQuad, type NormalizedPoint, type NormalizedRect } from '~/utils/id-card-detect'
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'
/* eslint-enable import/first */

const props = defineProps<{
  facing: 'user' | 'environment'
  disabled?: boolean
  modelValue: File | null
}>()

const emit = defineEmits<{
  'update:modelValue': [file: File | null]
}>()

const videoRef = ref<HTMLVideoElement | null>(null)
const live = ref(false)
const cameraOpen = ref(false)
const checking = ref(false)
const errorMessage = ref('')
const previewUrl = ref('')
const previewOpen = ref(false)
const previewRejected = ref(false)
const idStatus = ref<'idle' | 'missing' | 'blurry' | 'ready'>('idle')
const idHint = ref('Place the whole ID inside the frame')
const idBox = ref<NormalizedRect | null>(null)
const idQuad = ref<NormalizedPoint[] | null>(null)
let stream: MediaStream | null = null
let session = 0
let captureSession = 0
let scanTimer: ReturnType<typeof setInterval> | null = null
let trackFrame = 0
let targetQuad: NormalizedPoint[] | null = null
let missedTracks = 0
let lastScanAt = 0

const guideKind = computed(() => props.facing === 'user' ? 'selfie' : 'id')
const photoLabel = computed(() => props.facing === 'user' ? 'selfie holding the ID' : 'government ID')
const photoTitle = computed(() => props.facing === 'user' ? 'Selfie with your ID' : 'Government ID')
const photoAlt = computed(() => props.facing === 'user' ? 'Captured selfie with your ID' : 'Captured government ID')
const photoViewLabel = computed(() => props.facing === 'user' ? 'View selfie with your ID larger' : 'View government ID photo larger')
const isIdCamera = computed(() => props.facing !== 'user')
const cameraFullscreen = useMediaQuery('(max-width: 639px)')
const cameraModalUi = computed(() => ({
  overlay: 'z-[60]',
  content: cameraFullscreen.value
    ? 'z-[70] flex h-dvh max-h-none w-full max-w-none flex-col rounded-none'
    : `${modalContentFit('max-w-4xl')} z-[70]`,
  body: cameraFullscreen.value ? 'flex min-h-0 flex-1 flex-col overflow-hidden p-0' : undefined,
  footer: MODAL_FOOTER_SAFE,
}))
const previewModalUi = computed(() => ({
  overlay: 'z-[60]',
  content: cameraFullscreen.value
    ? 'z-[70] flex h-dvh max-h-none w-full max-w-none flex-col rounded-none'
    : `${modalContentFit('max-w-3xl')} z-[70]`,
  body: cameraFullscreen.value ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : undefined,
}))

function livePreviewAspect() {
  const video = videoRef.value
  if (video?.clientWidth && video.clientHeight) {
    return video.clientWidth / video.clientHeight
  }
  return ID_PREVIEW_ASPECT
}

function setPreview(file: File | null) {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }
  previewUrl.value = file ? URL.createObjectURL(file) : ''
}

watch(() => props.modelValue, (file) => {
  if (file) {
    previewRejected.value = false
    setPreview(file)
    return
  }
  if (!previewRejected.value) {
    setPreview(null)
    previewOpen.value = false
  }
}, { immediate: true })

onBeforeUnmount(() => {
  stopCamera()
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = ''
  }
})

function claimCamera() {
  for (const stop of [...cameraStops]) {
    if (stop !== stopCamera) {
      stop()
    }
  }
  cameraStops.add(stopCamera)
}

function stopIdScan() {
  if (scanTimer) {
    clearInterval(scanTimer)
    scanTimer = null
  }
  if (trackFrame) {
    cancelAnimationFrame(trackFrame)
    trackFrame = 0
  }
  idStatus.value = 'idle'
  idHint.value = 'Place the whole ID inside the frame'
  idBox.value = null
  idQuad.value = null
  targetQuad = null
  missedTracks = 0
  lastScanAt = 0
}

function stopCamera() {
  session += 1
  stopIdScan()
  stream?.getTracks().forEach(track => track.stop())
  stream = null
  if (videoRef.value) {
    videoRef.value.srcObject = null
  }
  live.value = false
  cameraOpen.value = false
  cameraStops.delete(stopCamera)
}

watch(cameraOpen, (open) => {
  if (!open && (live.value || stream)) {
    stopCamera()
  }
})

function scanLiveId() {
  const video = videoRef.value
  if (!isIdCamera.value || !video) {
    return
  }

  try {
    const scan = scanGovernmentIdVideo(video, livePreviewAspect())
    if (!scan) {
      return
    }

    idHint.value = governmentIdLiveHint(scan)
    idStatus.value = !scan.quad ? 'missing' : !scan.inFrame ? 'missing' : scan.blurry ? 'blurry' : 'ready'
    if (scan.quad) {
      missedTracks = 0
      targetQuad = scan.quad
      idBox.value = scan.box
    }
    else {
      missedTracks += 1
      if (missedTracks > 5) {
        targetQuad = null
        idQuad.value = null
        idBox.value = null
      }
    }
  }
  catch {
    idStatus.value = 'missing'
    idHint.value = 'Place the whole ID inside the frame'
    idBox.value = null
    idQuad.value = null
    targetQuad = null
  }
}

function trackLiveId(now: number) {
  if (!isIdCamera.value || !live.value) {
    trackFrame = 0
    return
  }

  if (now - lastScanAt >= 80) {
    lastScanAt = now
    scanLiveId()
  }

  if (targetQuad) {
    idQuad.value = lerpQuad(idQuad.value, targetQuad)
  }

  trackFrame = requestAnimationFrame(trackLiveId)
}

function startIdScan() {
  stopIdScan()
  if (!isIdCamera.value) {
    return
  }
  scanLiveId()
  trackFrame = requestAnimationFrame(trackLiveId)
}

async function openCamera() {
  errorMessage.value = ''
  if (import.meta.server || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    errorMessage.value = 'This browser cannot open the camera. Use a phone browser and allow camera access.'
    return
  }

  stopCamera()
  const current = ++session
  claimCamera()
  previewOpen.value = false
  cameraOpen.value = true
  await nextTick()
  await nextTick()

  try {
    const next = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: props.facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    })
    if (current !== session) {
      next.getTracks().forEach(track => track.stop())
      return
    }

    stream = next
    live.value = true
    await nextTick()
    let video = videoRef.value
    if (!video) {
      await nextTick()
      video = videoRef.value
    }
    if (!video) {
      stopCamera()
      return
    }
    video.srcObject = next
    await video.play()
    startIdScan()
  }
  catch {
    if (current === session) {
      errorMessage.value = 'Allow camera access to take this photo.'
      stopCamera()
    }
  }
}

async function capture() {
  const video = videoRef.value
  if (!video?.videoWidth) {
    errorMessage.value = 'The camera is still starting. Try again in a moment.'
    return
  }

  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const context = canvas.getContext('2d')
  if (!context) {
    errorMessage.value = 'We could not take that photo.'
    return
  }

  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  let blob: Blob | null = null
  try {
    blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
  }
  catch {
    blob = null
  }
  if (!blob) {
    errorMessage.value = 'We could not take that photo.'
    return
  }

  const name = props.facing === 'user' ? 'selfie.jpg' : 'government-id.jpg'
  const file = new File([blob], name, { type: 'image/jpeg' })

  const capturedAspect = livePreviewAspect()
  stopCamera()
  const currentCapture = ++captureSession
  previewRejected.value = false
  errorMessage.value = ''
  setPreview(file)
  checking.value = true
  previewOpen.value = true

  let photoError: string | null = null
  try {
    photoError = isIdCamera.value
      ? await identityGovernmentIdError(file, capturedAspect)
      : await identityFileBlurError(file, photoLabel.value)
  }
  catch {
    photoError = isIdCamera.value
      ? ID_CARD_MISSING_MESSAGE
      : `This ${photoLabel.value} photo could not be checked. Take it again.`
  }

  if (currentCapture !== captureSession) {
    return
  }

  checking.value = false

  if (photoError) {
    errorMessage.value = photoError
    previewRejected.value = true
    if (props.modelValue) {
      emit('update:modelValue', null)
    }
    return
  }

  previewRejected.value = false
  if (isIdCamera.value) {
    rememberCapturedIdAspect(file, capturedAspect)
  }
  emit('update:modelValue', file)
}

function retake() {
  captureSession += 1
  checking.value = false
  previewRejected.value = false
  previewOpen.value = false
  setPreview(null)
  emit('update:modelValue', null)
  openCamera()
}

function useCapturedPhoto() {
  if (previewRejected.value) {
    return
  }
  previewOpen.value = false
}
</script>

<template>
  <div class="mt-4">
    <div
      v-if="!previewUrl && !cameraOpen"
      class="w-full"
    >
      <div class="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-dashed border-stone-300 bg-stone-50">
        <IdentityCaptureGuide
          :kind="guideKind"
          tone="light"
        />
        <UIcon
          v-if="facing !== 'user'"
          name="i-lucide-id-card"
          class="absolute left-1/2 top-1/2 z-10 size-8 -translate-x-1/2 -translate-y-1/2 text-stone-400"
        />
      </div>
      <p class="mt-2 text-center text-sm text-stone-600">
        {{ facing === 'user'
          ? 'Fit your head and shoulders in the outline. Hold the ID beside your chin.'
          : 'Lay the ID flat in the frame. The camera checks that the card is there and sharp.' }}
      </p>
    </div>
    <div
      v-if="previewUrl && !cameraOpen"
      class="relative"
    >
      <button
        type="button"
        class="block w-full overflow-hidden rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#12201a]/30"
        :aria-label="photoViewLabel"
        @click="previewOpen = true"
      >
        <img
          :src="previewUrl"
          :alt="photoAlt"
          class="aspect-[4/3] w-full bg-stone-100 object-cover"
        >
      </button>
      <span
        v-if="modelValue"
        class="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm"
      >
        <UIcon
          name="i-lucide-check"
          class="size-3.5"
        />
        Photo ready
      </span>
      <span
        v-else-if="previewRejected"
        class="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-red-600 px-2.5 py-1 text-xs font-medium text-white shadow-sm"
      >
        Retake needed
      </span>
    </div>

    <UModal
      v-model:open="cameraOpen"
      :title="photoTitle"
      :fullscreen="cameraFullscreen"
      :transition="false"
      :ui="cameraModalUi"
    >
      <template #body>
        <div
          class="relative overflow-hidden bg-stone-900"
          :class="cameraFullscreen ? 'h-[calc(100dvh-12.5rem)] min-h-0 flex-1' : 'rounded-xl'"
        >
          <video
            ref="videoRef"
            autoplay
            muted
            playsinline
            class="w-full object-cover"
            :class="[
              cameraFullscreen ? 'absolute inset-0 h-full' : 'mx-auto aspect-[4/3] max-h-[70vh]',
              facing === 'user' ? '-scale-x-100' : '',
            ]"
          />
          <IdentityCaptureGuide
            :kind="guideKind"
            live
            :status="isIdCamera ? idStatus : 'idle'"
            :hint="isIdCamera ? idHint : ''"
            :box="isIdCamera ? idBox : null"
            :quad="isIdCamera ? idQuad : null"
          />
        </div>
        <p
          v-if="errorMessage"
          class="mt-3 text-sm text-red-700"
        >
          {{ errorMessage }}
        </p>
      </template>
      <template #footer>
        <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            class="w-full justify-center rounded-full sm:w-auto"
            @click="stopCamera"
          >
            Close camera
          </UButton>
          <UButton
            type="button"
            class="w-full justify-center rounded-full sm:w-auto"
            :disabled="disabled || checking || !live"
            :loading="checking"
            icon="i-lucide-aperture"
            @click="capture"
          >
            Capture photo
          </UButton>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="previewOpen"
      :title="photoTitle"
      :fullscreen="cameraFullscreen"
      :transition="false"
      :ui="previewModalUi"
    >
      <template #body>
        <img
          v-if="previewUrl"
          :src="previewUrl"
          :alt="photoAlt"
          class="mx-auto w-full object-contain"
          :class="cameraFullscreen ? 'min-h-0 flex-1 rounded-none' : 'max-h-[75vh] rounded-lg'"
        >
        <p
          v-if="checking"
          class="mt-3 text-sm text-stone-600"
        >
          Checking this photo…
        </p>
        <p
          v-else-if="previewRejected && errorMessage"
          class="mt-3 text-sm text-red-700"
        >
          {{ errorMessage }}
        </p>
      </template>
      <template #footer>
        <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            type="button"
            color="neutral"
            variant="outline"
            class="w-full justify-center rounded-full sm:w-auto"
            :disabled="disabled"
            icon="i-lucide-rotate-ccw"
            @click="retake"
          >
            Retake
          </UButton>
          <UButton
            v-if="!previewRejected && !checking"
            type="button"
            class="w-full justify-center rounded-full sm:w-auto"
            @click="useCapturedPhoto"
          >
            Use this photo
          </UButton>
        </div>
      </template>
    </UModal>
    <p
      v-if="errorMessage && !previewOpen && !cameraOpen"
      class="mt-3 text-sm text-red-700"
    >
      {{ errorMessage }}
    </p>

    <div class="mt-3 flex flex-col gap-2 sm:flex-row">
      <UButton
        v-if="previewUrl && !cameraOpen"
        type="button"
        color="neutral"
        variant="outline"
        class="w-full justify-center rounded-full sm:w-auto"
        :disabled="disabled"
        icon="i-lucide-rotate-ccw"
        @click="retake"
      >
        Retake
      </UButton>
      <UButton
        v-else-if="!cameraOpen"
        type="button"
        class="w-full justify-center rounded-full sm:w-auto"
        :disabled="disabled"
        icon="i-lucide-camera"
        @click="openCamera"
      >
        Open camera
      </UButton>
    </div>
  </div>
</template>
