<script setup lang="ts">
import { profileAvatarSeed } from '~/utils/avatar'
import { multiavatarDataUrl, multiavatarSeed } from '~/utils/multiavatar'

const props = withDefaults(defineProps<{
  uuid?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  /** Chosen profile avatar. When omitted, the avatar loads the choice for this uuid. */
  avatarChoice?: string | null
  /** Full display name when first/last are not available (e.g. masked feedback). */
  name?: string | null
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /**
   * Set the badge on/off when the page already knows (lists, public feedback).
   * When omitted, AccountAvatar loads status for this uuid
   * (current user anywhere; admins can see it on other customers too).
   */
  returningClient?: boolean | null
  /** Same as `returningClient`, for the Commissioner badge (admin commissioner list). */
  commissioner?: boolean | null
}>(), {
  size: 'md',
  returningClient: null,
  commissioner: null,
})

const loadedChoice = useProfileAvatar(() => (props.avatarChoice !== undefined ? null : props.uuid))
const seed = computed(() => {
  const chosen = profileAvatarSeed(props.avatarChoice !== undefined ? props.avatarChoice : loadedChoice.choice.value)
  if (chosen) {
    return chosen
  }
  const fromParts = multiavatarSeed({
    uuid: props.uuid,
    email: props.email,
    firstName: props.firstName,
    lastName: props.lastName,
  })
  if (fromParts !== 'guest') {
    return fromParts
  }
  return multiavatarSeed(props.name)
})
const src = computed(() => multiavatarDataUrl(seed.value))

const label = computed(() => {
  const name = props.name?.trim()
    || [props.firstName, props.lastName].filter(Boolean).join(' ').trim()
  return name ? `${name} avatar` : 'Account avatar'
})

const sizeClass = computed(() => {
  if (props.size === 'sm') {
    return 'size-8'
  }
  if (props.size === 'lg') {
    return 'size-16'
  }
  if (props.size === 'xl') {
    return 'size-20'
  }
  return 'size-10'
})

const badgeClass = computed(() => {
  // Lower-right edge of the circle (between middle and bottom).
  if (props.size === 'sm') {
    return 'h-5 w-5 -right-2.5 -bottom-1.5'
  }
  if (props.size === 'lg') {
    return 'h-9 w-9 -right-3.5 -bottom-2.5'
  }
  if (props.size === 'xl') {
    return 'h-10 w-10 -right-4 -bottom-3'
  }
  return 'h-6 w-6 -right-3 -bottom-2'
})

// Only look the badges up when the page did not already say which one to show.
const badgesGiven = computed(() => props.returningClient !== null || props.commissioner !== null)
const loaded = useProfileBadges(() => (badgesGiven.value ? null : props.uuid))

// One badge sits on the avatar. A commissioner shows the Commissioner badge instead of Returning Client.
const badge = computed(() => {
  const commissioner = badgesGiven.value ? props.commissioner === true : loaded.commissioner.value
  if (commissioner) {
    return { src: '/badges/commissioner.png', label: 'Commissioner', height: 29 }
  }
  const returningClient = badgesGiven.value ? props.returningClient === true : loaded.returningClient.value
  return returningClient
    ? { src: '/badges/returning-client.png', label: 'Returning Client', height: 33 }
    : null
})
</script>

<template>
  <!-- Rounded so a ring class passed in by the page follows the circle. -->
  <span class="relative inline-flex shrink-0 overflow-visible rounded-full">
    <img
      :src="src"
      :alt="label"
      :class="[
        sizeClass,
        'rounded-full bg-[#f3f5f4] object-contain ring-1 ring-[#12201a]/10',
      ]"
      width="80"
      height="80"
      decoding="async"
    >
    <img
      v-if="badge"
      :key="badge.src"
      :src="badge.src"
      :alt="badge.label"
      :title="badge.label"
      :class="[
        badgeClass,
        'pointer-events-none absolute z-10 object-contain drop-shadow-sm',
      ]"
      width="36"
      :height="badge.height"
      loading="lazy"
      decoding="async"
    >
  </span>
</template>
