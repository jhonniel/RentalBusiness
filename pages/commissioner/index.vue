<script setup lang="ts">
import type { CommissionerPromoQrLink } from '~/types/notification'
import type { CommissionerDashboard } from '~/types/commissioner-dashboard'
import { formatBusinessDateTime } from '~/utils/datetime'
import { commissionerBookingUrl, commissionerShareToken } from '~/utils/commissioner-referral'
import { commissionerDashboardCharts } from '~/utils/commissioner-dashboard'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Dashboard',
  path: '/commissioner',
})

const toast = useToast()
const { formatMoney } = useCurrency()
const { profile, authHeaders } = useAuth()
const config = useRuntimeConfig()
const commissionerHeaders = computed(() => authHeaders() ?? {})
const [
  { data, error, pending, refresh },
  { data: promoQrs, refresh: refreshPromos },
] = await Promise.all([
  useFetch<CommissionerDashboard>('/api/commissioner/dashboard', {
    headers: commissionerHeaders,
  }),
  useFetch<{ items: CommissionerPromoQrLink[] }>('/api/commissioner/promo-qrs', {
    headers: commissionerHeaders,
  }),
])

async function reloadDashboard() {
  await Promise.all([refresh(), refreshPromos()])
}

if (import.meta.client && error.value) {
  await reloadDashboard()
}

onMounted(() => {
  if (error.value) {
    void reloadDashboard()
  }
})

const bookingLink = computed(() => {
  const person = profile.value
  if (!person?.uuid) {
    return ''
  }
  const origin = String(config.public.siteUrl || '').replace(/\/$/, '') || (import.meta.client ? window.location.origin : '')
  return commissionerBookingUrl(origin, commissionerShareToken({
    uuid: person.uuid,
    referralCode: person.referralCode,
  }))
})

async function copyBookingLink() {
  if (!bookingLink.value) {
    return
  }
  try {
    await navigator.clipboard.writeText(bookingLink.value)
    toast.add({
      title: 'Storefront link copied',
      description: 'Share it with customers. Bookings from this storefront stay with you.',
      color: 'success',
    })
  }
  catch {
    toast.add({
      title: 'Copy this booking link',
      description: bookingLink.value,
      color: 'warning',
    })
  }
}

async function copyPromoLink(promo: CommissionerPromoQrLink) {
  try {
    await navigator.clipboard.writeText(promo.pageUrl)
    toast.add({
      title: 'Promotion link copied',
      description: 'When a customer books with a voucher from this QR, you are recorded as the commissioner.',
      color: 'success',
    })
  }
  catch {
    toast.add({
      title: 'Copy this promotion link',
      description: promo.pageUrl,
      color: 'warning',
    })
  }
}

