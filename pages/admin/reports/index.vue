<script setup lang="ts">
import type { AdminReport, ReportBarItem, ReportCharts, ReportComparison, ReportType } from '~/types/report'
import AdminDeltaBadge from '~/components/admin/AdminDeltaBadge.vue'
import { useSignInRedirect } from '~/composables/useSignInRedirect'
import { REPORT_TYPE_LABELS, REPORT_TYPES } from '~/types/report'
import { calendarDateInZone } from '~/utils/datetime'
import { monthStart } from '~/utils/analytics'
import { monthBounds, monthKey } from '~/utils/calendar'
import { paymentKindLabel, paymentMethodLabel } from '~/utils/report'
import { maskCountedAmount } from '~/utils/count-up'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Reports',
  path: '/admin/reports',
})

const type = ref<ReportType>('overview')
const startsOn = ref(monthStart(calendarDateInZone()))
const endsOn = ref(monthBounds(monthKey(calendarDateInZone())).endsOn)
const { formatMoney } = useCurrency()
const salesVisible = useCookie('jry-admin-dashboard-sales-visible', {
  default: () => true,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 365,
})
const HIDDEN_REPORT_AMOUNTS = new Set(['Actual sales', 'Booking value', 'Expenses', 'Net profit', 'Profit'])

function reportMoney(label: string, amount: number) {
  const value = formatMoney(amount)
  return !salesVisible.value && HIDDEN_REPORT_AMOUNTS.has(label) ? maskCountedAmount(value) : value
}

const query = computed(() => ({
  startsOn: startsOn.value,
  endsOn: endsOn.value,
}))

const { data, error, pending } = await useFetch<AdminReport>(
  () => `/api/admin/reports/${type.value}`,
  {
    query,
    watch: [type, query],
  },
)

const hasData = computed(() => Boolean(data.value))
const remote = useRemoteState(error, pending, hasData)
useSignInRedirect(error)
const csvHref = computed(() => {
  const params = new URLSearchParams({
    startsOn: startsOn.value,
    endsOn: endsOn.value,
    format: 'csv',
  })
  return `/api/admin/reports/${type.value}?${params.toString()}`
})

interface SummaryCard {
  label: string
  value: string
  fitValue?: string
  hint?: string
  tone?: 'good' | 'bad'
  odometer?: number
  costComparison?: ReportComparison
  costLabel?: string
  comparison?: ReportComparison
  large?: boolean
  centered?: boolean
}

function percent(value: number) {
  return `${Math.round(value * 1000) / 10}%`
}

function profitTone(value: number): SummaryCard['tone'] {
  return value < 0 ? 'bad' : value > 0 ? 'good' : undefined
}

const sharedFitValue = computed(() => {
  if (data.value?.type !== 'overview') {
    return undefined
  }

  return summaryCards.value
    .filter(card => card.label !== 'Actual sales' && card.odometer === undefined)
    .map(card => card.fitValue ?? card.value)
    .sort((left, right) => right.length - left.length)[0]
})

