<script setup lang="ts">
import { odometerDigitCount, odometerValue, odometerWheels } from '~/utils/odometer'

const props = withDefaults(defineProps<{
  value: number
  large?: boolean
  fontSize?: string
}>(), {
  large: false,
  fontSize: undefined,
})

const WHEEL = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0]
const ROLL_MS = 1400

const target = computed(() => odometerValue(props.value))
const digits = computed(() => odometerDigitCount(target.value))
const shown = ref(0)
const wheels = computed(() => odometerWheels(shown.value, digits.value))
let frame = 0

function roll(to: number) {
  cancelAnimationFrame(frame)
  const from = shown.value
  if (from === to || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    shown.value = to
    return
  }

  const start = performance.now()
  const step = (now: number) => {
    const progress = Math.min(1, (now - start) / ROLL_MS)
    const eased = 1 - (1 - progress) ** 3
    shown.value = progress < 1 ? from + (to - from) * eased : to
    if (progress < 1) {
      frame = requestAnimationFrame(step)
    }
  }
  frame = requestAnimationFrame(step)
}

const box = ref<HTMLElement | null>(null)
const meter = ref<HTMLElement | null>(null)
const fittedFont = ref<string>()

function fitMeter() {
  if (!props.fontSize || !box.value || !meter.value) {
    fittedFont.value = props.fontSize
    return
  }

  const available = box.value.clientWidth
  if (available <= 0) {
    return
  }

  let size = Number.parseFloat(props.fontSize)
  meter.value.style.fontSize = `${size}px`
  while (meter.value.scrollWidth > available && size > 10) {
    size -= 0.5
    meter.value.style.fontSize = `${size}px`
  }
  fittedFont.value = `${size}px`
}

watch(target, roll)
watch(() => [props.fontSize, digits.value] as const, () => {
  nextTick(fitMeter)
})
useResizeObserver(box, () => {
  fitMeter()
})
onMounted(() => {
  roll(target.value)
  nextTick(fitMeter)
})
onUnmounted(() => cancelAnimationFrame(frame))
</script>

<template>
  <div
    ref="box"
    class="odometer-box"
    :class="large ? 'odometer-box--large' : ''"
    role="img"
    :aria-label="String(target)"
  >
    <div
      ref="meter"
      class="odometer"
      :style="{ '--digits': digits, 'fontSize': fittedFont }"
      aria-hidden="true"
    >
      <span
        v-for="(position, index) in wheels"
        :key="index"
        class="odometer-wheel"
        :class="{ 'odometer-wheel--last': index === wheels.length - 1 }"
      >
        <span
          class="odometer-strip"
          :style="{ transform: `translateY(${-position * (100 / WHEEL.length)}%)` }"
        >
          <span
            v-for="(digit, slot) in WHEEL"
            :key="slot"
            class="odometer-digit"
          >{{ digit }}</span>
        </span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.odometer-box {
  container-type: inline-size;
  width: 100%;
  min-width: 0;
}

.odometer {
  /* Scale with the card so every digit stays visible. */
  font-size: min(1.5rem, calc(100cqw / (var(--digits) * 1.45 + 0.9)));
  display: inline-flex;
  gap: 0.18em;
  padding: 0.22em;
  border: 0.1em solid #1c1917;
  border-radius: 0.42em;
  background: #f5f1e8;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.odometer-box--large .odometer {
  font-size: min(2.75rem, calc(100cqw / (var(--digits) * 1.45 + 0.9)));
}

.odometer-wheel {
  position: relative;
  display: block;
  width: 1.2em;
  height: 1.7em;
  overflow: hidden;
  border-radius: 0.2em;
  background: #1c1917;
  color: #faf7f0;
}

.odometer-wheel--last {
  background: #e2572b;
}

.odometer-wheel::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom, rgb(0 0 0 / 0.35), transparent 28%, transparent 72%, rgb(0 0 0 / 0.35));
  pointer-events: none;
}

.odometer-strip {
  display: flex;
  flex-direction: column;
  will-change: transform;
}

.odometer-digit {
  display: flex;
  height: 1.7em;
  align-items: center;
  justify-content: center;
}
</style>
