<script setup lang="ts">
import type { OwnReferralResponse } from '~/types/referral'
import { clearRememberedInviteCode, isInviteCode, normalizeInviteCode, readRememberedInviteCode, referralClaimSchema } from '~/utils/referral'
import { fieldErrors } from '~/utils/auth-validation'

definePageMeta({
  layout: 'auth',
  middleware: 'auth',
})

useSiteMeta({
  title: 'Referral code',
  path: '/join-referral',
})

const route = useRoute()
const { profile, refreshProfile, redirectAfterLogin, authHeaders } = useAuth()
const toast = useToast()

const { data, pending, error } = await useFetch<OwnReferralResponse>('/api/auth/referral', {
  headers: authHeaders(),
})

const form = reactive({
  code: '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)

onMounted(() => {
  const fromQuery = normalizeInviteCode(route.query.code)
  const remembered = readRememberedInviteCode()
  form.code = isInviteCode(fromQuery) ? fromQuery : remembered
})

watch(data, async (value) => {
  if (!value) {
    return
  }
  if (!value.needsPrompt) {
    await navigateTo(redirectAfterLogin(route.query.redirect, profile.value?.role))
  }
}, { immediate: true })

async function finish() {
  clearRememberedInviteCode()
  await refreshProfile()
  await navigateTo(redirectAfterLogin(route.query.redirect, profile.value?.role))
}

async function onSubmit() {
  formError.value = ''
  errors.value = {}
  const parsed = referralClaimSchema.safeParse({ code: form.code })
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    return
  }

  saving.value = true
  try {
    const result = await $fetch<{ message: string }>('/api/auth/referral/claim', {
      method: 'POST',
      headers: authHeaders(),
      body: { code: parsed.data.code },
    })
    toast.add({ title: result.message, color: 'success' })
    await finish()
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save that referral code.'
  }
  finally {
    saving.value = false
  }
}

async function onSkip() {
  saving.value = true
  formError.value = ''
  try {
    await $fetch('/api/auth/referral/skip', {
      method: 'POST',
      headers: authHeaders(),
    })
    await finish()
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not skip this step.'
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <AuthPageHeader
      title="Were you invited?"
      description="If a JRY Rentals customer gave you a referral code, enter it now. Both of you can receive wallet credit when the code is saved."
    />

    <AuthAlert
      v-if="formError || error"
      class="mt-6"
      :description="formError || 'We could not load the referral step.'"
    />

    <div
      v-if="pending && !data"
      class="mt-8 h-40 animate-pulse rounded-2xl bg-white/60"
    />

    <form
      v-else
      class="mt-8 space-y-5"
      method="post"
      @submit.prevent="onSubmit"
    >
      <p
        v-if="data?.refereeReward"
        class="rounded-xl bg-white px-4 py-3 text-sm text-[#12201a]"
      >
        Joining with a code gives you {{ data.refereeReward.label }}.
      </p>

      <AuthInput
        id="referralCode"
        v-model="form.code"
        label="Referral code"
        name="referralCode"
        autocomplete="off"
        placeholder="ABCD2345"
        :error="errors.code"
        :disabled="saving"
      />

      <UButton
        type="submit"
        color="neutral"
        size="lg"
        block
        class="rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
        :loading="saving"
      >
        Save referral code
      </UButton>

      <UButton
        type="button"
        color="neutral"
        variant="ghost"
        size="lg"
        block
        :disabled="saving"
        @click="onSkip"
      >
        Skip for now
      </UButton>
    </form>
  </div>
</template>