const summaryCards = computed<SummaryCard[]>(() => {
  const report = data.value
  if (!report) {
    return []
  }

  if (report.type === 'overview') {
    const summary = report.summary
    return [
      { label: 'Actual sales', value: reportMoney('Actual sales', summary.actualSales), fitValue: formatMoney(summary.actualSales), hint: `${summary.paidCount} paid payment${summary.paidCount === 1 ? '' : 's'}, after commissions on fully paid and confirmed bookings`, large: true },
      { label: 'Expenses', value: reportMoney('Expenses', summary.otherExpenses), fitValue: formatMoney(summary.otherExpenses), hint: 'Not counting commissions', costComparison: summary.expensesComparison, costLabel: 'expenses', large: true },
      { label: 'Commissions', value: formatMoney(summary.commissions), hint: `Already taken off actual sales · ${formatMoney(summary.unclaimedCommissions)} unclaimed`, costComparison: summary.commissionsComparison, costLabel: 'commissions', large: true },
      { label: 'Net profit', value: reportMoney('Net profit', summary.profit), fitValue: formatMoney(summary.profit), hint: `Actual sales minus expenses · ${percent(summary.margin)}`, tone: profitTone(summary.profit), large: true },
      { label: 'Refunds', value: formatMoney(summary.refunds), hint: 'Money given back, already taken off sales', large: true },
      { label: 'Days booked', value: summary.bookedDays.toLocaleString('en-PH'), hint: 'Days rented across those bookings, counting an hourly booking as 1 day', comparison: summary.bookedDaysComparison, large: true, centered: true },
      { label: 'Booking value', value: reportMoney('Booking value', summary.bookedValue), fitValue: formatMoney(summary.bookedValue), hint: 'Rental totals, including unpaid extensions', large: true },
      { label: 'Average booking', value: formatMoney(summary.averageBooking), large: true },
      { label: 'Canceled bookings', value: String(summary.canceledBookings), hint: `${formatMoney(summary.canceledValue)} rental total`, odometer: summary.canceledBookings, large: true },
      { label: 'Rejected bookings', value: String(summary.rejectedBookings), hint: 'Rejected bookings starting in this range', odometer: summary.rejectedBookings, large: true },
      { label: 'Bookings', value: String(summary.bookings), hint: 'Confirmed bookings starting in this range', odometer: summary.bookings, large: true },
      { label: 'Discounts', value: formatMoney(summary.discounts), hint: 'Voucher and wallet credit on confirmed bookings', large: true },
      { label: 'Late fees paid', value: formatMoney(summary.lateFeesPaid), hint: 'Paid late fees in this range', large: true },
      { label: 'Late fees voided', value: formatMoney(summary.lateFeesVoided), hint: 'Voided late fees in this range', large: true },
    ]
  }

  if (report.type === 'sales') {
    return [
      { label: 'Actual sales', value: reportMoney('Actual sales', report.summary.total), fitValue: formatMoney(report.summary.total), hint: 'Payments minus deposits held and commissions on fully paid and confirmed bookings' },
      { label: 'Paid payments', value: String(report.summary.count) },
      { label: 'Commissions', value: formatMoney(report.summary.commissions) },
      { label: 'Deposits held', value: formatMoney(report.summary.depositsHeld), hint: 'Not counted as sales' },
      { label: 'Refunds', value: formatMoney(report.summary.refunds), hint: 'Already taken off actual sales' },
      { label: 'Late fees', value: formatMoney(report.summary.lateFees), hint: 'Paid late-fee payments' },
    ]
  }

  if (report.type === 'expenses') {
    return [
      { label: 'Entries', value: String(report.summary.count), hint: 'Void entries are listed but not counted' },
      { label: 'Total', value: formatMoney(report.summary.total) },
      { label: 'Paid', value: formatMoney(report.summary.paid) },
      { label: 'Unpaid', value: formatMoney(report.summary.pending) },
      { label: 'Commissions', value: formatMoney(report.summary.commissions) },
      { label: 'Other expenses', value: formatMoney(report.summary.otherExpenses) },
    ]
  }

  if (report.type === 'commissions') {
    return [
      { label: 'Commissions', value: formatMoney(report.summary.total), hint: `${report.summary.count} booking${report.summary.count === 1 ? '' : 's'}` },
      { label: 'Unclaimed', value: formatMoney(report.summary.unclaimed) },
      { label: 'Collected', value: formatMoney(report.summary.collected) },
    ]
  }

  if (report.type === 'profit') {
    return [
      { label: 'Actual sales', value: reportMoney('Actual sales', report.summary.actualSales), fitValue: formatMoney(report.summary.actualSales), hint: 'After commissions on fully paid and confirmed bookings, deposits not counted' },
      { label: 'Expenses', value: reportMoney('Expenses', report.summary.otherExpenses), fitValue: formatMoney(report.summary.otherExpenses) },
      { label: 'Profit', value: reportMoney('Profit', report.summary.profit), fitValue: formatMoney(report.summary.profit), hint: `Actual sales minus expenses · ${percent(report.summary.margin)}`, tone: profitTone(report.summary.profit) },
      { label: 'Commissions', value: formatMoney(report.summary.commissions), hint: 'Already taken off actual sales' },
    ]
  }

  if (report.type === 'rentals') {
    return [
      { label: 'Rentals', value: String(report.summary.count) },
      { label: 'Rental totals', value: formatMoney(report.summary.totalAmount) },
      { label: 'Canceled', value: String(report.summary.canceledCount), hint: formatMoney(report.summary.canceledValue) },
      { label: 'Rejected', value: String(report.summary.rejectedCount) },
    ]
  }

  if (report.type === 'late-fees') {
    return [
      { label: 'Late fees', value: String(report.summary.count) },
      { label: 'Paid', value: formatMoney(report.summary.paid), hint: `${report.summary.paidCount} paid` },
      { label: 'Voided', value: formatMoney(report.summary.voided), hint: `${report.summary.voidedCount} voided` },
      { label: 'Still due', value: formatMoney(report.summary.due), hint: `${report.summary.dueCount} due or accruing` },
    ]
  }

  if (report.type === 'inventory') {
    return [
      { label: 'Products', value: String(report.summary.count) },
      { label: 'Rentable units', value: String(report.summary.rentableUnits) },
      { label: 'Inventory value', value: formatMoney(report.summary.inventoryValue) },
    ]
  }

  return [
    { label: 'Booked unit-days', value: String(report.summary.bookedUnitDays) },
    { label: 'Capacity unit-days', value: String(report.summary.capacityUnitDays) },
    { label: 'Utilization', value: `${Math.round(report.summary.utilization * 100)}%` },
  ]
})