const count = (value?: number) => value === undefined ? '—' : String(value)
const compactMoney = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 })
const formatAxisMoney = (value: number) => compactMoney.format(value)
const STATUS_RING_COLORS: Record<string, string> = {
  'Draft': '#d6d3d1',
  'Pending': '#d97706',
  'Awaiting payment': '#f59e0b',
  'Paid': '#0284c7',
  'Approved': '#4f46e5',
  'Ready for pickup': '#7c3aed',
  'Active': '#0f766e',
  'Overdue': '#dc2626',
  'Returned': '#65a30d',
  'Completed': '#1e3a8a',
  'Cancelled': '#a8a29e',
  'Rejected': '#78716c',
}
const COMMISSION_RING_COLORS: Record<string, string> = {
  Unclaimed: '#12201a',
  Collected: '#0f766e',
  Waiting: '#d97706',
}
const charts = computed(() => data.value?.charts ?? commissionerDashboardCharts([], {
  unclaimedAmount: data.value?.unclaimedAmount ?? 0,
  collectedAmount: data.value?.collectedAmount ?? 0,
  waitingAmount: data.value?.waitingAmount ?? 0,
}))
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div class="min-w-0 flex-1">
        <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
          Commissioner
        </p>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
          Dashboard
        </h1>
        <p class="mt-1 text-sm leading-6 text-stone-600">
          Today’s pickups and returns, open bookings, and commissions for your clients. Totals are computed on the server in Asia/Manila.
        </p>
      </div>
      <div class="flex w-full shrink-0 flex-wrap gap-2 lg:w-auto">
        <UButton
          to="/commissioner/bookings"
          color="neutral"
          variant="outline"
        >
          Bookings
        </UButton>
        <UButton
          to="/commissioner/rentals"
          color="neutral"
          variant="outline"
        >
          Rentals
        </UButton>
        <UButton
          to="/commissioner/calendar"
          color="neutral"
          variant="outline"
        >
          Calendar
        </UButton>
        <UButton to="/commissioner/bookings/new">
          New booking
        </UButton>
      </div>
    </div>

    <AdminNotice
      v-if="error"
      title="Dashboard is not available"
      description="Try again to load the counts and charts."
    >
      <UButton
        color="neutral"
        variant="outline"
        :loading="pending"
        @click="reloadDashboard"
      >
        Try again
      </UButton>
    </AdminNotice>

    <div
      v-else-if="pending && !data"
      class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
    </div>

    <template v-else-if="data">
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <NuxtLink
          to="/commissioner/bookings"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Pending
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="count(data.pending)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Waiting to be accepted
          </p>
        </NuxtLink>
        <NuxtLink
          to="/commissioner/rentals"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Upcoming
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="count(data.upcoming)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Confirmed and not yet out
          </p>
        </NuxtLink>
        <NuxtLink
          to="/commissioner/rentals"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Active
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="count(data.active)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Currently with a client
          </p>
        </NuxtLink>
        <NuxtLink
          to="/commissioner/rentals"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Overdue
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="count(data.overdue)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Past the return time
          </p>
        </NuxtLink>
      </div>

      <div class="grid gap-3 sm:grid-cols-3">
        <NuxtLink
          to="/commissioner/commissions"
          class="rounded-2xl border border-transparent bg-[#12201a] px-5 py-4 text-white hover:bg-[#1a2d25]"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-white/60">
            Unclaimed
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
            <AdminCount :value="formatMoney(data.unclaimedAmount)" />
          </p>
          <p class="mt-1 text-xs text-white/60">
            {{ data.unclaimedCount }} booking{{ data.unclaimedCount === 1 ? '' : 's' }} earned, not paid out
          </p>
        </NuxtLink>
        <NuxtLink
          to="/commissioner/commissions"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Collected
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="formatMoney(data.collectedAmount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            {{ data.collectedCount }} paid out
          </p>
        </NuxtLink>
        <NuxtLink
          to="/commissioner/commissions"
          class="rounded-2xl border border-stone-200 bg-white px-5 py-4 hover:border-stone-300"
        >
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Waiting
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="formatMoney(data.waitingAmount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            {{ data.waitingCount }} booking{{ data.waitingCount === 1 ? '' : 's' }} before approval
          </p>
        </NuxtLink>
      </div>

      <div class="grid gap-3 lg:grid-cols-2">
        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Bookings in the last 14 days
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            New bookings on your account, Asia/Manila.
          </p>
          <div class="mt-4">
            <AdminLineChart
              compact
              :points="charts.bookingsByDay"
              :format="(value: number) => String(value)"
              :format-axis="(value: number) => String(value)"
            />
          </div>
        </section>

        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Commission in the last 14 days
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Commission on bookings created each day.
          </p>
          <div class="mt-4">
            <AdminLineChart
              compact
              :points="charts.commissionByDay"
              :format="formatMoney"
              :format-axis="formatAxisMoney"
            />
          </div>
        </section>
      </div>

      <div class="grid gap-3 lg:grid-cols-2">
        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Bookings by month
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Last 6 months of bookings on your account.
          </p>
          <div class="mt-4">
            <AdminLineChart
              compact
              :points="charts.bookingsByMonth"
              :format="(value: number) => String(value)"
              :format-axis="(value: number) => String(value)"
            />
          </div>
        </section>

        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Bookings by status
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            How many of your bookings are in each status.
          </p>
          <div class="mt-4">
            <AdminBarChart
              compact
              :points="charts.statusBars"
              total-label="Bookings"
              :format="(value: number) => String(value)"
              :format-axis="(value: number) => String(value)"
            />
          </div>
        </section>
      </div>

      <div class="grid gap-3 lg:grid-cols-3">
        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Equipment booked
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Your most booked kits, not counting cancelled bookings.
          </p>
          <div class="mt-4">
            <AdminBarChart
              compact
              :points="charts.equipmentBars"
              total-label="Bookings"
              :format="(value: number) => String(value)"
              :format-axis="(value: number) => String(value)"
            />
          </div>
        </section>

        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Status mix
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Share of your bookings by status.
          </p>
          <div class="mt-4">
            <AdminDonutChart
              compact
              :points="charts.statusRing"
              :colors="STATUS_RING_COLORS"
              total-label="Bookings"
            />
          </div>
        </section>

        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Commission mix
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Unclaimed, collected, and waiting amounts.
          </p>
          <div class="mt-4">
            <AdminDonutChart
              compact
              :points="charts.commissionRing"
              :colors="COMMISSION_RING_COLORS"
              :format="formatMoney"
              total-label="Commission"
            />
          </div>
        </section>
      </div>

      <div class="grid gap-3 lg:grid-cols-2">
        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Today
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Pickups, returns, and awaiting payment (Asia/Manila).
          </p>
          <div class="mt-4 space-y-2">
            <NuxtLink
              to="/commissioner/calendar"
              class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm hover:bg-stone-100"
            >
              <span class="text-xs font-medium uppercase tracking-wide text-stone-500">Pickups</span>
              <span class="text-lg font-semibold tabular-nums text-stone-900"><AdminCount :value="count(data.pickupsToday)" /></span>
            </NuxtLink>
            <NuxtLink
              to="/commissioner/rentals"
              class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm hover:bg-stone-100"
            >
              <span class="text-xs font-medium uppercase tracking-wide text-stone-500">Returns</span>
              <span class="text-lg font-semibold tabular-nums text-stone-900"><AdminCount :value="count(data.returnsToday)" /></span>
            </NuxtLink>
            <NuxtLink
              to="/commissioner/bookings"
              class="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm hover:bg-amber-100"
            >
              <span class="text-xs font-medium uppercase tracking-wide text-amber-800">Awaiting payment</span>
              <span class="text-lg font-semibold tabular-nums text-stone-900"><AdminCount :value="count(data.awaitingPayment)" /></span>
            </NuxtLink>
          </div>
        </section>

        <section class="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Equipment and completed rentals
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Devices assigned to your storefront, and rentals already returned.
          </p>
          <div class="mt-4 space-y-2">
            <NuxtLink
              to="/commissioner/equipment"
              class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm hover:bg-stone-100"
            >
              <span class="text-xs font-medium uppercase tracking-wide text-stone-500">Assigned devices</span>
              <span class="text-lg font-semibold tabular-nums text-stone-900"><AdminCount :value="count(data.assignedDevices)" /></span>
            </NuxtLink>
            <NuxtLink
              to="/commissioner/rentals"
              class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm hover:bg-stone-100"
            >
              <span class="text-xs font-medium uppercase tracking-wide text-stone-500">Done</span>
              <span class="text-lg font-semibold tabular-nums text-stone-900"><AdminCount :value="count(data.done)" /></span>
            </NuxtLink>
          </div>
        </section>
      </div>

      <section class="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div class="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Recent bookings
          </h2>
          <UButton
            to="/commissioner/bookings"
            size="xs"
            color="neutral"
            variant="outline"
          >
            View all
          </UButton>
        </div>
        <AdminNotice
          v-if="!data.recent.length"
          class="m-5"
          title="No bookings yet"
          description="Book equipment for a client, or share your storefront link."
        />
        <ul
          v-else
          class="divide-y divide-stone-100"
        >
          <li
            v-for="rental in data.recent"
            :key="rental.uuid"
          >
            <NuxtLink
              :to="`/commissioner/bookings/${rental.code}`"
              class="grid gap-2 px-5 py-4 hover:bg-stone-50 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
            >
              <div class="min-w-0">
                <p class="truncate font-medium text-stone-900">
                  {{ rental.productName }}
                </p>
                <p class="mt-1 text-sm text-stone-500">
                  {{ rental.code }} · {{ rental.customerName || 'Client' }}
                </p>
                <p class="mt-1 text-sm text-stone-600">
                  {{ formatBusinessDateTime(rental.pickupAt) }}
                  <span class="text-stone-500">to {{ formatBusinessDateTime(rental.returnAt) }}</span>
                </p>
              </div>
              <div class="flex items-center justify-between gap-3 sm:block sm:text-right">
                <p class="text-sm font-semibold tabular-nums text-stone-900">
                  <AdminCount :value="formatMoney(rental.commissionAmount)" />
                </p>
                <div class="mt-1">
                  <StatusBadge :status="rental.status" />
                </div>
              </div>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </template>

    <div
      v-if="bookingLink"
      class="rounded-2xl border border-stone-200 bg-white p-5"
    >
      <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <p class="text-sm font-medium text-stone-900">
            Your storefront link
          </p>
          <p class="mt-1 break-all font-mono text-xs text-stone-500">
            {{ bookingLink }}
          </p>
          <p class="mt-2 text-sm text-stone-600">
            Share this link so customers can book the equipment assigned to you. Those bookings stay on your account.
          </p>
        </div>
        <UButton
          size="sm"
          color="neutral"
          variant="soft"
          icon="i-lucide-copy"
          class="w-full shrink-0 justify-center sm:w-auto"
          @click="copyBookingLink"
        >
          Copy
        </UButton>
      </div>
    </div>

    <div
      v-if="promoQrs?.items.length"
      class="rounded-2xl border border-stone-200 bg-white p-5"
    >
      <p class="text-sm font-medium text-stone-900">
        Your promotion QR codes
      </p>
      <p class="mt-1 text-sm text-stone-600">
        Bookings that use a voucher from a linked promotion are credited to your account.
      </p>
      <ul class="mt-4 divide-y divide-stone-100">
        <li
          v-for="promo in promoQrs.items"
          :key="promo.uuid"
          class="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
        >
          <div class="min-w-0">
            <p class="font-medium text-stone-900">
              {{ promo.name }}
              <span
                v-if="!promo.isActive"
                class="ml-1 text-xs font-normal text-stone-500"
              >(disabled)</span>
            </p>
            <p class="mt-0.5 break-all font-mono text-xs text-stone-500">
              {{ promo.pageUrl }}
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-copy"
              @click="copyPromoLink(promo)"
            >
              Copy link
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              :to="`/promo/${promo.code}`"
              target="_blank"
            >
              Open
            </UButton>
          </div>
        </li>
      </ul>
    </div>
  </div>
</template>
