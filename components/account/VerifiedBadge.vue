<script setup lang="ts">
import type { VerifiedTier } from '~/utils/customer-badges'

const props = withDefaults(defineProps<{
  /** Profile uuid of the customer whose name this badge follows. */
  uuid?: string | null
  /**
   * Set the badge on/off when the page already knows (lists, public feedback).
   * When omitted, the badge loads status for the uuid.
   */
  verified?: boolean | null
  /** Colour to use with `verified`: blue (1 booking), green (2 to 4), gold (5 or more). */
  tier?: VerifiedTier | null
  size?: 'sm' | 'md' | 'lg'
}>(), {
  size: 'md',
  verified: null,
  tier: null,
})

// Only look the badge up when the page did not already say whether to show it.
const { verifiedClient: loadedBadge, verifiedTier: loadedTier } = useProfileBadges(() => (props.verified === null ? props.uuid : null))
const verifiedClient = computed(() => (props.verified === null ? loadedBadge.value : props.verified))

const PALETTES: Record<VerifiedTier, { light: string, mid: string, dark: string, glow: string, label: string }> = {
  blue: { light: '#60a5fa', mid: '#2563eb', dark: '#1d4ed8', glow: 'rgb(37 99 235 / 0.55)', label: 'Verified client' },
  green: { light: '#4ade80', mid: '#16a34a', dark: '#15803d', glow: 'rgb(22 163 74 / 0.55)', label: 'Verified client · 2 to 4 bookings' },
  gold: { light: '#fde047', mid: '#eab308', dark: '#b45309', glow: 'rgb(234 179 8 / 0.65)', label: 'Verified client · 5 or more bookings' },
}
const palette = computed(() => PALETTES[(props.verified === null ? loadedTier.value : props.tier) ?? 'blue'])

// Gradient and clip ids must be unique per badge, since several can be on one page.
const id = useId()
const fillId = `${id}-fill`
const glareId = `${id}-glare`
const shineId = `${id}-shine`
const clipId = `${id}-clip`

const sizeClass = computed(() => {
  if (props.size === 'sm') {
    return 'size-3.5'
  }
  if (props.size === 'lg') {
    return 'size-5'
  }
  return 'size-4'
})

const BADGE_PATH = 'M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z'
</script>

<template>
  <svg
    v-if="verifiedClient"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    role="img"
    :aria-label="palette.label"
    :class="[sizeClass, 'verified-badge inline-block shrink-0 align-[-0.15em]']"
    :style="{ '--verified-badge-glow': palette.glow }"
  >
    <title>{{ palette.label }} · approved by JRY Rentals</title>
    <defs>
      <linearGradient
        :id="fillId"
        x1="4"
        y1="2"
        x2="20"
        y2="22"
        gradientUnits="userSpaceOnUse"
      >
        <stop
          offset="0"
          :stop-color="palette.light"
        />
        <stop
          offset="0.55"
          :stop-color="palette.mid"
        />
        <stop
          offset="1"
          :stop-color="palette.dark"
        />
      </linearGradient>
      <linearGradient
        :id="glareId"
        x1="0"
        y1="0"
        x2="1"
        y2="0"
      >
        <stop
          offset="0"
          stop-color="#fff"
          stop-opacity="0"
        />
        <stop
          offset="0.5"
          stop-color="#fff"
          stop-opacity="0.8"
        />
        <stop
          offset="1"
          stop-color="#fff"
          stop-opacity="0"
        />
      </linearGradient>
      <linearGradient
        :id="shineId"
        x1="0"
        y1="0"
        x2="0"
        y2="1"
      >
        <stop
          offset="0"
          stop-color="#fff"
          stop-opacity="0.38"
        />
        <stop
          offset="1"
          stop-color="#fff"
          stop-opacity="0"
        />
      </linearGradient>
      <clipPath :id="clipId">
        <path :d="BADGE_PATH" />
      </clipPath>
    </defs>

    <path
      :d="BADGE_PATH"
      :fill="`url(#${fillId})`"
    />
    <g :clip-path="`url(#${clipId})`">
      <!-- Soft fixed highlight that fades out from the top. -->
      <rect
        x="0"
        y="0"
        width="24"
        height="13"
        :fill="`url(#${shineId})`"
      />
      <!-- Glare that sweeps across the badge. -->
      <g transform="rotate(24 12 12)">
        <rect
          class="verified-badge__glare"
          x="-9"
          y="-4"
          width="7"
          height="32"
          :fill="`url(#${glareId})`"
        />
      </g>
    </g>
    <path
      d="m8.6 12.2 2.3 2.3 4.5-4.6"
      fill="none"
      stroke="#fff"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>

<style scoped>
.verified-badge {
  filter: drop-shadow(0 0 2px var(--verified-badge-glow, rgb(37 99 235 / 0.55)));
}

.verified-badge__glare {
  animation: verified-badge-glare 2.8s ease-in-out infinite;
}

@keyframes verified-badge-glare {
  0%,
  45% {
    transform: translateX(0);
  }

  100% {
    transform: translateX(40px);
  }
}

@media (prefers-reduced-motion: reduce) {
  /* No sweep: the fixed highlight still gives the badge its shine. */
  .verified-badge__glare {
    animation: none;
  }
}
</style>
