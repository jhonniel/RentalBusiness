<script setup lang="ts">
import type { AdminReferralListResponse, AdminReferralSettingsResponse } from '~/types/referral'
import { formatBusinessDateTime } from '~/utils/datetime'
import { REFERRAL_SETUP_SQL, REFERRAL_WALLET_SQL, referralProgramSettingsSchema } from '~/utils/referral'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Referrals',
  path: '/admin/referrals',
})

const toast = useToast()
const page = ref(1)
const inviterPage = ref(1)
const { data, error, pending, refresh } = await useFetch<{
  settings: AdminReferralSettingsResponse
  list: AdminReferralListResponse
}>('/api/admin/referrals', {
  query: computed(() => ({ page: page.value, inviterPage: inviterPage.value })),
})
const { formatMoney } = useCurrency()

const form = reactive({
  enabled: false,
  referrerAmount: '' as string | number,
  refereeAmount: '' as string | number,
})
const saving = ref(false)
const formError = ref('')

watch(() => data.value?.settings, (value) => {
  if (value) {
    form.enabled = value.enabled
    form.referrerAmount = value.referrerAmount ?? ''
    form.refereeAmount = value.refereeAmount ?? ''
  }
}, { immediate: true })

const ready = computed(() => data.value?.list.ready ?? false)
const walletReady = computed(() => data.value?.settings.walletReady ?? false)
const unavailable = computed(() => error.value?.statusCode === 503)
const inviteTotalPages = computed(() => Math.max(1, Math.ceil((data.value?.list.total ?? 0) / (data.value?.list.pageSize ?? 20))))
const inviterTotalPages = computed(() => Math.max(1, Math.ceil((data.value?.list.inviterTotal ?? 0) / (data.value?.list.inviterPageSize ?? 20))))

