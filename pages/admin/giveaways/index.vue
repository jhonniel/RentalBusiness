<script setup lang="ts">
import type { AdminSocialGiveawayResponse } from '~/types/social-giveaway'
import type { AdminSocialLinkListResponse } from '~/types/social-link'
import type { VoucherListResponse } from '~/types/voucher'
import {
  DEFAULT_CLAIM_TTL_HOURS,
  DEFAULT_MAX_WINNERS_PER_DAY,
  DEFAULT_WIN_CHANCE_PERCENT,
} from '~/utils/social-giveaway'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Give Aways',
  path: '/admin/giveaways',
})

const toast = useToast()
const [
  {
    data: giveawayData,
    error,
    pending,
    refresh: refreshGiveaway,
  },
  { data: socialData },
  { data: voucherData },
] = await Promise.all([
  useFetch<AdminSocialGiveawayResponse>('/api/admin/social-giveaway'),
  useFetch<AdminSocialLinkListResponse>('/api/admin/social-links'),
  useFetch<VoucherListResponse>('/api/admin/vouchers', {
    query: { status: 'active', page: 1, pageSize: 50 },
  }),
])

const unavailable = computed(() => error.value?.statusCode === 503)
const ready = computed(() => giveawayData.value?.ready ?? false)
const socialLinks = computed(() => (socialData.value?.items ?? []).filter(link => link.isActive))
const vouchers = computed(() => voucherData.value?.items ?? [])

const giveawayForm = reactive({
  enabledToday: false,
  winChancePercent: DEFAULT_WIN_CHANCE_PERCENT,
  maxWinnersPerDay: DEFAULT_MAX_WINNERS_PER_DAY,
  claimTtlHours: DEFAULT_CLAIM_TTL_HOURS,
  requiredSocialLinkUuids: [] as string[],
  voucherPoolUuids: [] as string[],
})
const savingGiveaway = ref(false)
const giveawayError = ref('')

watch(() => giveawayData.value, (row) => {
  if (!row) {
    return
  }
  giveawayForm.enabledToday = row.liveToday
  giveawayForm.winChancePercent = row.settings.winChancePercent
  giveawayForm.maxWinnersPerDay = row.settings.maxWinnersPerDay
  giveawayForm.claimTtlHours = row.settings.claimTtlHours
  giveawayForm.requiredSocialLinkUuids = [...row.settings.requiredSocialLinkUuids]
  giveawayForm.voucherPoolUuids = [...row.settings.voucherPoolUuids]
}, { immediate: true })

function togglePoolVoucher(uuid: string, checked: boolean) {
  if (checked) {
    if (!giveawayForm.voucherPoolUuids.includes(uuid)) {
      giveawayForm.voucherPoolUuids = [...giveawayForm.voucherPoolUuids, uuid]
    }
    return
  }
  giveawayForm.voucherPoolUuids = giveawayForm.voucherPoolUuids.filter(id => id !== uuid)
}

function toggleRequiredLink(uuid: string, checked: boolean) {
  if (checked) {
    if (!giveawayForm.requiredSocialLinkUuids.includes(uuid)) {
      giveawayForm.requiredSocialLinkUuids = [...giveawayForm.requiredSocialLinkUuids, uuid]
    }
    return
  }
  giveawayForm.requiredSocialLinkUuids = giveawayForm.requiredSocialLinkUuids.filter(id => id !== uuid)
}

