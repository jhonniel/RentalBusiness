<script setup lang="ts">
import { PROFILE_AVATAR_CHOICES, profileAvatarSeed } from '~/utils/avatar'
import { multiavatarDataUrl } from '~/utils/multiavatar'
import { rememberProfileAvatar } from '~/composables/useProfileAvatar'

const props = defineProps<{
  uuid?: string | null
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  avatarChoice?: string | null
}>()

const { refreshProfile, authHeaders } = useAuth()
const toast = useToast()
const pending = ref(false)
const error = ref('')
const picking = ref(false)
const selected = ref<string | null>(props.avatarChoice ?? null)

watch(() => props.avatarChoice, (value) => {
  if (!pending.value) {
    selected.value = value ?? null
  }
})

async function saveChoice(choice: string | null) {
  pending.value = true
  error.value = ''
  try {
    const request = $fetch as (
      url: string,
      opts?: { method?: string, headers?: Record<string, string>, body?: { choice: string | null } },
    ) => Promise<{ choice?: string | null }>
    const result = await request('/api/auth/avatar', {
      method: 'PATCH',
      headers: authHeaders(),
      body: { choice },
    })
    selected.value = result.choice ?? null
    if (props.uuid) {
      rememberProfileAvatar(props.uuid, selected.value)
    }
    await refreshProfile()
    picking.value = false
    toast.add({ title: 'Avatar updated', color: 'success' })
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    error.value = payload?.message || 'We could not save that avatar.'
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="flex w-full min-w-0 flex-col items-start gap-3 sm:max-w-md">
    <button
      type="button"
      class="relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12201a]/30"
      :disabled="pending"
      aria-label="Choose profile avatar"
      @click="picking = !picking"
    >
      <AccountAvatar
        :uuid="uuid"
        :email="email"
        :first-name="firstName"
        :last-name="lastName"
        :avatar-choice="selected"
        size="lg"
      />
    </button>

    <div class="flex flex-wrap gap-2">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        class="rounded-full"
        :disabled="pending"
        @click="picking = !picking"
      >
        {{ picking ? 'Close avatars' : 'Choose avatar' }}
      </UButton>
      <UButton
        v-if="selected"
        color="neutral"
        variant="ghost"
        size="sm"
        :disabled="pending"
        @click="saveChoice(null)"
      >
        Use default avatar
      </UButton>
    </div>

    <div
      v-if="picking"
      class="grid w-full grid-cols-4 gap-2 sm:grid-cols-8"
    >
      <button
        v-for="choice in PROFILE_AVATAR_CHOICES"
        :key="choice.id"
        type="button"
        class="rounded-full p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12201a]/30"
        :class="selected === choice.id ? 'ring-2 ring-[#12201a]' : 'ring-1 ring-[#12201a]/10'"
        :disabled="pending"
        :aria-label="`Use avatar ${choice.id}`"
        :aria-pressed="selected === choice.id"
        @click="saveChoice(choice.id)"
      >
        <img
          :src="multiavatarDataUrl(profileAvatarSeed(choice.id) || choice.seed)"
          alt=""
          class="size-12 rounded-full bg-[#f3f5f4] object-contain"
          width="48"
          height="48"
        >
      </button>
    </div>

    <p
      v-if="error"
      class="text-xs text-red-700"
    >
      {{ error }}
    </p>
  </div>
</template>