async function save() {
  formError.value = ''
  const parsed = referralProgramSettingsSchema.safeParse({
    enabled: form.enabled,
    referrerAmount: form.referrerAmount === '' ? null : Number(form.referrerAmount),
    refereeAmount: form.refereeAmount === '' ? null : Number(form.refereeAmount),
  })
  if (!parsed.success) {
    formError.value = parsed.error.issues[0]?.message || 'Check the referral rewards.'
    return
  }

  saving.value = true
  try {
    await $fetch('/api/admin/referrals', { method: 'PUT', body: parsed.data })
    toast.add({ title: parsed.data.enabled ? 'Referral program is on' : 'Referral program saved', color: 'success' })
    await refresh()
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save the referral program.'
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="space-y-6">
    <AdminPageHeader
      title="Referrals"
      description="Set the peso amount for the customer who invites someone, and the amount for the new account that joins. Each reward adds to one wallet balance."
    />

    <AdminNotice
      v-if="unavailable"
      title="Referrals are not connected"
      description="Add live Supabase credentials to manage the referral program."
    />

    <AdminNotice
      v-if="data && !ready"
      title="Paste the referral SQL"
      :description="`Run ${REFERRAL_SETUP_SQL} in the Supabase SQL editor to turn on customer referrals.`"
    />

    <AdminNotice
      v-if="data && ready && !walletReady"
      title="Paste the referral wallet SQL"
      :description="`Run ${REFERRAL_WALLET_SQL} in the Supabase SQL editor so each invite adds to one wallet balance.`"
    />

    <div
      v-if="pending && !data"
      class="space-y-3"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-40 w-full" />
      <USkeleton class="h-64 w-full" />
    </div>

    <template v-if="data && !unavailable">
      <section class="rounded-xl border border-stone-200 bg-white p-5">
        <h2 class="text-sm font-semibold text-stone-900">
          Referral rewards
        </h2>
        <p class="mt-1 text-xs text-stone-500">
          Each successful invite adds the peso amount to the inviter wallet and to the new account wallet.
        </p>

        <form
          class="mt-4 grid gap-4 sm:grid-cols-2"
          method="post"
          @submit.prevent="save"
        >
          <label class="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-800 sm:col-span-2">
            <input
              v-model="form.enabled"
              type="checkbox"
              class="size-4 rounded border-stone-300"
            >
            Turn on the referral program
          </label>

          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Inviter reward (PHP)</span>
            <input
              v-model="form.referrerAmount"
              type="number"
              min="0.01"
              step="0.01"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
              placeholder="20.00"
            >
          </label>

          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">New account reward (PHP)</span>
            <input
              v-model="form.refereeAmount"
              type="number"
              min="0.01"
              step="0.01"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
              placeholder="20.00"
            >
          </label>

          <p
            v-if="data.settings.unavailableReason"
            class="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 sm:col-span-2"
          >
            {{ data.settings.unavailableReason }}
          </p>
          <p
            v-if="formError"
            class="text-sm text-red-700 sm:col-span-2"
          >
            {{ formError }}
          </p>

          <div class="sm:col-span-2">
            <UButton
              type="submit"
              :loading="saving"
            >
              Save rewards
            </UButton>
          </div>
        </form>
      </section>

      <AdminBento
        v-if="ready"
        :columns="4"
      >
        <AdminStat
          wide
          tone="dark"
          icon="i-lucide-ticket"
          label="Unique referral codes"
          :value="String(data.list.codeCount)"
          hint="Each customer or commissioner keeps one code"
        />
        <AdminStat
          icon="i-lucide-user-plus"
          label="Successful invites"
          :value="String(data.list.total)"
          hint="People who joined with a code"
        />
      </AdminBento>

      <section
        v-if="ready"
        class="overflow-hidden rounded-xl border border-stone-200 bg-white"
      >
        <div class="border-b border-stone-200 px-5 py-4">
          <h2 class="text-sm font-semibold text-stone-900">
            Invites by user
          </h2>
          <p class="mt-1 text-xs text-stone-500">
            Each referral code belongs to one account. Invited counts successful joins.
          </p>
        </div>
        <p
          v-if="!data.list.inviters.length"
          class="px-5 py-8 text-sm text-stone-500"
        >
          No unique referral codes have been issued yet.
        </p>
        <div
          v-else
          class="overflow-x-auto"
        >
          <table class="min-w-full text-left text-sm">
            <thead class="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th class="px-5 py-3 font-medium">
                  User
                </th>
                <th class="px-5 py-3 font-medium">
                  Unique code
                </th>
                <th class="px-5 py-3 font-medium">
                  Invited
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="inviter in data.list.inviters"
                :key="inviter.uuid"
                class="border-t border-stone-100"
              >
                <td class="px-5 py-3">
                  {{ inviter.name }}
                </td>
                <td class="px-5 py-3 font-mono">
                  {{ inviter.inviteCode }}
                </td>
                <td class="px-5 py-3">
                  {{ inviter.invitedCount }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          v-if="data.list.inviterTotal > data.list.inviterPageSize"
          class="flex items-center justify-between gap-3 border-t border-stone-100 px-5 py-3 text-sm text-stone-500"
        >
          <p>
            Page {{ inviterPage }} of {{ inviterTotalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="inviterPage <= 1"
              @click="inviterPage -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="inviterPage >= inviterTotalPages"
              @click="inviterPage += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>

      <section
        v-if="ready"
        class="overflow-hidden rounded-xl border border-stone-200 bg-white"
      >
        <div class="border-b border-stone-200 px-5 py-4">
          <h2 class="text-sm font-semibold text-stone-900">
            Successful invites
          </h2>
        </div>
        <p
          v-if="!data.list.items.length"
          class="px-5 py-8 text-sm text-stone-500"
        >
          No one has joined with a referral code yet.
        </p>
        <div
          v-else
          class="overflow-x-auto"
        >
          <table class="min-w-full text-left text-sm">
            <thead class="bg-stone-50 text-xs uppercase tracking-wide text-stone-500">
              <tr>
                <th class="px-5 py-3 font-medium">
                  When
                </th>
                <th class="px-5 py-3 font-medium">
                  Inviter
                </th>
                <th class="px-5 py-3 font-medium">
                  Joined
                </th>
                <th class="px-5 py-3 font-medium">
                  Code
                </th>
                <th class="px-5 py-3 font-medium">
                  Rewards
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in data.list.items"
                :key="item.uuid"
                class="border-t border-stone-100"
              >
                <td class="px-5 py-3 whitespace-nowrap text-stone-600">
                  {{ formatBusinessDateTime(item.createdAt) }}
                </td>
                <td class="px-5 py-3">
                  {{ item.referrerName }}
                </td>
                <td class="px-5 py-3">
                  {{ item.refereeName }}
                </td>
                <td class="px-5 py-3 font-mono">
                  {{ item.inviteCode }}
                </td>
                <td class="px-5 py-3 text-xs">
                  <template v-if="item.referrerAmount != null || item.refereeAmount != null">
                    {{ item.referrerAmount != null ? formatMoney(item.referrerAmount) : '—' }}
                    /
                    {{ item.refereeAmount != null ? formatMoney(item.refereeAmount) : '—' }}
                  </template>
                  <span
                    v-else
                    class="font-mono"
                  >
                    {{ item.referrerRewardCode || '—' }} / {{ item.refereeRewardCode || '—' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          v-if="data.list.total > data.list.pageSize"
          class="flex items-center justify-between gap-3 border-t border-stone-100 px-5 py-3 text-sm text-stone-500"
        >
          <p>
            Page {{ page }} of {{ inviteTotalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="page <= 1"
              @click="page -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="page >= inviteTotalPages"
              @click="page += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
