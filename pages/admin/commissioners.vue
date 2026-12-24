<script setup lang="ts">
import type { AdminCommission, AdminCommissionsResponse } from '~/types/commission'
import { sortCommissionerRanksByLinkedCustomers } from '~/utils/commission'
import { formatBusinessDate, formatBusinessDateTime } from '~/utils/datetime'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Commissioners',
  path: '/admin/commissioners',
})

const toast = useToast()
const { formatMoney } = useCurrency()
const { data, error, pending, refresh } = await useFetch<AdminCommissionsResponse>('/api/admin/commissions')
const confirmUuid = ref<string | null>(null)
const collecting = ref(false)
const filter = ref('')

const unavailable = computed(() => error.value?.statusCode === 503)
const visibleUnclaimed = computed(() => (data.value?.unclaimed ?? []).filter(item => !filter.value || item.commissioner.uuid === filter.value))
const visibleCollected = computed(() => (data.value?.collected ?? []).filter(item => !filter.value || item.commissioner.uuid === filter.value))
const totalUnclaimed = computed(() => visibleUnclaimed.value.reduce((sum, item) => sum + item.amount, 0))
const totalCollected = computed(() => visibleCollected.value.reduce((sum, item) => sum + item.amount, 0))
const commissionerRows = computed(() => {
  const summary = new Map((data.value?.summary ?? []).map(person => [person.uuid, person]))
  return (data.value?.rankings ?? [])
    .map((rank) => {
      const current = summary.get(rank.uuid)
      return {
        uuid: rank.uuid,
        firstName: rank.firstName,
        lastName: rank.lastName,
        unclaimedAmount: current?.unclaimedAmount ?? 0,
        collectedAmount: current?.collectedAmount ?? 0,
        unclaimedCount: current?.unclaimedCount ?? 0,
        promoQrs: current?.promoQrs ?? [],
      }
    })
    .filter(person => !filter.value || person.uuid === filter.value)
})

const compactMoney = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const formatAxisMoney = (value: number) => compactMoney.format(value)
const RANK_CHART_LIMIT = 10

const commissionBars = computed(() => (data.value?.rankings ?? [])
  .filter(rank => rank.commissionAmount > 0)
  .slice(0, RANK_CHART_LIMIT)
  .map(rank => ({
    key: rank.uuid,
    label: personName(rank),
    value: rank.commissionAmount,
    hint: `${rank.bookings} booking${rank.bookings === 1 ? '' : 's'}`,
  })))

const linkedCustomerBars = computed(() => sortCommissionerRanksByLinkedCustomers(data.value?.rankings ?? [])
  .filter(rank => rank.linkedCustomers > 0)
  .slice(0, RANK_CHART_LIMIT)
  .map(rank => ({
    key: rank.uuid,
    label: personName(rank),
    value: rank.linkedCustomers,
    hint: `${rank.linkedCustomers} customer${rank.linkedCustomers === 1 ? '' : 's'} linked`,
  })))

const hiddenCommissionRanks = computed(() => Math.max(0, (data.value?.rankings ?? []).filter(rank => rank.commissionAmount > 0).length - RANK_CHART_LIMIT))
const hiddenLinkedRanks = computed(() => Math.max(0, (data.value?.rankings ?? []).filter(rank => rank.linkedCustomers > 0).length - RANK_CHART_LIMIT))

function personName(item: { firstName: string, lastName: string }) {
  return `${item.firstName} ${item.lastName}`.trim() || 'Commissioner'
}