const charts = computed<ReportCharts | null>(() => (data.value && 'charts' in data.value ? data.value.charts : null))
const trendSeries = computed(() => {
  if (data.value?.type === 'sales') {
    return ['sales'] as const
  }
  if (data.value?.type === 'expenses') {
    return ['expenses', 'commissions'] as const
  }
  return ['sales', 'expenses', 'profit'] as const
})
const bucketLabel = computed(() => ({ day: 'per day', week: 'per week', month: 'per month' })[charts.value?.bucket ?? 'day'])

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

const categoryItems = computed<ReportBarItem[]>(() => (charts.value?.expensesByCategory ?? []).map(point => ({
  label: point.label,
  hint: point.count === 1 ? '1 entry' : `${point.count} entries`,
  segments: [{ value: point.value, class: point.label === 'commission' ? 'bg-amber-400' : 'bg-rose-300' }],
})))
const vendorItems = computed<ReportBarItem[]>(() => (charts.value?.expensesByVendor ?? []).map(point => ({
  label: point.label,
  hint: point.count === 1 ? '1 entry' : `${point.count} entries`,
  segments: [{ value: point.value, class: 'bg-stone-500' }],
})))
const methodItems = computed<ReportBarItem[]>(() => (charts.value?.salesByMethod ?? []).map(point => ({
  label: point.label,
  hint: plural(point.count, 'payment'),
  segments: [{ value: point.value, class: 'bg-lumen-600' }],
})))
const commissionerItems = computed<ReportBarItem[]>(() => (charts.value?.commissionsByCommissioner ?? []).map(point => ({
  label: point.name,
  hint: `${plural(point.count, 'booking')} · ${formatMoney(point.unclaimed)} unclaimed · ${formatMoney(point.collected)} collected`,
  segments: [
    { value: point.collected, class: 'bg-emerald-500' },
    { value: point.unclaimed, class: 'bg-amber-400' },
  ],
})))
const equipmentItems = computed<ReportBarItem[]>(() => (charts.value?.topEquipment ?? []).map(point => ({
  label: point.label,
  hint: plural(point.count, 'booking'),
  segments: [{ value: point.value, class: 'bg-lumen-600' }],
})))
const statusItems = computed<ReportBarItem[]>(() => (charts.value?.rentalsByStatus ?? []).map(point => ({
  label: point.label,
  segments: [{ value: point.value, class: 'bg-stone-400' }],
})))

