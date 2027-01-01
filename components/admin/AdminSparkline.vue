<script setup lang="ts">
const props = withDefaults(defineProps<{
  values: number[]
  color?: string
}>(), {
  color: '#2563eb',
})

const WIDTH = 160
const HEIGHT = 36

const path = computed(() => {
  const values = props.values.length ? props.values : [0]
  const max = Math.max(...values, 1)
  const min = Math.min(...values, 0)
  const span = Math.max(max - min, 1)
  return values.map((value, index) => {
    const x = values.length === 1 ? WIDTH / 2 : (index / (values.length - 1)) * WIDTH
    const y = HEIGHT - 4 - ((value - min) / span) * (HEIGHT - 8)
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
  }).join(' ')
})

const area = computed(() => `${path.value} L${WIDTH} ${HEIGHT} L0 ${HEIGHT} Z`)
const uid = useId()
</script>

<template>
  <svg
    class="h-6 w-full"
    :viewBox="`0 0 ${WIDTH} ${HEIGHT}`"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient
        :id="uid"
        x1="0"
        x2="0"
        y1="0"
        y2="1"
      >
        <stop
          offset="0%"
          :stop-color="color"
          stop-opacity="0.28"
        />
        <stop
          offset="100%"
          :stop-color="color"
          stop-opacity="0"
        />
      </linearGradient>
    </defs>
    <path
      :d="area"
      :fill="`url(#${uid})`"
    />
    <path
      :d="path"
      fill="none"
      :stroke="color"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
