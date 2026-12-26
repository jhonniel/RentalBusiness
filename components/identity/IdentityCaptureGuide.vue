<script setup lang="ts">
const props = withDefaults(defineProps<{
  kind: 'id' | 'selfie'
  live?: boolean
  tone?: 'light' | 'dark'
  status?: 'idle' | 'missing' | 'blurry' | 'ready'
  hint?: string
  box?: { x: number, y: number, width: number, height: number } | null
  quad?: Array<{ x: number, y: number }> | null
}>(), {
  live: false,
  tone: 'dark',
  status: 'idle',
  hint: '',
  box: null,
  quad: null,
})

const tracking = computed(() => props.kind === 'id' && props.live && Boolean(props.quad?.length === 4))
const idLiveHint = computed(() => props.hint || 'Place the whole ID inside the frame')
const idHintOneLine = computed(() => idLiveHint.value.length <= 36)
const trackPoints = computed(() => (props.quad ?? [])
  .map(point => `${point.x * 100},${point.y * 100}`)
  .join(' '))
const frameClass = computed(() => {
  if (props.kind === 'id' && props.status === 'ready') {
    return 'border-emerald-400'
  }
  if (props.kind === 'id' && props.status === 'blurry') {
    return 'border-amber-300'
  }
  return props.tone === 'light'
    ? 'border-stone-400'
    : 'border-white/90'
})
const overlayClass = computed(() => props.tone === 'light'
  ? 'shadow-[0_0_0_999px_rgba(28,25,23,0.06)]'
  : 'shadow-[0_0_0_999px_rgba(15,23,20,0.38)]')
const personStroke = computed(() => props.tone === 'light' ? '#78716c' : 'rgba(255,255,255,0.92)')
const personFill = computed(() => props.tone === 'light' ? 'rgba(120,113,108,0.08)' : 'rgba(255,255,255,0.08)')
const idStroke = computed(() => props.tone === 'light' ? '#d97706' : '#fde68a')
const idFill = computed(() => props.tone === 'light' ? 'rgba(217,119,6,0.08)' : 'rgba(253,230,138,0.10)')
</script>

<template>
  <div
    class="pointer-events-none absolute inset-0"
    aria-hidden="true"
  >
    <template v-if="kind === 'id'">
      <div
        v-if="!tracking"
        class="absolute inset-[12%] rounded-xl border-2 border-dashed"
        :class="[frameClass, overlayClass]"
      />
      <span
        v-if="!tracking"
        class="absolute left-[12%] top-[12%] size-5 border-l-2 border-t-2"
        :class="frameClass"
      />
      <span
        v-if="!tracking"
        class="absolute right-[12%] top-[12%] size-5 border-r-2 border-t-2"
        :class="frameClass"
      />
      <span
        v-if="!tracking"
        class="absolute bottom-[12%] left-[12%] size-5 border-b-2 border-l-2"
        :class="frameClass"
      />
      <span
        v-if="!tracking"
        class="absolute bottom-[12%] right-[12%] size-5 border-b-2 border-r-2"
        :class="frameClass"
      />
      <svg
        v-if="tracking"
        class="absolute inset-0 h-full w-full"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
      >
        <polygon
          :points="trackPoints"
          fill="#7dd3fc"
          fill-opacity="0.75"
          stroke="#7dd3fc"
          stroke-opacity="0.75"
          stroke-width="0.55"
          stroke-linejoin="round"
        />
      </svg>
      <p
        v-if="live"
        class="absolute inset-x-2 bottom-2 rounded-full bg-black/80 px-3 py-1.5 text-center text-[13px] font-semibold leading-none tracking-tight text-white shadow-sm sm:inset-x-4 sm:bottom-4 sm:rounded-2xl sm:px-5 sm:py-3 sm:text-lg sm:leading-snug sm:tracking-normal"
        :class="idHintOneLine ? 'whitespace-nowrap' : 'leading-snug'"
      >
        {{ idLiveHint }}
      </p>
    </template>
    <svg
      v-else
      class="absolute inset-0 h-full w-full"
      viewBox="0 0 400 300"
      fill="none"
      preserveAspectRatio="xMidYMid meet"
    >
      <path
        :fill="personFill"
        :stroke="personStroke"
        stroke-width="2.4"
        stroke-dasharray="7 5"
        stroke-linecap="round"
        stroke-linejoin="round"
        d="M132 8
           C176 8 208 40 210 86
           C228 88 234 112 216 126
           C210 152 190 170 164 178
           C158 184 156 192 156 200
           C156 214 176 224 204 234
           C246 248 270 270 278 292
           L10 292
           C18 270 42 248 84 234
           C112 224 132 214 132 200
           C132 192 130 184 124 178
           C98 170 78 152 72 126
           C54 112 60 88 78 86
           C80 40 108 8 132 8
           Z"
      />
      <rect
        :fill="idFill"
        :stroke="idStroke"
        stroke-width="2.4"
        stroke-dasharray="7 5"
        x="286"
        y="118"
        width="104"
        height="70"
        rx="8"
      />
      <rect
        :stroke="idStroke"
        stroke-width="1.6"
        x="296"
        y="130"
        width="22"
        height="30"
        rx="3"
      />
      <path
        :stroke="idStroke"
        stroke-width="1.6"
        stroke-linecap="round"
        d="M326 136 H378 M326 148 H370 M326 160 H362"
      />
    </svg>
    <p
      v-if="kind === 'selfie' && live"
      class="absolute inset-x-2 bottom-2 rounded-full bg-black/80 px-3 py-1.5 text-center text-[13px] font-semibold leading-none tracking-tight whitespace-nowrap text-white shadow-sm sm:inset-x-4 sm:bottom-4 sm:rounded-2xl sm:px-5 sm:py-3 sm:text-lg sm:leading-snug sm:tracking-normal"
    >
      <span class="sm:hidden">Head in outline · ID beside chin</span>
      <span class="hidden sm:inline">Head and shoulders in the outline · ID beside your chin</span>
    </p>
  </div>
</template>
