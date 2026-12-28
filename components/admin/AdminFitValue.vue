<script setup lang="ts">
const props = withDefaults(defineProps<{
  value: string
  fitValue?: string
  wide?: boolean
  large?: boolean
}>(), {
  fitValue: undefined,
  wide: false,
  large: false,
})

const emit = defineEmits<{
  fit: [size: string]
}>()

defineOptions({
  inheritAttrs: false,
})

const box = ref<HTMLElement | null>(null)
const probe = ref<HTMLElement | null>(null)
const fontSize = ref<string>()
const wrap = ref(false)

const sizeClass = computed(() => props.large ? 'text-5xl sm:text-6xl' : props.wide ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl')

function fit() {
  const container = box.value
  const sample = probe.value
  if (!container || !sample) {
    return
  }

  const available = container.clientWidth
  if (available <= 0) {
    return
  }

  sample.style.fontSize = ''
  const max = Number.parseFloat(getComputedStyle(sample).fontSize) || (props.large ? 48 : props.wide ? 30 : 20)
  const min = 10
  let size = max
  sample.style.fontSize = `${size}px`

  while (sample.scrollWidth > available && size > min) {
    size -= 0.5
    sample.style.fontSize = `${size}px`
  }

  wrap.value = sample.scrollWidth > available
  fontSize.value = `${size}px`
  emit('fit', fontSize.value)
}

useResizeObserver(box, () => {
  fit()
})

watch(() => [props.value, props.fitValue, props.wide, props.large] as const, () => {
  nextTick(fit)
})

onMounted(() => {
  nextTick(fit)
})
</script>

<template>
  <div
    ref="box"
    class="relative min-w-0"
  >
    <span
      ref="probe"
      aria-hidden="true"
      class="invisible absolute left-0 top-0 whitespace-nowrap font-semibold tabular-nums tracking-tight"
      :class="sizeClass"
    >
      {{ fitValue || value }}
    </span>
    <p
      class="font-semibold tabular-nums tracking-tight"
      :class="[
        sizeClass,
        wrap ? 'break-all' : 'whitespace-nowrap',
        $attrs.class,
      ]"
      :style="fontSize ? { fontSize } : undefined"
    >
      <slot>{{ value }}</slot>
    </p>
  </div>
</template>
