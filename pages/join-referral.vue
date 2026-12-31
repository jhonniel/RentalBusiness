<script setup lang="ts">
import type { OwnReferralResponse } from '~/types/referral'
import { clearRememberedInviteCode, isInviteCode, markReferralPromptSeen, normalizeInviteCode, readRememberedInviteCode, referralClaimSchema } from '~/utils/referral'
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
const supabase = useSupabaseClient()
const { profile, refreshProfile, redirectAfterLogin, authHeaders } = useAuth()
const toast = useToast()

const { data, pending, error, refresh } = await useFetch<OwnReferralResponse>('/api/auth/referral', {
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

watch([data, profile], ([value, currentProfile]) => {
  if (value?.needsPrompt) {
    markReferralPromptSeen(currentProfile?.uuid)
  }
})

function requestStatus(err: unknown) {
  if (typeof err === 'object' && err && 'statusCode' in err) {
    return Number((err as { statusCode?: number }).statusCode) || 0
  }
  return 0
}

function requestMessage(err: unknown, fallback: string) {
  const payload = typeof err === 'object' && err && 'data' in err
    ? (err as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

async function sessionHeaders() {
  const current = authHeaders()
  if (current) {
    return current
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const token = sessionData.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : undefined
}

async function redirectToLogin() {
  await navigateTo({
    path: '/login',
    query: { redirect: route.fullPath },
  })
}

async function withFreshSession<T>(run: (headers: Record<string, string> | undefined) => Promise<T>) {
  try {
    return await run(await sessionHeaders())
  }
  catch (err) {
    if (requestStatus(err) !== 401) {
      throw err
    }

    await supabase.auth.refreshSession()
    try {
      return await run(await sessionHeaders())
    }
    catch (retryErr) {
      if (requestStatus(retryErr) === 401) {
        await redirectToLogin()
      }
      throw retryErr
    }
  }
}

watch(error, async (value) => {
  if (!import.meta.client || requestStatus(value) !== 401) {
    return
  }

  await supabase.auth.refreshSession()
  await refresh()
  if (requestStatus(error.value) === 401) {
    await redirectToLogin()
  }
}, { immediate: true })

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
  markReferralPromptSeen(profile.value?.uuid)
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
    const result = await withFreshSession(headers => $fetch<{ message: string }>('/api/auth/referral/claim', {
      method: 'POST',
      headers,
      body: { code: parsed.data.code },
    }))
    toast.add({ title: result.message, color: 'success' })
    await finish()
  }
  catch (err) {
    if (requestStatus(err) !== 401) {
      formError.value = requestMessage(err, 'We could not save that referral code.')
    }
  }
  finally {
    saving.value = false
  }
}

async function onSkip() {
  saving.value = true
  formError.value = ''
  try {
    await withFreshSession(headers => $fetch('/api/auth/referral/skip', {
      method: 'POST',
      headers,
    }))
    await finish()
  }
  catch (err) {
    if (requestStatus(err) !== 401) {
      formError.value = requestMessage(err, 'We could not skip this step.')
    }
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
      v-if="formError || (error && requestStatus(error) !== 401)"
      class="mt-6"
      :description="formError || 'We could not load the referral step.'"
    />

    <div
      v-if="(pending && !data) || requestStatus(error) === 401"
      class="mt-8 h-40 animate-pulse rounded-2xl bg-white/60"
    />

    <form
      v-else-if="data"
      class="mt-8 space-y-5"
      method="post"
      @submit.prevent="onSubmit"
    >
      <p
        v-if="data.refereeReward"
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