async function saveGiveaway() {
  savingGiveaway.value = true
  giveawayError.value = ''
  try {
    const next = await $fetch<AdminSocialGiveawayResponse>('/api/admin/social-giveaway', {
      method: 'PUT',
      body: {
        enabledOn: giveawayForm.enabledToday ? (giveawayData.value?.today || null) : null,
        winChancePercent: Number(giveawayForm.winChancePercent),
        maxWinnersPerDay: Number(giveawayForm.maxWinnersPerDay),
        claimTtlHours: Number(giveawayForm.claimTtlHours),
        requiredSocialLinkUuids: giveawayForm.requiredSocialLinkUuids,
        voucherPoolUuids: giveawayForm.voucherPoolUuids,
      },
    })
    giveawayData.value = next
    toast.add({ title: 'Giveaway settings saved', color: 'success' })
  }
  catch (err: unknown) {
    const message = err && typeof err === 'object' && 'data' in err
      && err.data && typeof err.data === 'object' && 'message' in err.data
      ? String((err.data as { message?: unknown }).message || 'Could not save giveaway settings.')
      : 'Could not save giveaway settings.'
    giveawayError.value = message
    toast.add({ title: message, color: 'error' })
  }
  finally {
    savingGiveaway.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Marketing"
      title="Give Aways"
      description="Random voucher draws for the Social Media QR page. One claimed prize per account; minted codes only redeem on the winning account. Turning winners on for today only allows rolls — it does not guarantee a winner."
    />

    <AdminNotice
      v-if="unavailable"
      title="Give Aways is not connected"
      description="Add live Supabase credentials to manage giveaways."
    />

    <template v-else>
      <AdminBento>
        <AdminStat
          icon="i-lucide-gift"
          label="Status today"
          :value="giveawayData?.liveToday ? 'Live' : 'Off'"
          :hint="giveawayData?.today || 'Asia/Manila'"
          :tone="giveawayData?.liveToday ? 'accent' : 'default'"
        />
        <AdminStat
          icon="i-lucide-trophy"
          label="Winners today"
          :value="String(giveawayData?.winnersToday ?? 0)"
          :hint="`Cap ${giveawayForm.maxWinnersPerDay}`"
        />
        <AdminStat
          icon="i-lucide-dices"
          label="Attempts today"
          :value="String(giveawayData?.attemptsToday ?? 0)"
        />
        <AdminStat
          icon="i-lucide-ticket"
          label="Voucher pool"
          :value="String(giveawayForm.voucherPoolUuids.length)"
          to="/admin/vouchers"
          tone="accent"
        />
      </AdminBento>

      <AdminNotice
        v-if="giveawayData && !ready"
        title="Paste the social giveaway SQL"
        description="Run supabase/migrations/20261203100000_social_giveaway.sql (and 20261203110000_giveaway_voucher_owner.sql) in the Supabase SQL editor to turn on Give Aways."
      />

      <div
        v-else-if="pending && !giveawayData"
        class="space-y-3"
        role="status"
        aria-busy="true"
      >
        <USkeleton class="h-24 w-full" />
        <USkeleton class="h-64 w-full" />
      </div>

      <section
        v-else-if="ready && giveawayData"
        class="rounded-xl border border-stone-200 bg-white p-5 sm:p-6"
      >
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 class="text-sm font-semibold text-stone-900">
              Social QR · Follow &amp; win
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Visitors scan the Social Media QR, open required buttons, confirm they followed, then get one random draw per day.
              Claim needs an account; each account may win once and can only redeem its own code.
              <NuxtLink
                to="/admin/social-media"
                class="font-medium text-lumen-700 hover:text-lumen-800"
              >
                Manage social buttons
              </NuxtLink>
            </p>
          </div>
          <p class="text-xs tabular-nums text-stone-500">
            {{ giveawayData.winnersToday }}/{{ giveawayForm.maxWinnersPerDay }} winners ·
            {{ giveawayData.attemptsToday }} attempts
          </p>
        </div>

        <form
          class="mt-5 grid gap-4 lg:grid-cols-2"
          @submit.prevent="saveGiveaway"
        >
          <label class="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 text-sm text-stone-800 lg:col-span-2">
            <input
              v-model="giveawayForm.enabledToday"
              type="checkbox"
              class="size-4 rounded border-stone-300"
            >
            Allow winners today ({{ giveawayData.today }} Asia/Manila)
          </label>

          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Win chance %</span>
            <input
              v-model.number="giveawayForm.winChancePercent"
              type="number"
              min="0"
              max="100"
              step="1"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
            >
          </label>
          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Max winners / day</span>
            <input
              v-model.number="giveawayForm.maxWinnersPerDay"
              type="number"
              min="0"
              max="1000"
              step="1"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
            >
          </label>
          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Claim window (hours)</span>
            <input
              v-model.number="giveawayForm.claimTtlHours"
              type="number"
              min="1"
              max="168"
              step="1"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
            >
          </label>

          <div class="lg:col-span-2">
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Required social buttons
            </p>
            <ul
              v-if="socialLinks.length"
              class="mt-2 grid gap-2 sm:grid-cols-2"
            >
              <li
                v-for="link in socialLinks"
                :key="link.uuid"
              >
                <label class="flex items-center gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    class="size-4 rounded border-stone-300"
                    :checked="giveawayForm.requiredSocialLinkUuids.includes(link.uuid)"
                    @change="toggleRequiredLink(link.uuid, ($event.target as HTMLInputElement).checked)"
                  >
                  {{ link.label }}
                </label>
              </li>
            </ul>
            <p
              v-else
              class="mt-2 text-sm text-stone-500"
            >
              Add active buttons under
              <NuxtLink
                to="/admin/social-media"
                class="font-medium text-lumen-700 hover:text-lumen-800"
              >
                Social Media
              </NuxtLink>
              first.
            </p>
          </div>

          <div class="lg:col-span-2">
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Voucher pool
            </p>
            <ul
              v-if="vouchers.length"
              class="mt-2 grid gap-2 sm:grid-cols-2"
            >
              <li
                v-for="voucher in vouchers"
                :key="voucher.uuid"
              >
                <label class="flex items-center gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    class="size-4 rounded border-stone-300"
                    :checked="giveawayForm.voucherPoolUuids.includes(voucher.uuid)"
                    @change="togglePoolVoucher(voucher.uuid, ($event.target as HTMLInputElement).checked)"
                  >
                  {{ voucher.code }} · {{ voucher.name }}
                </label>
              </li>
            </ul>
            <p
              v-else
              class="mt-2 text-sm text-stone-500"
            >
              Create active vouchers under
              <NuxtLink
                to="/admin/vouchers"
                class="font-medium text-lumen-700 hover:text-lumen-800"
              >
                Vouchers
              </NuxtLink>
              first.
            </p>
          </div>

          <p
            v-if="giveawayError"
            class="text-sm text-red-700 lg:col-span-2"
          >
            {{ giveawayError }}
          </p>

          <div class="flex flex-wrap gap-2 lg:col-span-2">
            <UButton
              type="submit"
              :loading="savingGiveaway"
            >
              Save giveaway
            </UButton>
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              @click="refreshGiveaway()"
            >
              Refresh today
            </UButton>
          </div>
        </form>

        <div
          v-if="giveawayData.wins.length"
          class="mt-6 border-t border-stone-100 pt-4"
        >
          <h4 class="text-sm font-medium text-stone-900">
            Today’s wins
          </h4>
          <ul class="mt-2 divide-y divide-stone-100 text-sm">
            <li
              v-for="win in giveawayData.wins"
              :key="win.uuid"
              class="flex flex-wrap items-start justify-between gap-3 py-3"
            >
              <div class="flex min-w-0 items-start gap-3">
                <AccountAvatar
                  v-if="win.winner"
                  :uuid="win.winner.uuid"
                  :email="win.winner.email"
                  :first-name="win.winner.firstName"
                  :last-name="win.winner.lastName"
                  size="sm"
                />
                <div class="min-w-0 space-y-0.5">
                  <p class="text-stone-800">
                    {{ win.prizeName }}
                    <span class="text-xs capitalize text-stone-500">· {{ win.status }}</span>
                  </p>
                  <p
                    v-if="win.winner"
                    class="text-xs text-stone-600"
                  >
                    <span class="font-medium text-stone-800">
                      {{ [win.winner.firstName, win.winner.lastName].filter(Boolean).join(' ') || 'Customer' }}
                    </span>
                    <VerifiedBadge
                      :uuid="win.winner.uuid"
                      size="sm"
                    />
                    <span v-if="win.winner.email"> · {{ win.winner.email }}</span>
                    <span v-if="win.winner.phone"> · {{ win.winner.phone }}</span>
                  </p>
                  <p
                    v-else
                    class="text-xs text-stone-500"
                  >
                    {{ win.status === 'pending' ? 'Waiting for account claim' : 'No account linked' }}
                  </p>
                </div>
              </div>
              <span class="shrink-0 font-mono text-xs text-stone-500">
                {{ win.prizeCode || 'pending claim' }}
              </span>
            </li>
          </ul>
        </div>
        <p
          v-else
          class="mt-6 border-t border-stone-100 pt-4 text-sm text-stone-500"
        >
          No wins yet today — that is normal when chance rolls miss.
        </p>
      </section>
    </template>
  </div>
</template>
