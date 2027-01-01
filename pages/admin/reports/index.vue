<script setup lang="ts">
import type { CatalogListResponse, CatalogProduct } from '~/types/catalog'
import type { AdminReport, CommissionReportRow, ExpenseReportRow, InventoryReportRow, LateFeeReportRow, RentalReportRow, ReportBarItem, ReportCharts, ReportComparison, ReportType, SalesReportRow, UtilizationReportRow } from '~/types/report'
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
const compactMoney = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 })
const formatAxisMoney = (value: number) => compactMoney.format(value)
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
const { data: catalog } = await useFetch<CatalogListResponse>('/api/products', {
  query: { pageSize: 24 },
})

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
  icon?: string
  spark?: number[]
  sparkColor?: string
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

interface OverviewKpi {
  label: string
  value: string
  fitValue?: string
  hint?: string
  icon: string
  iconClass: string
  spark?: number[]
  sparkColor?: string
  comparison?: ReportComparison
  inverted?: boolean
  emptyLabel?: string
  odometer?: number
}

const overviewKpis = computed<OverviewKpi[]>(() => {
  const report = data.value
  if (report?.type !== 'overview') {
    return []
  }

  const summary = report.summary
  const commissioners = (charts.value?.commissionsByCommissioner ?? []).filter(point => point.unclaimed > 0).length
  return [
    {
      label: 'Expenses',
      value: reportMoney('Expenses', summary.otherExpenses),
      fitValue: formatMoney(summary.otherExpenses),
      hint: 'Not counting commissions',
      icon: 'i-lucide-receipt',
      iconClass: 'bg-rose-500 text-white',
      spark: trendValues('expenses'),
      sparkColor: '#e11d48',
      comparison: summary.expensesComparison,
      inverted: true,
      emptyLabel: 'expenses',
    },
    {
      label: 'Bookings',
      value: summary.bookings.toLocaleString('en-PH'),
      hint: 'Confirmed bookings starting in this range',
      icon: 'i-lucide-calendar-days',
      iconClass: 'bg-emerald-500 text-white',
      odometer: summary.bookings,
      spark: charts.value?.bookingsTrend,
      sparkColor: '#16a34a',
      comparison: summary.bookingsComparison,
      emptyLabel: 'bookings',
    },
    {
      label: 'Unclaimed Commission',
      value: formatMoney(summary.unclaimedCommissions),
      fitValue: formatMoney(summary.unclaimedCommissions),
      hint: commissioners === 1 ? '1 commissioner in this range' : `${commissioners} commissioners in this range`,
      icon: 'i-lucide-star',
      iconClass: 'bg-amber-400 text-white',
      spark: charts.value?.unclaimedTrend,
      sparkColor: '#eab308',
    },
  ]
})

const sharedFitValue = computed(() => {
  if (data.value?.type !== 'overview') {
    return undefined
  }

  return summaryCards.value
    .filter(card => card.label !== 'Actual sales' && card.odometer === undefined)
    .map(card => card.fitValue ?? card.value)
    .sort((left, right) => right.length - left.length)[0]
})

const overviewLead = computed(() => data.value?.type === 'overview' ? summaryCards.value[0] : undefined)
const bentoCards = computed(() => data.value?.type === 'overview' ? summaryCards.value.slice(1) : summaryCards.value)