const mobileRows = computed(() => {
  const report = data.value
  if (!report) {
    return []
  }

  if (report.type === 'overview' || report.type === 'profit') {
    return []
  }

  if (report.type === 'commissions') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.commissioner,
      meta: `${row.incurredOn} · ${row.rentalCode || '—'} · ${row.status}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'sales') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.rentalCode || 'Sale',
      meta: `${row.paidOn} · ${paymentKindLabel(row.kind)} · ${paymentMethodLabel(row.method)}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'expenses') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.name,
      meta: `${row.incurredOn} · ${row.category}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'rentals') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.code,
      meta: [
        row.customerName || '—',
        `${row.startsOn} – ${row.endsOn}`,
        row.cancelledOn ? `Canceled ${row.cancelledOn}` : '',
        row.cancelReason || '',
        row.retainedAmount ? `Retained ${formatMoney(row.retainedAmount)}` : '',
        row.status,
      ].filter(Boolean).join(' · '),
      value: formatMoney(row.totalAmount),
    }))
  }

  if (report.type === 'late-fees') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.rentalCode || 'Late fee',
      meta: [row.recordedOn, row.status, row.type, row.voidReason || ''].filter(Boolean).join(' · '),
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'inventory') {
    return report.rows.map(row => ({
      key: row.uuid,
      title: row.name,
      meta: `${row.sku} · ${row.rentable} rentable of ${row.quantity}`,
      value: formatMoney(row.inventoryValue),
    }))
  }

  return report.rows.map(row => ({
    key: row.uuid,
    title: row.name,
    meta: `${row.bookedUnitDays} booked / ${row.capacityUnitDays} capacity`,
    value: `${Math.round(row.utilization * 100)}%`,
  }))
})
</script>

<template>
  <div class="w-full space-y-6">
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <AdminPageHeader
        eyebrow="Finance"
        title="Reports"
        description="Sales, expenses, commissions, profit, rentals, late fees, inventory, and utilization. Totals use Asia/Manila dates. Profit is sales minus expenses and commissions."
      />
      <UButton
        :to="csvHref"
        color="neutral"
        variant="outline"
        external
      >
        Download CSV
      </UButton>
    </div>

    <form
      class="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-3"
      method="get"
      @submit.prevent
    >
      <label class="block text-sm">
        <span class="mb-1 block text-xs font-medium text-stone-600">Report</span>
        <select
          v-model="type"
          class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
        >
          <option
            v-for="item in REPORT_TYPES"
            :key="item"
            :value="item"
          >
            {{ REPORT_TYPE_LABELS[item] }}
          </option>
        </select>
      </label>
      <label class="block text-sm">
        <span class="mb-1 block text-xs font-medium text-stone-600">Starts</span>
        <input
          v-model="startsOn"
          class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
          type="date"
        >
      </label>
      <label class="block text-sm">
        <span class="mb-1 block text-xs font-medium text-stone-600">Ends</span>
        <input
          v-model="endsOn"
          class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
          type="date"
        >
      </label>
    </form>

    <AdminNotice
      v-if="remote.unavailable"
      title="Reports are not connected"
      description="Add live Supabase credentials to load report totals."
    />

    <AdminNotice
      v-else-if="remote.failed"
      tone="alert"
      title="Reports could not load"
      description="Try another range or refresh the page. Totals will appear when the request succeeds."
    />

    <template v-else>
      <AdminBento
        v-if="remote.loading"
        role="status"
        aria-busy="true"
      >
        <USkeleton class="col-span-2 h-32 rounded-2xl" />
        <USkeleton
          v-for="index in 3"
          :key="index"
          class="col-span-1 h-32 rounded-2xl"
        />
      </AdminBento>

      <template v-else>
        <AdminBento>
          <AdminStat
            v-for="(card, index) in summaryCards"
            :key="card.label"
            :wide="index === 0"
            :tone="index === 0 && !card.tone ? 'dark' : 'default'"
            :label="card.label"
            :value="card.value"
            :odometer="card.odometer"
            :large="card.large"
            :centered="card.centered"
            :fit-value="index === 0 ? card.fitValue : sharedFitValue"
            :hint="card.hint || undefined"
            :value-tone="card.tone === 'bad' ? 'bad' : card.tone === 'good' ? 'good' : null"
          >
            <template
              v-if="card.label === 'Actual sales'"
              #corner
            >
              <button
                type="button"
                class="inline-flex size-11 items-center justify-center rounded-full"
                :class="index === 0 && !card.tone ? 'text-white/70 hover:bg-white/10 hover:text-white' : 'text-stone-400 hover:bg-stone-100 hover:text-stone-700'"
                :aria-pressed="salesVisible"
                :aria-label="salesVisible ? 'Hide sales numbers' : 'Show sales numbers'"
                @click.stop="salesVisible = !salesVisible"
              >
                <UIcon
                  :name="salesVisible ? 'i-lucide-eye' : 'i-lucide-eye-off'"
                  class="size-4"
                />
              </button>
            </template>
            <template
              v-if="card.costComparison"
              #badge
            >
              <AdminDeltaBadge
                :delta="card.costComparison.delta"
                :comparison="card.costComparison.label"
                :empty-label="card.costLabel"
                inverted
              />
              <span class="text-xs text-stone-500">vs {{ card.costComparison.label }}</span>
            </template>
            <template
              v-else-if="card.comparison"
              #badge
            >
              <AdminDeltaBadge
                :delta="card.comparison.delta"
                :comparison="card.comparison.label"
                empty-label="days booked"
              />
            </template>
          </AdminStat>
        </AdminBento>

        <section
          v-if="charts?.trend?.length"
          class="rounded-xl border border-stone-200 bg-white p-5"
        >
          <h3 class="text-sm font-medium text-stone-900">
            <template v-if="data?.type === 'sales'">
              Actual sales {{ bucketLabel }}
            </template>
            <template v-else-if="data?.type === 'expenses'">
              Expenses and commissions {{ bucketLabel }}
            </template>
            <template v-else>
              Actual sales, expenses, and profit {{ bucketLabel }}
            </template>
          </h3>
          <p class="mt-1 mb-4 text-xs text-stone-500">
            Hover a bar to see the amounts.
          </p>
          <ReportTrendChart
            :points="charts.trend"
            :series="[...trendSeries]"
          />
        </section>

        <div
          v-if="charts && data?.type !== 'profit'"
          class="grid gap-4 lg:grid-cols-2"
        >
          <ReportBarList
            v-if="charts.expensesByCategory"
            title="Expenses by category"
            description="Void entries are not counted."
            :items="categoryItems"
            empty-text="No expenses in this range."
            capitalize
          />
          <ReportBarList
            v-if="charts.expensesByVendor"
            title="Top vendors"
            :items="vendorItems"
            empty-text="No expenses in this range."
          />
          <ReportBarList
            v-if="charts.salesByMethod"
            title="Sales by payment method"
            :items="methodItems"
            empty-text="No paid payments in this range."
          />
          <ReportBarList
            v-if="charts.commissionsByCommissioner"
            title="Commissions by commissioner"
            description="Recorded once a booking is approved. Unpaid extensions are not counted."
            :items="commissionerItems"
            empty-text="No commissions in this range."
          >
            <template #legend>
              <ul class="mt-2 flex gap-4 text-xs text-stone-600">
                <li class="flex items-center gap-1.5">
                  <span class="size-2.5 rounded-sm bg-emerald-500" />
                  Collected
                </li>
                <li class="flex items-center gap-1.5">
                  <span class="size-2.5 rounded-sm bg-amber-400" />
                  Unclaimed
                </li>
              </ul>
            </template>
          </ReportBarList>
          <ReportBarList
            v-if="charts.topEquipment"
            title="Top equipment by booking value"
            description="Confirmed bookings starting in this range."
            :items="equipmentItems"
            empty-text="No confirmed bookings in this range."
          />
          <ReportBarList
            v-if="charts.rentalsByStatus"
            title="Bookings by status"
            description="Bookings starting in this range, drafts excluded."
            :items="statusItems"
            format="count"
            empty-text="No bookings in this range."
            capitalize
          />
        </div>
      </template>

      <ul
        v-if="mobileRows.length"
        class="space-y-3 md:hidden"
      >
        <li
          v-for="row in mobileRows"
          :key="row.key"
          class="rounded-xl border border-stone-200 bg-white p-4"
        >
          <p class="font-medium break-words text-stone-900">
            {{ row.title }}
          </p>
          <p class="mt-1 text-sm break-words text-stone-500">
            {{ row.meta }}
          </p>
          <p class="mt-2 text-sm text-stone-900">
            {{ row.value }}
          </p>
        </li>
      </ul>

      <ReportMonthTable
        v-if="data && (data.type === 'overview' || data.type === 'profit')"
        :months="data.months"
      />

      <div
        v-else
        class="hidden overflow-x-auto rounded-xl border border-stone-200 bg-white md:block"
      >
        <table
          v-if="data?.type === 'commissions'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Recorded
              </th>
              <th class="px-4 py-3 font-medium">
                Commissioner
              </th>
              <th class="px-4 py-3 font-medium">
                Rental
              </th>
              <th class="px-4 py-3 font-medium">
                Details
              </th>
              <th class="px-4 py-3 text-right font-medium">
                Amount
              </th>
              <th class="px-4 py-3 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.incurredOn }}
              </td>
              <td class="px-4 py-3">
                {{ row.commissioner }}
              </td>
              <td class="px-4 py-3">
                <NuxtLink
                  v-if="row.rentalCode"
                  :to="`/admin/rentals/${row.rentalCode}`"
                  class="text-lumen-700 hover:underline"
                >
                  {{ row.rentalCode }}
                </NuxtLink>
                <template v-else>
                  —
                </template>
              </td>
              <td class="px-4 py-3 text-stone-500">
                {{ row.description || '—' }}
              </td>
              <td class="px-4 py-3 text-right tabular-nums">
                {{ formatMoney(row.amount) }}
              </td>
              <td class="px-4 py-3">
                <span
                  class="rounded-full px-2 py-0.5 text-xs font-medium capitalize"
                  :class="row.status === 'collected' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'"
                >
                  {{ row.status }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'sales'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Paid on
              </th>
              <th class="px-4 py-3 font-medium">
                Rental
              </th>
              <th class="px-4 py-3 font-medium">
                Kind
              </th>
              <th class="px-4 py-3 font-medium">
                Method
              </th>
              <th class="px-4 py-3 font-medium">
                Amount
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.paidOn }}
              </td>
              <td class="px-4 py-3">
                {{ row.rentalCode || '—' }}
              </td>
              <td class="px-4 py-3">
                {{ paymentKindLabel(row.kind) }}
              </td>
              <td class="px-4 py-3">
                {{ paymentMethodLabel(row.method) }}
              </td>
              <td class="px-4 py-3">
                {{ formatMoney(row.amount) }}
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'expenses'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Incurred
              </th>
              <th class="px-4 py-3 font-medium">
                Name
              </th>
              <th class="px-4 py-3 font-medium">
                Category
              </th>
              <th class="px-4 py-3 font-medium">
                Amount
              </th>
              <th class="px-4 py-3 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.incurredOn }}
              </td>
              <td class="px-4 py-3">
                {{ row.name }}
              </td>
              <td class="px-4 py-3 capitalize">
                {{ row.category }}
              </td>
              <td class="px-4 py-3">
                {{ formatMoney(row.amount) }}
              </td>
              <td class="px-4 py-3">
                <StatusBadge :status="row.status" />
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'rentals'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Code
              </th>
              <th class="px-4 py-3 font-medium">
                Customer
              </th>
              <th class="px-4 py-3 font-medium">
                Dates
              </th>
              <th class="px-4 py-3 font-medium">
                Total
              </th>
              <th class="px-4 py-3 font-medium">
                Status
              </th>
              <th class="px-4 py-3 font-medium">
                Canceled on
              </th>
              <th class="px-4 py-3 font-medium">
                Reason
              </th>
              <th class="px-4 py-3 font-medium">
                Retained
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                <NuxtLink
                  :to="`/admin/rentals/${row.code}`"
                  class="text-lumen-700 hover:underline"
                >
                  {{ row.code }}
                </NuxtLink>
              </td>
              <td class="px-4 py-3">
                {{ row.customerName || '—' }}
              </td>
              <td class="px-4 py-3">
                {{ row.startsOn }} – {{ row.endsOn }}
              </td>
              <td class="px-4 py-3">
                {{ formatMoney(row.totalAmount) }}
              </td>
              <td class="px-4 py-3">
                <StatusBadge :status="row.status" />
              </td>
              <td class="px-4 py-3">
                {{ row.cancelledOn || '—' }}
              </td>
              <td class="px-4 py-3 text-stone-500">
                {{ row.cancelReason || '—' }}
              </td>
              <td class="px-4 py-3">
                {{ row.retainedAmount ? formatMoney(row.retainedAmount) : '—' }}
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'late-fees'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Recorded
              </th>
              <th class="px-4 py-3 font-medium">
                Rental
              </th>
              <th class="px-4 py-3 font-medium">
                Type
              </th>
              <th class="px-4 py-3 font-medium">
                Amount
              </th>
              <th class="px-4 py-3 font-medium">
                Status
              </th>
              <th class="px-4 py-3 font-medium">
                Void reason
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.recordedOn }}
              </td>
              <td class="px-4 py-3">
                <NuxtLink
                  v-if="row.rentalCode"
                  :to="`/admin/rentals/${row.rentalCode}`"
                  class="text-lumen-700 hover:underline"
                >
                  {{ row.rentalCode }}
                </NuxtLink>
                <template v-else>
                  —
                </template>
              </td>
              <td class="px-4 py-3">
                {{ row.type }}
              </td>
              <td class="px-4 py-3">
                {{ formatMoney(row.amount) }}
              </td>
              <td class="px-4 py-3 capitalize">
                {{ row.status === 'void' ? 'voided' : row.status }}
              </td>
              <td class="px-4 py-3 text-stone-500">
                {{ row.voidReason || '—' }}
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'inventory'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Product
              </th>
              <th class="px-4 py-3 font-medium">
                SKU
              </th>
              <th class="px-4 py-3 font-medium">
                Qty
              </th>
              <th class="px-4 py-3 font-medium">
                Rentable
              </th>
              <th class="px-4 py-3 font-medium">
                Value
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.name }}
              </td>
              <td class="px-4 py-3">
                {{ row.sku }}
              </td>
              <td class="px-4 py-3">
                {{ row.quantity }}
              </td>
              <td class="px-4 py-3">
                {{ row.rentable }}
              </td>
              <td class="px-4 py-3">
                {{ formatMoney(row.inventoryValue) }}
              </td>
            </tr>
          </tbody>
        </table>

        <table
          v-else-if="data?.type === 'utilization'"
          class="min-w-full text-left text-sm"
        >
          <thead class="bg-stone-50 text-stone-500">
            <tr>
              <th class="px-4 py-3 font-medium">
                Product
              </th>
              <th class="px-4 py-3 font-medium">
                Booked
              </th>
              <th class="px-4 py-3 font-medium">
                Capacity
              </th>
              <th class="px-4 py-3 font-medium">
                Utilization
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-stone-100">
            <tr
              v-for="row in data.rows"
              :key="row.uuid"
            >
              <td class="px-4 py-3">
                {{ row.name }}
              </td>
              <td class="px-4 py-3">
                {{ row.bookedUnitDays }}
              </td>
              <td class="px-4 py-3">
                {{ row.capacityUnitDays }}
              </td>
              <td class="px-4 py-3">
                {{ Math.round(row.utilization * 100) }}%
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <p
        v-if="data && !data.rows.length"
        class="rounded-xl border border-stone-200 bg-white px-4 py-6 text-sm text-stone-500"
      >
        No rows in this range.
      </p>
    </template>
  </div>
</template>
