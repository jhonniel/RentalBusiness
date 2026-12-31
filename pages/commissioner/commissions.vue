<script setup lang="ts">
import type { CommissionerCommission, CommissionerCommissionsResponse, CommissionerWaitingCommission } from '~/types/commission'
import { formatBusinessDate, formatBusinessDateTime } from '~/utils/datetime'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Commissions',
  path: '/commissioner/commissions',
})

const { formatMoney } = useCurrency()
const { data, error, pending } = await useFetch<CommissionerCommissionsResponse>('/api/commissioner/commissions')

function bookingMeta(code: string, pickupAt: string | null, returnAt: string | null) {
  if (!pickupAt || !returnAt) {
    return code
  }
  return `${code} · ${formatBusinessDateTime(pickupAt)} – ${formatBusinessDateTime(returnAt)}`
}

function earnedMeta(item: CommissionerCommission) {
  const earned = item.earnedOn ? formatBusinessDate(item.earnedOn) : ''
  return [bookingMeta(item.rental.code, item.rental.pickupAt, item.rental.returnAt), earned ? `Earned ${earned}` : ''].filter(Boolean).join(' · ')
}

function waitingMeta(item: CommissionerWaitingCommission) {
  return bookingMeta(item.rentalCode, item.pickupAt, item.returnAt)
}
</script>

<template>
  <div class="space-y-6">
    <div>
      <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
        Commissioner
      </p>
      <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
        Commissions
      </h1>
      <p class="mt-1 text-sm leading-6 text-stone-600">
        Shop bookings assigned to you earn commission per day. Bookings from your link or storefront use your listed price: you keep the amount above the shop commissioner price. Amounts are recorded after the shop approves a booking. Unclaimed amounts are earned and awaiting payout. Collected amounts have been paid to you.
      </p>
    </div>

    <AdminNotice
      v-if="error"
      title="Commissions are not available"
      description="Sign in again, or ask the shop to finish the commissioner setup."
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-40 w-full" />
    </div>

    <template v-else-if="data">
      <div class="grid gap-3 sm:grid-cols-3">
        <div class="rounded-2xl border border-transparent bg-[#12201a] px-5 py-4 text-white">
          <p class="text-[11px] font-medium uppercase tracking-wider text-white/60">
            Unclaimed
          </p>
          <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight">
            <AdminCount :value="formatMoney(data.unclaimedAmount)" />
          </p>
          <p class="mt-1 text-xs text-white/60">
            {{ data.unclaimedCount }} booking{{ data.unclaimedCount === 1 ? '' : 's' }} earned, not paid out
          </p>
        </div>
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Collected
          </p>
          <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="formatMoney(data.collectedAmount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            {{ data.collectedCount }} paid out
          </p>
        </div>
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Waiting
          </p>
          <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="formatMoney(data.waitingAmount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            {{ data.waitingCount }} booking{{ data.waitingCount === 1 ? '' : 's' }} before approval
          </p>
        </div>
      </div>

      <section class="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Unclaimed
          </h2>
          <p class="text-sm font-semibold tabular-nums text-stone-900">
            <AdminCount :value="formatMoney(data.unclaimedAmount)" />
          </p>
        </div>
        <ul
          v-if="data.unclaimed.length"
          class="divide-y divide-stone-100"
        >
          <li
            v-for="item in data.unclaimed"
            :key="item.uuid"
          >
            <NuxtLink
              :to="`/commissioner/bookings/${item.rental.code}`"
              class="flex flex-col gap-2 px-5 py-4 hover:bg-stone-50 sm:flex-row sm:items-center sm:justify-between"
            >
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ item.rental.equipment }}
                </p>
                <p class="mt-1 text-sm text-stone-500">
                  {{ earnedMeta(item) }}
                </p>
              </div>
              <p class="shrink-0 text-sm font-semibold tabular-nums text-stone-900">
                <AdminCount :value="formatMoney(item.amount)" />
              </p>
            </NuxtLink>
          </li>
        </ul>
        <p
          v-else
          class="px-5 py-6 text-sm text-stone-500"
        >
          No unclaimed commission yet. Amounts appear here after the shop approves a booking.
        </p>
      </section>

      <section class="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Collected
          </h2>
          <p class="text-sm font-semibold tabular-nums text-stone-900">
            <AdminCount :value="formatMoney(data.collectedAmount)" />
          </p>
        </div>
        <ul
          v-if="data.collected.length"
          class="divide-y divide-stone-100"
        >
          <li
            v-for="item in data.collected"
            :key="item.uuid"
          >
            <NuxtLink
              :to="`/commissioner/bookings/${item.rental.code}`"
              class="flex flex-col gap-2 px-5 py-4 hover:bg-stone-50 sm:flex-row sm:items-center sm:justify-between"
            >
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ item.rental.equipment }}
                </p>
                <p class="mt-1 text-sm text-stone-500">
                  {{ earnedMeta(item) }}
                  <template v-if="item.collectedAt">
                    · Paid {{ formatBusinessDate(item.collectedAt) }}
                  </template>
                </p>
              </div>
              <p class="shrink-0 text-sm font-semibold tabular-nums text-stone-900">
                <AdminCount :value="formatMoney(item.amount)" />
              </p>
            </NuxtLink>
          </li>
        </ul>
        <p
          v-else
          class="px-5 py-6 text-sm text-stone-500"
        >
          Nothing collected yet. The shop marks a commission collected after they pay you.
        </p>
      </section>

      <section class="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Waiting for approval
          </h2>
          <p class="text-sm font-semibold tabular-nums text-stone-900">
            <AdminCount :value="formatMoney(data.waitingAmount)" />
          </p>
        </div>
        <ul
          v-if="data.waiting.length"
          class="divide-y divide-stone-100"
        >
          <li
            v-for="item in data.waiting"
            :key="item.rentalUuid"
          >
            <NuxtLink
              :to="`/commissioner/bookings/${item.rentalCode}`"
              class="flex flex-col gap-2 px-5 py-4 hover:bg-stone-50 sm:flex-row sm:items-center sm:justify-between"
            >
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ item.equipment }}
                </p>
                <p class="mt-1 text-sm text-stone-500">
                  {{ waitingMeta(item) }}
                </p>
              </div>
              <div class="flex items-center gap-3">
                <p class="text-sm font-semibold tabular-nums text-stone-900">
                  <AdminCount :value="formatMoney(item.amount)" />
                </p>
                <StatusBadge :status="item.status" />
              </div>
            </NuxtLink>
          </li>
        </ul>
        <p
          v-else
          class="px-5 py-6 text-sm text-stone-500"
        >
          No bookings waiting for approval.
        </p>
      </section>
    </template>
  </div>
</template>
