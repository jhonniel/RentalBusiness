<script setup lang="ts">
import type { PublicBusinessSettings } from '~/types/settings'
import { fieldErrors } from '~/utils/auth-validation'
import { qrSvg } from '~/utils/qr'
import { deviceLookupPageUrl, deviceLookupPath } from '~/utils/registered-device'
import { businessSettingsInputSchema } from '~/utils/settings-validation'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Settings',
  path: '/admin/settings',
})

const toast = useToast()
const config = useRuntimeConfig()
const { data, error, pending, refresh } = await useFetch<PublicBusinessSettings>('/api/admin/settings')
const unavailable = computed(() => error.value?.statusCode === 503)

const deviceLookupUrl = computed(() => {
  const origin = String(config.public.siteUrl || '').replace(/\/$/, '') || 'http://localhost:3000'
  return deviceLookupPageUrl(origin)
})
const deviceLookupQr = computed(() => qrSvg(deviceLookupUrl.value, { withLogo: true }))

async function copyDeviceLookupUrl() {
  if (!import.meta.client) {
    return
  }
  try {
    await navigator.clipboard.writeText(deviceLookupUrl.value)
    toast.add({ title: 'Device lookup link copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Could not copy link', color: 'error' })
  }
}

function printDeviceLookupQr() {
  if (!import.meta.client) {
    return
  }
  window.print()
}

const form = reactive({
  name: '',
  email: '',
  phone: '',
  address: '',
  lateFeePolicy: '',
  depositRules: '',
  cancellationRules: '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)

watch(data, (value) => {
  if (!value) {
    return
  }
  form.name = value.name
  form.email = value.email ?? ''
  form.phone = value.phone ?? ''
  form.address = value.address ?? ''
  form.lateFeePolicy = value.lateFeePolicy ?? ''
  form.depositRules = value.depositRules ?? ''
  form.cancellationRules = value.cancellationRules ?? ''
}, { immediate: true })

async function onSubmit() {
  formError.value = ''
  errors.value = {}
  const parsed = businessSettingsInputSchema.safeParse(form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    formError.value = parsed.error.issues[0]?.message || 'Check the business details.'
    return
  }

  saving.value = true
  try {
    await $fetch('/api/admin/settings', {
      method: 'PATCH',
      body: parsed.data,
    })
    toast.add({ title: 'Settings saved', color: 'success' })
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save those settings.'
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Settings"
      description="Business details used on receipts. Currency stays PHP and dates stay in Asia/Manila."
    />

    <AdminMaintenanceEditor />

    <section class="device-lookup-qr-card rounded-xl border border-stone-200 bg-white p-5 print:border-0 print:p-0">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="text-sm font-medium text-stone-900 print:text-center">
            Main device QR
          </h3>
          <p class="mt-1 max-w-xl text-sm text-stone-500 print:hidden">
            Print or share this QR for the counter. Scanning opens the public lookup page — enter an active booking code to show the assigned registered device (bag pin, Wi‑Fi, bag contents).
          </p>
        </div>
      </div>
      <div
        v-if="deviceLookupQr"
        class="mx-auto mt-4 flex max-w-[14rem] justify-center rounded-xl border border-stone-100 bg-white p-3"
        v-html="deviceLookupQr"
      />
      <p class="mt-3 break-all text-center font-mono text-[11px] text-stone-500">
        {{ deviceLookupUrl }}
      </p>
      <div class="mt-4 flex flex-wrap gap-2 print:hidden">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-copy"
          @click="copyDeviceLookupUrl"
        >
          Copy link
        </UButton>
        <UButton
          icon="i-lucide-printer"
          @click="printDeviceLookupQr"
        >
          Print QR
        </UButton>
        <UButton
          color="neutral"
          variant="ghost"
          icon="i-lucide-external-link"
          :to="deviceLookupPath()"
          target="_blank"
        >
          Open page
        </UButton>
      </div>

      <div class="mt-6 border-t border-stone-100 pt-5 print:hidden">
        <h4 class="text-sm font-medium text-stone-900">
          Device lookup promotions
        </h4>
        <p class="mt-1 text-sm text-stone-500">
          Announce features or shop news under the booking code form — same carousel style as Social Media promotions.
        </p>
        <div class="mt-4">
          <AdminDeviceLookupAds />
        </div>
      </div>
    </section>

    <AdminNotice
      v-if="unavailable"
      title="Settings are not connected"
      description="Add live Supabase credentials to load the business profile."
    />

    <USkeleton
      v-else-if="pending && !data"
      class="h-96 w-full"
    />

    <form
      v-else
      class="grid gap-4 xl:grid-cols-2 xl:items-start"
      method="post"
      @submit.prevent="onSubmit"
    >
      <div class="space-y-6">
        <AuthAlert
          v-if="formError"
          :description="formError"
        />

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h3 class="text-sm font-medium text-stone-900">
            Business profile
          </h3>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Name</span>
              <UInput
                v-model="form.name"
                :disabled="saving"
              />
              <span
                v-if="errors.name"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.name }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Email</span>
              <UInput
                v-model="form.email"
                type="email"
                :disabled="saving"
              />
              <span
                v-if="errors.email"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.email }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Phone</span>
              <UInput
                v-model="form.phone"
                type="tel"
                :disabled="saving"
              />
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Address</span>
              <UInput
                v-model="form.address"
                :disabled="saving"
              />
            </label>
          </div>
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h3 class="text-sm font-medium text-stone-900">
            Operating defaults
          </h3>
          <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt class="text-stone-500">
                Currency
              </dt>
              <dd class="mt-1 text-stone-900">
                {{ data?.currency || 'PHP' }}
              </dd>
            </div>
            <div>
              <dt class="text-stone-500">
                Timezone
              </dt>
              <dd class="mt-1 text-stone-900">
                {{ data?.timezone || 'Asia/Manila' }}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      <section class="rounded-xl border border-stone-200 bg-white p-5">
        <h3 class="text-sm font-medium text-stone-900">
          Policy copy
        </h3>
        <p class="mt-1 text-sm text-stone-500">
          These notes are stored on the business profile. Product late fees and deposits stay on each kit.
        </p>
        <div class="mt-4 grid gap-4">
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Late fee policy</span>
            <UTextarea
              v-model="form.lateFeePolicy"
              :rows="3"
              :disabled="saving"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Deposit rules</span>
            <UTextarea
              v-model="form.depositRules"
              :rows="3"
              :disabled="saving"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Cancellation rules</span>
            <UTextarea
              v-model="form.cancellationRules"
              :rows="3"
              :disabled="saving"
            />
          </label>
        </div>
      </section>

      <div class="xl:col-span-2">
        <UButton
          type="submit"
          :loading="saving"
        >
          Save settings
        </UButton>
      </div>
    </form>
  </div>
</template>

<style>
/* Only when this page’s QR card is present — never blank other pages (e.g. receipts). */
@media print {
  body:has(.device-lookup-qr-card) * {
    visibility: hidden !important;
  }
  body:has(.device-lookup-qr-card) .device-lookup-qr-card,
  body:has(.device-lookup-qr-card) .device-lookup-qr-card * {
    visibility: visible !important;
  }
  body:has(.device-lookup-qr-card) .device-lookup-qr-card {
    position: absolute;
    left: 50%;
    top: 20%;
    transform: translateX(-50%);
    width: 320px;
  }
}
</style>
