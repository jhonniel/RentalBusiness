<script setup lang="ts">
import { emailSchema, loginSchema, fieldErrors } from '~/utils/auth-validation'
import { authPageLocation, queryRedirectPath, rememberAuthNext } from '~/utils/auth'
import {
  LOGIN_LOCK_MESSAGE,
  LOGIN_LOCK_MS,
  isLoginLockMessage,
  loginLockUntilMs,
  normalizeLoginEmail,
} from '~/utils/login-attempts'

definePageMeta({
  layout: 'auth',
  middleware: 'guest',
})

useSiteMeta({
  title: 'Sign in',
  path: '/login',
})

const LOGIN_LOCK_STORAGE_KEY = 'jry-login-lock'

const route = useRoute()
const supabase = useSupabaseClient()
const { isConfigured, authErrorMessage, refreshProfile, redirectAfterLogin, signInWithGoogle } = useAuth()
const requestedRedirect = computed(() => queryRedirectPath(route.query.redirect))
const routeError = computed(() => typeof route.query.error === 'string' ? route.query.error : '')

const form = reactive({
  email: '',
  password: '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const pending = ref(false)
const lockedEmail = ref('')
const lockedUntilMs = ref(0)
const nowMs = ref(Date.now())
let lockTimer: ReturnType<typeof setInterval> | null = null
let lockCheckTimer: ReturnType<typeof setTimeout> | null = null

const signInLocked = computed(() => (
  lockedEmail.value === normalizeLoginEmail(form.email)
  && lockedUntilMs.value > nowMs.value
))

function rememberLoginLock(email: string, lockedUntil: string | null) {
  const until = loginLockUntilMs(lockedUntil)
  if (!until || until <= Date.now()) {
    clearLoginLock()
    return
  }

  lockedEmail.value = normalizeLoginEmail(email)
  lockedUntilMs.value = until
  nowMs.value = Date.now()
  formError.value = LOGIN_LOCK_MESSAGE

  if (import.meta.client) {
    sessionStorage.setItem(LOGIN_LOCK_STORAGE_KEY, JSON.stringify({
      email: lockedEmail.value,
      lockedUntil,
    }))
  }
}

function clearLoginLock() {
  const wasLockedMessage = isLoginLockMessage(formError.value)
  lockedEmail.value = ''
  lockedUntilMs.value = 0

  if (wasLockedMessage) {
    formError.value = ''
  }

  if (import.meta.client) {
    sessionStorage.removeItem(LOGIN_LOCK_STORAGE_KEY)
  }
}

function restoreLoginLock() {
  if (!import.meta.client) {
    return
  }

  const raw = sessionStorage.getItem(LOGIN_LOCK_STORAGE_KEY)
  if (!raw) {
    return
  }

  try {
    const saved = JSON.parse(raw) as { email?: string, lockedUntil?: string }
    if (!saved.email || !saved.lockedUntil) {
      clearLoginLock()
      return
    }

    if (loginLockUntilMs(saved.lockedUntil) <= Date.now()) {
      clearLoginLock()
      return
    }

    lockedEmail.value = normalizeLoginEmail(saved.email)
    lockedUntilMs.value = loginLockUntilMs(saved.lockedUntil)
    if (!form.email) {
      form.email = lockedEmail.value
    }
    if (normalizeLoginEmail(form.email) === lockedEmail.value) {
      formError.value = LOGIN_LOCK_MESSAGE
    }
  }
  catch {
    clearLoginLock()
  }
}

function syncLoginLockClock() {
  nowMs.value = Date.now()
  const currentEmail = normalizeLoginEmail(form.email)
  const lockActive = Boolean(lockedEmail.value) && lockedUntilMs.value > nowMs.value

  if (lockActive && currentEmail === lockedEmail.value) {
    formError.value = LOGIN_LOCK_MESSAGE
    return
  }

  if (isLoginLockMessage(formError.value) && currentEmail !== lockedEmail.value) {
    formError.value = ''
  }

  if (lockedUntilMs.value && lockedUntilMs.value <= nowMs.value) {
    clearLoginLock()
  }
}

async function refreshLoginLock() {
  const parsed = emailSchema.safeParse(form.email)
  if (!parsed.success) {
    return null
  }

  try {
    const status = await $fetch<{ locked: boolean, lockedUntil: string | null }>('/api/auth/login-lock', {
      method: 'POST',
      body: { email: parsed.data },
    })

    if (status.locked && status.lockedUntil) {
      rememberLoginLock(parsed.data, status.lockedUntil)
      return true
    }

    if (lockedEmail.value === normalizeLoginEmail(parsed.data)) {
      clearLoginLock()
    }
    return false
  }
  catch {
    // Keep the local lock if the status check is unavailable.
    return null
  }
}

async function onSubmit() {
  formError.value = signInLocked.value ? LOGIN_LOCK_MESSAGE : ''
  errors.value = {}

  const parsed = loginSchema.safeParse(form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    return
  }

  if (signInLocked.value) {
    formError.value = LOGIN_LOCK_MESSAGE
    return
  }

  if (!isConfigured.value) {
    formError.value = 'Authentication is not configured yet. Add your Supabase keys to continue.'
    return
  }

  pending.value = true

  try {
    const sessionTokens = await $fetch<{ accessToken: string, refreshToken: string }>('/api/auth/login', {
      method: 'POST',
      body: parsed.data,
    })

    const { error } = await supabase.auth.setSession({
      access_token: sessionTokens.accessToken,
      refresh_token: sessionTokens.refreshToken,
    })

    if (error) {
      formError.value = authErrorMessage(error)
      return
    }

    clearLoginLock()
    const nextProfile = await refreshProfile()
    await navigateTo(redirectAfterLogin(requestedRedirect.value, nextProfile?.role))
  }
  catch (error) {
    const message = authErrorMessage(error)
    formError.value = message
    if (isLoginLockMessage(message)) {
      const locked = await refreshLoginLock()
      if (locked === false) {
        formError.value = message
      }
      else if (locked !== true) {
        rememberLoginLock(parsed.data.email, new Date(Date.now() + LOGIN_LOCK_MS).toISOString())
      }
    }
  }
  finally {
    pending.value = false
  }
}

async function onGoogle() {
  formError.value = ''
  errors.value = {}

  if (!isConfigured.value) {
    formError.value = 'Authentication is not configured yet. Add your Supabase keys to continue.'
    return
  }

  pending.value = true

  try {
    await signInWithGoogle({
      redirect: requestedRedirect.value,
    })
  }
  catch (error) {
    formError.value = authErrorMessage(error)
    pending.value = false
  }
}

watch(() => form.email, () => {
  syncLoginLockClock()

  if (lockCheckTimer) {
    clearTimeout(lockCheckTimer)
  }

  lockCheckTimer = setTimeout(() => {
    void refreshLoginLock()
  }, 400)
})

onMounted(() => {
  restoreLoginLock()
  void refreshLoginLock()
  rememberAuthNext(requestedRedirect.value)
  if (routeError.value) {
    formError.value = routeError.value
  }
  lockTimer = setInterval(syncLoginLockClock, 1000)
})

onBeforeUnmount(() => {
  if (lockTimer) {
    clearInterval(lockTimer)
  }
  if (lockCheckTimer) {
    clearTimeout(lockCheckTimer)
  }
})
</script>

<template>
  <div>
    <AuthPageHeader
      logo
      title="Welcome back"
      description="Sign in to manage bookings, receipts, and your profile."
    />

    <AuthAlert
      v-if="formError"
      class="mt-6"
      :description="formError"
    />

    <div class="mt-8 space-y-5">
      <AuthGoogleButton
        :pending="pending"
        label="Continue with Google"
        @click="onGoogle"
      />
      <AuthDivider />
    </div>

    <form
      class="mt-5 space-y-5"
      method="post"
      @submit.prevent="onSubmit"
    >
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
        id="password"
        v-model="form.password"
        label="Password"
        type="password"
        name="password"
        autocomplete="current-password"
        icon="i-lucide-lock"
        placeholder="Enter your password"
        :error="errors.password"
        :disabled="pending"
      />

      <div class="flex justify-end">
        <NuxtLink
          to="/forgot-password"
          class="inline-flex items-center text-sm font-medium text-[#12201a] underline-offset-4 hover:underline max-sm:min-h-11"
        >
          Forgot password?
        </NuxtLink>
      </div>

      <UButton
        type="submit"
        color="neutral"
        size="lg"
        block
        class="rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26] disabled:cursor-not-allowed"
        :loading="pending"
        :disabled="pending || signInLocked"
      >
        Sign in
      </UButton>
    </form>

    <p class="mt-8 text-center text-sm text-[#5b6b64]">
      New to JRY Rentals?
      <NuxtLink
        :to="authPageLocation('/register', requestedRedirect)"
        class="font-medium text-[#12201a] underline-offset-4 hover:underline"
      >
        Create an account
      </NuxtLink>
    </p>
  </div>
</template>