const summaryCards = computed<SummaryCard[]>(() => {
  const report = data.value
  if (!report) {
    return []
  }

  if (report.type === 'overview') {
    const summary = report.summary
    return [
      { label: 'Actual sales', value: reportMoney('Actual sales', summary.actualSales), fitValue: formatMoney(summary.actualSales), hint: `${summary.paidCount} sale${summary.paidCount === 1 ? '' : 's'} on the rental dates, after commissions on fully paid and confirmed bookings`, large: true },
      { label: 'Commissions', value: formatMoney(summary.commissions), hint: `Already taken off actual sales · ${formatMoney(summary.unclaimedCommissions)} unclaimed`, costComparison: summary.commissionsComparison, costLabel: 'commissions', large: true },
      { label: 'Net profit', value: reportMoney('Net profit', summary.profit), fitValue: formatMoney(summary.profit), hint: `Actual sales minus expenses · ${percent(summary.margin)}`, spark: trendValues('profit'), sparkColor: '#16a34a', tone: profitTone(summary.profit), large: true },
      { label: 'Refunds', value: formatMoney(summary.refunds), hint: 'Money given back, already taken off sales', large: true },
      { label: 'Days booked', value: summary.bookedDays.toLocaleString('en-PH'), hint: 'Days rented across those bookings, counting an hourly booking as 1 day', comparison: summary.bookedDaysComparison, large: true, centered: true },
      { label: 'Booking value', value: reportMoney('Booking value', summary.bookedValue), fitValue: formatMoney(summary.bookedValue), hint: 'Rental totals, including unpaid extensions', comparison: summary.bookedValueComparison, large: true },
      { label: 'Average booking', value: formatMoney(summary.averageBooking), comparison: summary.averageBookingComparison, large: true },
      { label: 'Canceled bookings', value: String(summary.canceledBookings), hint: `${formatMoney(summary.canceledValue)} rental total`, odometer: summary.canceledBookings, large: true },
      { label: 'Rejected bookings', value: String(summary.rejectedBookings), hint: 'Rejected bookings starting in this range', odometer: summary.rejectedBookings, large: true },
      { label: 'Discounts', value: formatMoney(summary.discounts), hint: 'Voucher and wallet credit on confirmed bookings', large: true },
      { label: 'Late fees paid', value: formatMoney(summary.lateFeesPaid), hint: 'Paid late fees in this range', large: true },
      { label: 'Late fees voided', value: formatMoney(summary.lateFeesVoided), hint: 'Voided late fees in this range', large: true },
    ]
  }

  if (report.type === 'sales') {
    return [
      { label: 'Actual sales', value: reportMoney('Actual sales', report.summary.total), fitValue: formatMoney(report.summary.total), hint: 'Rent on the rental dates, minus deposits held and commissions on fully paid and confirmed bookings', icon: 'i-lucide-banknote' },
      { label: 'Sales rows', value: String(report.summary.count) },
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
      { label: 'Actual sales', value: reportMoney('Actual sales', report.summary.actualSales), fitValue: formatMoney(report.summary.actualSales), hint: 'After commissions on fully paid and confirmed bookings, deposits not counted', icon: 'i-lucide-banknote' },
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

function trendValues(key: 'sales' | 'expenses' | 'commissions' | 'profit') {
  return (charts.value?.trend ?? []).map(point => point[key])
}

const METHOD_COLORS: Record<string, string> = {
  'Bank transfer': '#2563eb',
  'GCash': '#16a34a',
  'Cash': '#eab308',
  'Maya': '#7c3aed',
  'Not recorded': '#a8a29e',
}

const STATUS_COLORS: Record<string, string> = {
  pending: '#d97706',
  awaiting_payment: '#f59e0b',
  paid: '#0284c7',
  approved: '#4f46e5',
  ready_for_pickup: '#7c3aed',
  active: '#0f766e',
  overdue: '#dc2626',
  returned: '#65a30d',
  completed: '#1e3a8a',
  cancelled: '#f43f5e',
  rejected: '#78716c',
}

const salesHidden = computed(() => !salesVisible.value)

function chartMoney(amount: number, hide = salesHidden.value) {
  const value = formatMoney(amount)
  return hide ? maskCountedAmount(value) : value
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

const vendorItems = computed<ReportBarItem[]>(() => (charts.value?.expensesByVendor ?? []).map(point => ({
  label: point.label,
  hint: point.count === 1 ? '1 entry' : `${point.count} entries`,
  segments: [{ value: point.value, class: 'bg-stone-500' }],
})))
const methodDonut = computed(() => (charts.value?.salesByMethod ?? []).map(point => ({
  label: point.label,
  value: point.value,
  hint: plural(point.count, 'payment'),
})))
const statusDonut = computed(() => (charts.value?.rentalsByStatus ?? []).map(point => ({
  label: point.label,
  value: point.value,
})))
const categoryBars = computed(() => (charts.value?.expensesByCategory ?? []).map(point => ({
  key: point.label,
  label: point.label.replaceAll('_', ' '),
  value: point.value,
  hint: point.count === 1 ? '1 entry' : `${point.count} entries`,
})))
const categoryTotal = computed(() => categoryBars.value.reduce((sum, point) => sum + point.value, 0))
const expenseComparison = computed(() => data.value?.type === 'overview' ? data.value.summary.expensesComparison : null)
const expenseDeltaLabel = computed(() => {
  const delta = expenseComparison.value?.delta
  if (!delta) {
    return ''
  }
  if (delta.percent === null) {
    return 'New'
  }
  if (delta.direction === 'flat') {
    return '0%'
  }
  return `${delta.direction === 'down' ? '-' : '+'}${delta.percent}%`
})
const leadEquipmentImage = computed(() => {
  const name = charts.value?.topEquipment?.[0]?.label
  if (!name) {
    return null
  }
  return catalog.value?.items.find((item: CatalogProduct) => item.name === name)?.images[0]?.url ?? null
})
const commissionerItems = computed<ReportBarItem[]>(() => (charts.value?.commissionsByCommissioner ?? []).map(point => ({
  label: point.name,
  hint: `${plural(point.count, 'booking')} · ${formatMoney(point.unclaimed)} unclaimed · ${formatMoney(point.collected)} collected`,
  segments: [
    { value: point.collected, class: 'bg-emerald-500' },
    { value: point.unclaimed, class: 'bg-amber-400' },
  ],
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
    return report.rows.map((row: CommissionReportRow) => ({
      key: row.uuid,
      title: row.commissioner,
      meta: `${row.incurredOn} · ${row.rentalCode || '—'} · ${row.status}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'sales') {
    return report.rows.map((row: SalesReportRow) => ({
      key: row.uuid,
      title: row.rentalCode || 'Sale',
      meta: `${row.paidOn} · ${paymentKindLabel(row.kind)} · ${paymentMethodLabel(row.method)}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'expenses') {
    return report.rows.map((row: ExpenseReportRow) => ({
      key: row.uuid,
      title: row.name,
      meta: `${row.incurredOn} · ${row.category}`,
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'rentals') {
    return report.rows.map((row: RentalReportRow) => ({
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
    return report.rows.map((row: LateFeeReportRow) => ({
      key: row.uuid,
      title: row.rentalCode || 'Late fee',
      meta: [row.recordedOn, row.status, row.type, row.voidReason || ''].filter(Boolean).join(' · '),
      value: formatMoney(row.amount),
    }))
  }

  if (report.type === 'inventory') {
    return report.rows.map((row: InventoryReportRow) => ({
      key: row.uuid,
      title: row.name,
      meta: `${row.sku} · ${row.rentable} rentable of ${row.quantity}`,
      value: formatMoney(row.inventoryValue),
    }))
  }

  return report.rows.map((row: UtilizationReportRow) => ({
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
        <div
          v-if="overviewLead"
          class="grid w-full min-w-0 grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
        >
          <AdminStat
            class="h-full"
            tone="dark"
            icon="i-lucide-banknote"
            :label="overviewLead.label"
            :value="overviewLead.value"
            :large="overviewLead.large"
            :fit-value="overviewLead.fitValue"
            :hint="overviewLead.hint || undefined"
            middle
          >
            <template #corner>
              <button
                type="button"
                class="inline-flex size-11 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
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
          </AdminStat>
          <ReportKpiCard
            v-for="card in overviewKpis"
            :key="card.label"
            :label="card.label"
            :value="card.value"
            :fit-value="card.fitValue"
            :hint="card.hint"
            :icon="card.icon"
            :icon-class="card.iconClass"
            :spark="card.spark"
            :spark-color="card.sparkColor"
            :comparison="card.comparison"
            :inverted="card.inverted"
            :empty-label="card.emptyLabel"
            :odometer="card.odometer"
          />
        </div>

        <AdminBento>
          <AdminStat
            v-for="(card, index) in bentoCards"
            :key="card.label"
            :wide="data?.type !== 'overview' && index === 0"
            :tone="data?.type !== 'overview' && index === 0 && !card.tone ? 'dark' : 'default'"
            :label="card.label"
            :value="card.value"
            :icon="card.icon"
            :odometer="card.odometer"
            :large="card.large"
            :centered="card.centered"
            :fit-value="data?.type !== 'overview' && index === 0 ? card.fitValue : sharedFitValue"
            :hint="card.hint || undefined"
            :value-tone="card.tone === 'bad' ? 'bad' : card.tone === 'good' ? 'good' : null"
          >
            <template
              v-if="card.label === 'Actual sales' || (card.comparison && (card.label === 'Booking value' || card.label === 'Average booking' || card.label === 'Days booked'))"
              #corner
            >
              <button
                v-if="card.label === 'Actual sales'"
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
              <AdminDeltaBadge
                v-else-if="card.comparison"
                :delta="card.comparison.delta"
                :comparison="card.comparison.label"
                :empty-label="card.label === 'Days booked' ? 'days booked' : card.label === 'Average booking' ? 'average booking' : 'booking value'"
              />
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
            <AdminSparkline
              v-if="card.spark?.length"
              :values="card.spark"
              :color="card.sparkColor"
            />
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
          v-if="charts && data?.type !== 'profit' && (charts.salesByMethod || charts.expensesByCategory)"
          class="grid gap-4 lg:grid-cols-2"
        >
          <ReportChartCard
            v-if="charts.salesByMethod"
            title="Sales by Payment Method"
            icon="i-lucide-chart-column"
            icon-class="bg-blue-50 text-blue-600"
          >
            <AdminDonutChart
              v-if="methodDonut.length"
              layout="split"
              :points="methodDonut"
              :colors="METHOD_COLORS"
              total-label="Total Sales"
              :format="(value: number) => chartMoney(value)"
            />
            <p
              v-else
              class="text-sm text-stone-500"
            >
              No paid payments in this range.
            </p>
          </ReportChartCard>
          <ReportChartCard
            v-if="charts.expensesByCategory"
            title="Expenses by Category"
            icon="i-lucide-wallet"
            icon-class="bg-rose-50 text-rose-600"
            description="Void entries are not counted."
          >
            <div
              v-if="categoryBars.length"
              class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem]"
            >
              <AdminBarChart
                compact
                hide-total
                tone="rose"
                :points="categoryBars"
                total-label="Total expenses"
                :concealed="salesHidden"
                :format="(value: number) => formatMoney(value)"
                :format-axis="formatAxisMoney"
              />
              <div class="relative flex min-h-36 flex-col justify-center overflow-hidden rounded-2xl bg-rose-50 px-4 py-4">
                <p class="text-xs font-medium text-stone-500">
                  Total Expenses
                </p>
                <p class="mt-1 text-xl font-semibold tabular-nums text-stone-900">
                  {{ chartMoney(categoryTotal, salesHidden) }}
                </p>
                <p
                  v-if="expenseDeltaLabel"
                  class="mt-2 flex items-center gap-1 text-sm font-semibold text-rose-500"
                >
                  <UIcon
                    :name="expenseComparison?.delta.direction === 'down' ? 'i-lucide-arrow-down' : 'i-lucide-arrow-up'"
                    class="size-3.5"
                  />
                  {{ expenseDeltaLabel }}
                </p>
                <UIcon
                  name="i-lucide-wallet"
                  class="pointer-events-none absolute bottom-3 right-3 size-10 text-rose-200"
                />
              </div>
            </div>
            <p
              v-else
              class="text-sm text-stone-500"
            >
              No expenses in this range.
            </p>
          </ReportChartCard>
        </div>

        <div
          v-if="charts && data?.type !== 'profit' && (charts.rentalsByStatus || charts.topEquipment || charts.commissionsByCommissioner)"
          class="grid gap-4"
          :class="data?.type === 'overview' ? 'lg:grid-cols-3' : 'lg:grid-cols-2'"
        >
          <ReportChartCard
            v-if="charts.rentalsByStatus"
            title="Bookings by Status"
            icon="i-lucide-pie-chart"
            icon-class="bg-indigo-50 text-indigo-600"
            description="Bookings starting in this range, drafts excluded."
          >
            <AdminDonutChart
              v-if="statusDonut.length"
              layout="split"
              :points="statusDonut"
              :colors="STATUS_COLORS"
              total-label="Total"
              :format="(value: number) => String(value)"
            />
            <p
              v-else
              class="text-sm text-stone-500"
            >
              No bookings in this range.
            </p>
          </ReportChartCard>
          <ReportChartCard
            v-if="charts.topEquipment"
            title="Top Equipment by Booking Value"
            icon="i-lucide-trophy"
            icon-class="bg-amber-50 text-amber-600"
            description="Confirmed bookings starting in this range."
          >
            <ReportEquipmentLead
              :items="charts.topEquipment"
              :image-url="leadEquipmentImage"
              :concealed="salesHidden"
            />
          </ReportChartCard>
          <ReportChartCard
            v-if="charts.commissionsByCommissioner"
            title="Commissions by Commissioner"
            icon="i-lucide-users"
            icon-class="bg-amber-50 text-amber-600"
            description="Recorded once a booking is approved. Unpaid extensions are not counted."
          >
            <ul class="mb-3 flex gap-4 text-xs text-stone-600">
              <li class="flex items-center gap-1.5">
                <span class="size-2.5 rounded-sm bg-emerald-500" />
                Collected
              </li>
              <li class="flex items-center gap-1.5">
                <span class="size-2.5 rounded-sm bg-amber-400" />
                Unclaimed
              </li>
            </ul>
            <ReportRankList
              :items="commissionerItems"
              empty-text="No commissions in this range."
            />
          </ReportChartCard>
        </div>

        <ReportChartCard
          v-if="charts?.expensesByVendor && data?.type !== 'profit'"
          title="Top vendors"
          icon="i-lucide-store"
          icon-class="bg-stone-100 text-stone-600"
        >
          <ReportRankList
            :items="vendorItems"
            empty-text="No expenses in this range."
            :concealed="salesHidden"
          />
        </ReportChartCard>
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
                Rental date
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
