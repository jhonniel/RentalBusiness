<script setup lang="ts">
import { fieldErrors, registerSchema } from '~/utils/auth-validation'
import { authPageLocation, queryRedirectPath, rememberAuthNext, rememberPendingPolicies } from '~/utils/auth'
import { isInviteCode, normalizeInviteCode, readRememberedInviteCode, rememberInviteCode } from '~/utils/referral'

definePageMeta({
  layout: 'auth',
  middleware: 'guest',
})

useSiteMeta({
  title: 'Create account',
  path: '/register',
})

const route = useRoute()
const { isConfigured, authErrorMessage, signInWithGoogle } = useAuth()
const requestedRedirect = computed(() => queryRedirectPath(route.query.redirect))

const form = reactive({
  firstName: '',
  lastName: '',
  email: '',
  password: '',
  confirmPassword: '',
  termsAccepted: false,
  privacyAcknowledged: false,
  marketingOptIn: false,
  referralCode: '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const pending = ref(false)

onMounted(() => {
  const fromQuery = normalizeInviteCode(route.query.ref)
  const remembered = readRememberedInviteCode()
  const code = isInviteCode(fromQuery) ? fromQuery : remembered
  if (code) {
    form.referralCode = code
    rememberInviteCode(code)
  }
  rememberAuthNext(requestedRedirect.value)
})

async function onSubmit() {
  formError.value = ''
  errors.value = {}

  const parsed = registerSchema.safeParse(form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    if (!Object.keys(errors.value).length) {
      formError.value = 'Please check the submitted information.'
    }
    return
  }

  if (!isConfigured.value) {
    formError.value = 'Authentication is not configured yet. Add your Supabase keys to continue.'
    return
  }

  pending.value = true
  if (form.referralCode) {
    rememberInviteCode(form.referralCode)
  }
  rememberPendingPolicies({
    termsAccepted: true,
    privacyAcknowledged: true,
    marketingOptIn: parsed.data.marketingOptIn,
  })

  try {
    await $fetch('/api/auth/register', {
      method: 'POST',
      body: {
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        email: parsed.data.email,
        password: parsed.data.password,
        termsAccepted: true,
        privacyAcknowledged: true,
        marketingOptIn: parsed.data.marketingOptIn,
        ...(requestedRedirect.value ? { next: requestedRedirect.value } : {}),
      },
    })

    rememberAuthNext(requestedRedirect.value)
    await navigateTo({
      path: '/verify-email',
      query: {
        email: parsed.data.email,
        ...(requestedRedirect.value ? { redirect: requestedRedirect.value } : {}),
      },
    })
  }
  catch (error) {
    formError.value = authErrorMessage(error)
  }
  finally {
    pending.value = false
  }
}

function onPolicyAgreed(kind: 'terms' | 'privacy') {
  const key = kind === 'terms' ? 'termsAccepted' : 'privacyAcknowledged'
  const next = { ...errors.value }
  delete next[key]
  errors.value = next
}

async function onGoogle() {
  formError.value = ''
  errors.value = {}

  if (!form.termsAccepted) {
    errors.value.termsAccepted = 'Agree to the Terms & Conditions to continue.'
  }

  if (!form.privacyAcknowledged) {
    errors.value.privacyAcknowledged = 'Acknowledge the Privacy Policy to continue.'
  }

  if (errors.value.termsAccepted || errors.value.privacyAcknowledged) {
    return
  }

  if (!isConfigured.value) {
    formError.value = 'Authentication is not configured yet. Add your Supabase keys to continue.'
    return
  }

  pending.value = true
  if (form.referralCode) {
    rememberInviteCode(form.referralCode)
  }

  try {
    await signInWithGoogle({
      redirect: requestedRedirect.value,
      policies: {
        termsAccepted: form.termsAccepted,
        privacyAcknowledged: form.privacyAcknowledged,
        marketingOptIn: form.marketingOptIn,
      },
    })
  }
  catch (error) {
    formError.value = authErrorMessage(error)
    pending.value = false
  }
}
</script>

<template>
  <div>
    <AuthPageHeader
      logo
      title="Create your account"
      description="A short verification step, then you can request equipment."
    />

    <AuthAlert
      v-if="formError"
      class="mt-6"
      :description="formError"
    />

    <form
      class="mt-8 space-y-5"
      method="post"
      @submit.prevent="onSubmit"
    >
      <div class="grid gap-5 sm:grid-cols-2">
        <AuthInput
          id="firstName"
          v-model="form.firstName"
          label="First name"
          name="firstName"
          autocomplete="given-name"
          placeholder="Ana"
          :error="errors.firstName"
          :disabled="pending"
        />
        <AuthInput
          id="lastName"
          v-model="form.lastName"
          label="Last name"
          name="lastName"
          autocomplete="family-name"
          placeholder="Santos"
          :error="errors.lastName"
          :disabled="pending"
        />
      </div>

      <AuthInput
        id="email"
        v-model="form.email"
        label="Email"
        type="email"
        name="email"
        autocomplete="email"
        icon="i-lucide-mail"
        placeholder="name@example.com"
        :error="errors.email"
        :disabled="pending"
      />

      <AuthInput
        id="referralCode"
        v-model="form.referralCode"
        label="Referral code (optional)"
        name="referralCode"
        autocomplete="off"
        placeholder="Friend's invite code"
        :disabled="pending"
      />

      <AuthInput
        id="password"
        v-model="form.password"
        label="Password"
        type="password"
        name="password"
        autocomplete="new-password"
        icon="i-lucide-lock"
        placeholder="At least 8 characters"
        :error="errors.password"
        :disabled="pending"
      />

      <AuthInput
        id="confirmPassword"
        v-model="form.confirmPassword"
        label="Confirm password"
        type="password"
        name="confirmPassword"
        autocomplete="new-password"
        icon="i-lucide-lock"
        placeholder="Repeat password"
        :error="errors.confirmPassword"
        :disabled="pending"
      />

      <AuthPolicyAgreement
        v-model:terms-accepted="form.termsAccepted"
        v-model:privacy-acknowledged="form.privacyAcknowledged"
        v-model:marketing-opt-in="form.marketingOptIn"
        :terms-error="errors.termsAccepted"
        :privacy-error="errors.privacyAcknowledged"
        :disabled="pending"
        @agreed="onPolicyAgreed"
      />

      <AuthGoogleButton
        :pending="pending"
        label="Sign up with Google"
        @click="onGoogle"
      />
      <AuthDivider />

      <UButton
        type="submit"
        color="neutral"
        size="lg"
        block
        class="rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
        :loading="pending"
      >
        Create account with email
      </UButton>
    </form>

    <p class="mt-8 text-center text-sm text-[#5b6b64]">
      Already have an account?
      <NuxtLink
        :to="authPageLocation('/login', requestedRedirect)"
        class="font-medium text-[#12201a] underline-offset-4 hover:underline"
      >
        Sign in
      </NuxtLink>
    </p>
  </div>
</template>
