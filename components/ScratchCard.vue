<script setup lang="ts">
/**
 * Scratch-off cover. The slot content sits under a gold foil that the visitor
 * rubs away with a finger or the mouse. Once enough is cleared the rest fades out.
 */
const props = withDefaults(defineProps<{
  /** Words printed on the foil. */
  hint?: string
}>(), {
  hint: 'Scratch here',
})

/** True once the content is uncovered. Set it to true to skip the foil (already scratched earlier). */
const revealed = defineModel<boolean>('revealed', { default: false })

const emit = defineEmits<{
  /** The visitor uncovered the content just now (not sent when it starts revealed). */
  scratched: []
}>()

const BRUSH = 38
/** Share of the foil that must be rubbed away before the rest clears by itself. */
const CLEAR_AT = 0.45
const FADE_MS = 350

const surface = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
// loading: nothing painted yet, content stays hidden so the code never flashes.
const state = ref<'loading' | 'covered' | 'clearing' | 'revealed'>(revealed.value ? 'revealed' : 'loading')

let context: CanvasRenderingContext2D | null = null
let painted = { width: 0, height: 0 }
let last: { x: number, y: number } | null = null
let lastMeasure = 0
let fadeTimer: ReturnType<typeof setTimeout> | null = null

function paintFoil() {
  const target = canvas.value
  const box = surface.value
  if (!target || !box) {
    return
  }
  // Layout size, not the on-screen box: a parent that is mid-animation (scaled or tilted) must not shrink the foil.
  const width = box.offsetWidth
  const height = box.offsetHeight
  if (!width || !height) {
    return
  }

  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  target.width = Math.round(width * ratio)
  target.height = Math.round(height * ratio)
  context = target.getContext('2d', { willReadFrequently: true })
  if (!context) {
    // No canvas support: show the content instead of leaving it hidden.
    state.value = 'revealed'
    revealed.value = true
    return
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.globalCompositeOperation = 'source-over'

  const foil = context.createLinearGradient(0, 0, width, height)
  foil.addColorStop(0, '#f7e3a1')
  foil.addColorStop(0.28, '#e3ad3a')
  foil.addColorStop(0.5, '#fff4c8')
  foil.addColorStop(0.72, '#d79f2c')
  foil.addColorStop(1, '#f3d374')
  context.fillStyle = foil
  context.fillRect(0, 0, width, height)

  context.globalAlpha = 0.2
  context.strokeStyle = '#ffffff'
  context.lineWidth = 5
  for (let x = -height; x < width; x += 20) {
    context.beginPath()
    context.moveTo(x, height)
    context.lineTo(x + height, 0)
    context.stroke()
  }
  context.globalAlpha = 1

  context.fillStyle = '#5b3d05'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.font = '700 15px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  if ('letterSpacing' in context) {
    (context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '3px'
  }
  context.fillText(`✦  ${props.hint.toUpperCase()}  ✦`, width / 2, height / 2, width - 24)

  painted = { width, height }
  state.value = 'covered'
}

function pointOf(event: PointerEvent) {
  const rect = canvas.value!.getBoundingClientRect()
  // The foil is painted in layout pixels; a scaled parent shows it at another size on screen.
  const scaleX = rect.width && painted.width ? painted.width / rect.width : 1
  const scaleY = rect.height && painted.height ? painted.height / rect.height : 1
  return { x: (event.clientX - rect.left) * scaleX, y: (event.clientY - rect.top) * scaleY }
}

function rub(from: { x: number, y: number }, to: { x: number, y: number }) {
  if (!context) {
    return
  }
  context.globalCompositeOperation = 'destination-out'
  context.lineWidth = BRUSH
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.beginPath()
  context.moveTo(from.x, from.y)
  // A tap has no length, so nudge the end to still rub off a dot.
  context.lineTo(to.x + 0.01, to.y)
  context.stroke()
}

function clearedShare() {
  const target = canvas.value
  if (!context || !target || !target.width || !target.height) {
    return 0
  }
  const { data } = context.getImageData(0, 0, target.width, target.height)
  // Every 8th pixel in each direction is plenty to judge progress.
  const step = 8
  let seen = 0
  let cleared = 0
  for (let y = 0; y < target.height; y += step) {
    for (let x = 0; x < target.width; x += step) {
      seen += 1
      if (data[(y * target.width + x) * 4 + 3]! < 40) {
        cleared += 1
      }
    }
  }
  return seen ? cleared / seen : 0
}

function reveal() {
  if (state.value !== 'covered') {
    return
  }
  last = null
  state.value = 'clearing'
  revealed.value = true
  emit('scratched')
  fadeTimer = setTimeout(() => {
    state.value = 'revealed'
  }, FADE_MS)
}

function checkProgress(force = false) {
  const now = performance.now()
  if (!force && now - lastMeasure < 120) {
    return
  }
  lastMeasure = now
  if (clearedShare() >= CLEAR_AT) {
    reveal()
  }
}

function onPointerDown(event: PointerEvent) {
  if (state.value !== 'covered') {
    return
  }
  try {
    // Keeps the stroke going when the finger slides off the foil.
    canvas.value?.setPointerCapture(event.pointerId)
  }
  catch {
    // Capture is a nicety; scratching works without it.
  }
  last = pointOf(event)
  rub(last, last)
}

function onPointerMove(event: PointerEvent) {
  if (!last || state.value !== 'covered') {
    return
  }
  const next = pointOf(event)
  rub(last, next)
  last = next
  checkProgress()
}

function onPointerUp() {
  if (!last) {
    return
  }
  last = null
  checkProgress(true)
}

onMounted(() => {
  if (state.value === 'loading') {
    paintFoil()
  }
})

// Phone rotation or a late layout change: repaint so the foil still covers everything.
useResizeObserver(surface, () => {
  const box = surface.value
  if (!box || (state.value !== 'loading' && state.value !== 'covered')) {
    return
  }
  if (Math.abs(box.offsetWidth - painted.width) > 1 || Math.abs(box.offsetHeight - painted.height) > 1) {
    paintFoil()
  }
})

// The page can mark it revealed from outside (scratched on an earlier visit).
watch(revealed, (value) => {
  if (value && (state.value === 'loading' || state.value === 'covered')) {
    state.value = 'revealed'
  }
})

onBeforeUnmount(() => {
  if (fadeTimer) {
    clearTimeout(fadeTimer)
  }
})
</script>

<template>
  <div>
    <div
      ref="surface"
      class="relative overflow-hidden rounded-xl"
    >
      <div
        :class="state === 'loading' ? 'invisible' : ''"
        :aria-hidden="state === 'revealed' || state === 'clearing' ? undefined : 'true'"
      >
        <slot />
      </div>
      <canvas
        v-if="state !== 'revealed'"
        ref="canvas"
        class="absolute inset-0 h-full w-full cursor-pointer touch-none select-none transition-opacity ease-out"
        :class="state === 'clearing' ? 'pointer-events-none opacity-0' : ''"
        :style="{ transitionDuration: `${FADE_MS}ms` }"
        aria-hidden="true"
        @pointerdown.prevent="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      />
    </div>
    <button
      v-if="state === 'covered'"
      type="button"
      class="mt-2 text-xs font-medium text-[#12201a]/60 underline underline-offset-4 hover:text-[#12201a]"
      @click="reveal"
    >
      Reveal without scratching
    </button>
  </div>
</template>
