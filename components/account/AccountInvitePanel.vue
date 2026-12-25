<script setup lang="ts">
import type { OwnReferralResponse } from '~/types/referral'
import { inviteShareMessage, inviteUrl } from '~/utils/referral'

const { session, authHeaders, profile } = useAuth()
const toast = useToast()
const data = ref<OwnReferralResponse | null>(null)
let loaded = false

async function load() {
  if (loaded || !import.meta.client || !session.value?.access_token) {
    return
  }
  loaded = true
  try {
    const request = $fetch as (url: string, opts?: { headers?: Record<string, string> }) => Promise<OwnReferralResponse>
    data.value = await request('/api/auth/referral', { headers: authHeaders() as Record<string, string> | undefined })
  }
  catch {
    loaded = false
  }
}

watch(() => session.value?.access_token, load, { immediate: true })

const canInvite = computed(() => profile.value?.role === 'customer' || profile.value?.role === 'commissioner')
const showPanel = computed(() => Boolean(data.value) && canInvite.value)

const link = computed(() => {
  if (!data.value?.inviteCode || !import.meta.client) {
    return ''
  }
  return inviteUrl(window.location.origin, data.value.inviteCode)
})

const shareMessage = computed(() => {
  if (!data.value?.inviteCode || !link.value) {
    return ''
  }
  return inviteShareMessage(data.value.inviteCode, link.value)
})

async function copy(value: string, label: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ title: `${label} copied`, color: 'success' })
  }
  catch {
    toast.add({ title: `Copy the ${label.toLowerCase()} yourself`, color: 'warning' })
  }
}

function copyCode() {
  if (!data.value?.inviteCode) {
    return
  }
  return copy(data.value.inviteCode, 'Code')
}

function copyInvite() {
  if (!shareMessage.value) {
    return
  }
  return copy(shareMessage.value, 'Invite')
}
</script>

<template>
  <section
    v-if="showPanel"
    class="account-panel mt-6 p-5 sm:p-6"
  >
    <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
      <UIcon
        name="i-lucide-user-plus"
        class="size-4 text-[#5c6a64]"
      />
      Invite a friend
    </h2>

    <template v-if="data?.inviteCode">
      <p class="mt-0.5 text-sm text-[#5c6a64]">
        Share your code or invite link. After they create an account and sign in, they can enter the code.
        <template v-if="data.ready && data.referrerReward">
          You get {{ data.referrerReward.label }} when they join.
        </template>
      </p>
      <div class="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <div>
          <p class="text-xs font-medium uppercase tracking-wide text-[#5c6a64]">
            Your code
          </p>
          <p class="mt-1 font-mono text-xl font-semibold tracking-[0.18em] text-[#12201a]">
            {{ data.inviteCode }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            color="neutral"
            variant="outline"
            class="rounded-full"
            @click="copyCode"
          >
            Copy code
          </UButton>
          <UButton
            class="rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
            @click="copyInvite"
          >
            Copy invite link
          </UButton>
        </div>
      </div>
      <p class="mt-3 text-xs text-[#5c6a64]">
        {{ data.referredCount }} successful {{ data.referredCount === 1 ? 'invite' : 'invites' }}
      </p>
    </template>

    <p
      v-else
      class="mt-0.5 text-sm text-[#5c6a64]"
    >
      Referral invites will appear here after the shop finishes the referral setup.
    </p>
  </section>
</template>