async function collect(item: AdminCommission) {
  collecting.value = true
  try {
    await $fetch(`/api/admin/commissions/${item.uuid}/collect`, { method: 'POST' })
    toast.add({
      title: `${formatMoney(item.amount)} marked collected for ${personName(item.commissioner)}`,
      color: 'success',
    })
    confirmUuid.value = null
    await refresh()
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not mark that commission collected.',
      color: 'error',
    })
  }
  finally {
    collecting.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Commissioners"
      description="Commissions appear here once the booking is approved. Unpaid extensions are not counted. Mark one collected after the commissioner is paid."
    />

    <AdminNotice
      v-if="unavailable"
      title="Commissions are not connected"
      description="Add live Supabase credentials to load commissions."
    />

    <AdminNotice
      v-else-if="error"
      tone="alert"
      title="Commissions could not be loaded"
      description="Try again in a moment."
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-40 w-full" />
    </div>

    <AdminBento v-else-if="data">
      <AdminStat
        wide
        tone="dark"
        icon="i-lucide-hand-coins"
        label="Unclaimed"
        :value="formatMoney(totalUnclaimed)"
        :hint="`${visibleUnclaimed.length} booking${visibleUnclaimed.length === 1 ? '' : 's'} earned but not yet paid out`"
      />
      <AdminStat
        icon="i-lucide-badge-check"
        label="Collected"
        :value="formatMoney(totalCollected)"
        :hint="`${visibleCollected.length} paid out`"
      />
      <AdminStat
        icon="i-lucide-users"
        label="Commissioners"
        :value="String(data.rankings?.length ?? 0)"
        to="/admin/customers"
      />

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Ranking · booking commission
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Highest total commission first (approved bookings and later).
          </p>
        </div>
        <AdminBarChart
          v-if="commissionBars.length"
          :points="commissionBars"
          total-label="Total commission"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Rankings appear after a commissioner booking is approved.
        </p>
        <p
          v-if="hiddenCommissionRanks"
          class="mt-3 text-xs text-stone-500"
        >
          Top {{ RANK_CHART_LIMIT }} shown. {{ hiddenCommissionRanks }} more in the list below.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Ranking · linked customers
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Most customers permanently linked to that commissioner.
          </p>
        </div>
        <AdminBarChart
          v-if="linkedCustomerBars.length"
          :points="linkedCustomerBars"
          total-label="Linked customers"
          :format="(value) => String(value)"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Link customers on the Customers page to build this ranking.
        </p>
        <p
          v-if="hiddenLinkedRanks"
          class="mt-3 text-xs text-stone-500"
        >
          Top {{ RANK_CHART_LIMIT }} shown. {{ hiddenLinkedRanks }} more with linked customers.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              By commissioner
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Unclaimed is earned but not yet paid out.
            </p>
          </div>
          <label class="block text-sm sm:w-64">
            <span class="mb-1.5 block text-stone-700">Show</span>
            <select
              v-model="filter"
              class="h-10 w-full rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800"
            >
              <option value="">
                All commissioners
              </option>
              <option
                v-for="person in data.rankings"
                :key="person.uuid"
                :value="person.uuid"
              >
                {{ personName(person) }}
              </option>
            </select>
          </label>
        </div>

        <div
          v-if="commissionerRows.length"
          class="mt-4 overflow-x-auto"
        >
          <table class="min-w-full text-left text-sm">
            <thead class="text-xs uppercase tracking-wide text-stone-500">
              <tr class="border-b border-stone-100">
                <th class="py-2 pr-4 font-medium">
                  Commissioner
                </th>
                <th class="py-2 pr-4 font-medium">
                  Unclaimed
                </th>
                <th class="py-2 font-medium">
                  Collected
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-stone-100">
              <tr
                v-for="person in commissionerRows"
                :key="person.uuid"
              >
                <td class="py-3 pr-4 align-top">
                  <p class="font-medium text-stone-900">
                    {{ personName(person) }}
                  </p>
                  <p
                    v-if="person.promoQrs.length"
                    class="mt-1 text-xs text-stone-500"
                  >
                    <span
                      v-for="(promo, index) in person.promoQrs"
                      :key="promo.uuid"
                    >{{ index ? ' · ' : '' }}<NuxtLink
                      :to="`/promo/${promo.code}`"
                      class="text-lumen-700 hover:text-lumen-800"
                      target="_blank"
                    >{{ promo.name }}</NuxtLink><template v-if="!promo.isActive"> (disabled)</template></span>
                  </p>
                </td>
                <td class="py-3 pr-4 align-top tabular-nums text-stone-900">
                  {{ formatMoney(person.unclaimedAmount) }}
                  <span
                    v-if="person.unclaimedCount"
                    class="block text-xs text-stone-500"
                  >{{ person.unclaimedCount }} booking{{ person.unclaimedCount === 1 ? '' : 's' }}</span>
                </td>
                <td class="py-3 align-top tabular-nums text-stone-900">
                  {{ formatMoney(person.collectedAmount) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-else
          class="mt-4 text-sm text-stone-500"
        >
          No commissioners yet. Promote a customer from the Customers page.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <h3 class="text-sm font-medium text-stone-900">
            Unclaimed
          </h3>
          <span class="text-sm text-stone-600">Total {{ formatMoney(totalUnclaimed) }}</span>
        </div>
        <ul
          v-if="visibleUnclaimed.length"
          class="mt-3 divide-y divide-stone-100"
        >
          <li
            v-for="item in visibleUnclaimed"
            :key="item.uuid"
            class="flex flex-col gap-3 py-4 text-sm xl:flex-row xl:items-center xl:justify-between"
          >
            <div class="min-w-0 space-y-0.5">
              <p class="font-medium text-stone-900">
                {{ personName(item.commissioner) }} · {{ formatMoney(item.amount) }}
              </p>
              <p class="break-words text-stone-600">
                <NuxtLink
                  :to="`/admin/rentals/${item.rental.code}`"
                  class="text-lumen-700 hover:text-lumen-800"
                >
                  {{ item.rental.code }}
                </NuxtLink>
                · {{ item.rental.equipment }}
              </p>
              <p class="text-xs text-stone-500">
                Recorded {{ formatBusinessDate(item.earnedOn) }}
                <template v-if="item.rental.returnAt">
                  · returned by {{ formatBusinessDateTime(item.rental.returnAt) }}
                </template>
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <template v-if="confirmUuid === item.uuid">
                <UButton
                  size="sm"
                  class="min-w-0 flex-1 basis-36 justify-center lg:flex-none"
                  :loading="collecting"
                  @click="collect(item)"
                >
                  Confirm collected
                </UButton>
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  class="min-w-0 flex-1 basis-36 justify-center lg:flex-none"
                  :disabled="collecting"
                  @click="confirmUuid = null"
                >
                  Cancel
                </UButton>
              </template>
              <UButton
                v-else
                size="sm"
                color="neutral"
                variant="outline"
                class="min-w-0 flex-1 basis-36 justify-center lg:flex-none"
                @click="confirmUuid = item.uuid"
              >
                Mark as collected
              </UButton>
            </div>
          </li>
        </ul>
        <p
          v-else
          class="mt-3 text-sm text-stone-500"
        >
          No unclaimed commissions.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <h3 class="text-sm font-medium text-stone-900">
          Collected
        </h3>
        <ul
          v-if="visibleCollected.length"
          class="mt-3 divide-y divide-stone-100"
        >
          <li
            v-for="item in visibleCollected"
            :key="item.uuid"
            class="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <p class="text-stone-900">
                {{ personName(item.commissioner) }} ·
                <NuxtLink
                  :to="`/admin/rentals/${item.rental.code}`"
                  class="text-lumen-700 hover:text-lumen-800"
                >
                  {{ item.rental.code }}
                </NuxtLink>
              </p>
              <p class="text-xs text-stone-500">
                Collected {{ item.collectedAt ? formatBusinessDateTime(item.collectedAt) : '' }}
              </p>
            </div>
            <span class="shrink-0 tabular-nums text-stone-900">{{ formatMoney(item.amount) }}</span>
          </li>
        </ul>
        <p
          v-else
          class="mt-3 text-sm text-stone-500"
        >
          Nothing collected yet.
        </p>
      </section>
    </AdminBento>
  </div>
</template>
