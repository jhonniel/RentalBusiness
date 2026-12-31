<script setup lang="ts">
import type { OwnReferralResponse } from '~/types/referral'
import { invitePath, isInviteCode, normalizeInviteCode, rememberInviteCode } from '~/utils/referral'

definePageMeta({
  layout: 'default',
})

const route = useRoute()
const code = computed(() => normalizeInviteCode(route.params.code))
const { data, pending } = await useFetch<{ valid: boolean }>(() => `/api/referrals/${code.value}`, {
  immediate: isInviteCode(code.value),
})

useSiteMeta({
  title: 'Join JRY Rentals',
  path: invitePath(code.value || 'invite'),
})

const { isAuthenticated, profile, authHeaders } = useAuth()
const checking = computed(() => pending.value)
const valid = computed(() => Boolean(data.value?.valid))

watchEffect(() => {
  if (valid.value) {
    rememberInviteCode(code.value)
  }
})

watch([isAuthenticated, valid], async ([signedIn, inviteOk]) => {
  if (!signedIn || !inviteOk || profile.value?.role === 'admin') {
    return
  }

  rememberInviteCode(code.value)
  try {
    const referral = await $fetch<OwnReferralResponse>('/api/auth/referral', {
      headers: authHeaders(),
    })
    if (referral.needsPrompt) {
      await navigateTo('/join-referral')
    }
  }
  catch {
    // Stay on the invite page when the referral check is unavailable.
  }
}, { immediate: true })

async function continueJoin() {
  rememberInviteCode(code.value)
  await navigateTo({
    path: '/register',
    query: { ref: code.value },
  })
}
</script>

<template>
  <section class="mx-auto flex w-full max-w-xl flex-1 flex-col px-4 py-12 sm:px-6">
    <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5c6a64]">
      Invite
    </p>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight text-[#12201a]">
      Join JRY Rentals
    </h1>
    <p class="mt-3 text-sm leading-6 text-[#5c6a64]">
      A friend invited you. Create an account, then confirm the referral code after you sign in.
    </p>

    <div
      v-if="checking"
      class="mt-8 h-32 animate-pulse rounded-2xl bg-white"
    />

    <div
      v-else-if="!isInviteCode(code) || !valid"
      class="mt-8 rounded-2xl border border-[#12201a]/10 bg-white p-5"
    >
      <p class="text-sm text-[#12201a]">
        This invite link is not available. You can still create an account and enter a referral code after you sign in.
      </p>
      <UButton
        class="mt-4 rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
        to="/register"
      >
        Create an account
      </UButton>
    </div>

    <div
      v-else
      class="mt-8 rounded-2xl border border-[#12201a]/10 bg-white p-5"
    >
      <p class="text-xs font-medium uppercase tracking-wide text-[#5c6a64]">
        Referral code
      </p>
      <p class="mt-1 font-mono text-2xl font-semibold tracking-[0.2em] text-[#12201a]">
        {{ code }}
      </p>
      <p
        v-if="isAuthenticated && profile?.role === 'admin'"
        class="mt-4 text-sm text-[#5c6a64]"
      >
        Staff accounts already belong to the shop. Share this invite with a new customer instead.
      </p>
      <p
        v-else-if="isAuthenticated"
        class="mt-4 text-sm text-[#5c6a64]"
      >
        Opening the referral step for this account.
      </p>
      <UButton
        v-else
        class="mt-5 rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
        @click="continueJoin"
      >
        Continue to join
      </UButton>
    </div>
  </section>
</template>
