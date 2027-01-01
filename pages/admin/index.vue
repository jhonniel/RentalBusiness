<script setup lang="ts">
import type { AdminAnalytics, AdminSalesChart } from '~/types/analytics'
import AdminDeltaBadge from '~/components/admin/AdminDeltaBadge.vue'
import { useSignInRedirect } from '~/composables/useSignInRedirect'
import { maskCountedAmount } from '~/utils/count-up'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Admin dashboard',
  path: '/admin',
})

const { formatMoney } = useCurrency()
const [
  { data, error, pending },
  { data: initialSalesChart, error: initialSalesChartError },
] = await Promise.all([
  useFetch<AdminAnalytics>('/api/admin/analytics', {
    key: 'admin-dashboard-analytics',
  }),
  useFetch<AdminSalesChart>('/api/admin/analytics/sales', {
    key: 'admin-dashboard-sales-chart',
  }),
])
const hasData = computed(() => Boolean(data.value))
const remote = useRemoteState(error, pending, hasData)
useSignInRedirect(error)
const dayLabel = new Intl.DateTimeFormat('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const compactMoney = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', notation: 'compact', maximumFractionDigits: 1 })
const formatDay = (date: string) => dayLabel.format(new Date(`${date}T00:00:00Z`))
const formatAxisMoney = (value: number) => compactMoney.format(value)
const salesMonthLabel = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const salesMonthName = new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' })
const salesMonthTick = new Intl.DateTimeFormat('en-PH', { month: 'short', timeZone: 'UTC' })
const salesRange = ref('recent')
const salesFilterOpen = ref(false)
const salesOpenYear = ref('')
const salesQuery = computed(() => {
  if (salesRange.value.startsWith('month:')) {
    return { month: salesRange.value.slice(6) }
  }
  if (salesRange.value.startsWith('year:')) {
    return { year: salesRange.value.slice(5) }
  }
  return {}
})
const salesChart = ref<AdminSalesChart | null>(initialSalesChart.value ?? null)
const salesChartError = ref<{ statusCode?: number } | null>(initialSalesChartError.value)
const salesChartPending = ref(false)
let salesChartRequest = 0
useSignInRedirect(salesChartError)
async function loadSalesChart() {
  const request = ++salesChartRequest
  salesChartPending.value = true
  try {
    const next = await $fetch<AdminSalesChart>('/api/admin/analytics/sales', {
      query: salesQuery.value,
    })
    if (request === salesChartRequest) {
      salesChart.value = next
      salesChartError.value = null
    }
  }
  catch (caught) {
    if (request === salesChartRequest) {
      salesChartError.value = caught as { statusCode?: number }
    }
  }
  finally {
    if (request === salesChartRequest) {
      salesChartPending.value = false
    }
  }
}
watch(salesRange, () => {
  void loadSalesChart()
})
const salesYears = computed(() => salesChart.value?.years ?? [])
const salesMonthsByYear = computed(() => {
  const groups: Record<string, Array<{ value: string, label: string }>> = {}
  for (const month of salesChart.value?.months ?? []) {
    const year = month.slice(0, 4)
    groups[year] ??= []
    groups[year].push({
      value: `month:${month}`,
      label: salesMonthName.format(new Date(`${month}-01T00:00:00Z`)),
    })
  }
  return groups
})
const salesFilterLabel = computed(() => {
  if (salesRange.value === 'recent') {
    return 'Last 14 days'
  }
  if (salesRange.value.startsWith('year:')) {
    return salesRange.value.slice(5)
  }
  return salesMonthLabel.format(new Date(`${salesRange.value.slice(6)}-01T00:00:00Z`))
})
function chooseSalesRange(value: string) {
  salesRange.value = value
  salesFilterOpen.value = false
}
function openSalesYear(year: string) {
  salesOpenYear.value = salesOpenYear.value === year ? '' : year
  salesRange.value = `year:${year}`
}
watch(salesFilterOpen, (open) => {
  if (!open) {
    return
  }
  if (salesRange.value.startsWith('year:')) {
    salesOpenYear.value = salesRange.value.slice(5)
  }
  if (salesRange.value.startsWith('month:')) {
    salesOpenYear.value = salesRange.value.slice(6, 10)
  }
})
const salesChartMatchesRange = computed(() => {
  const chart = salesChart.value
  if (!chart) {
    return false
  }
  if (salesRange.value === 'recent') {
    return !chart.month && !chart.year
  }
  if (salesRange.value.startsWith('month:')) {
    return chart.month === salesRange.value.slice(6)
  }
  return chart.year === salesRange.value.slice(5)
})
const salesPoints = computed(() => {
  if (salesChartMatchesRange.value) {
    return salesChart.value?.points ?? []
  }
  return salesRange.value === 'recent' ? data.value?.salesByDay ?? [] : []
})
const salesGrain = computed(() => salesChartMatchesRange.value ? salesChart.value?.grain ?? 'day' : 'day')
const salesChartTitle = computed(() => {
  if (salesRange.value === 'recent') {
    return 'Actual sales · 14 days'
  }
  if (salesRange.value.startsWith('year:')) {
    return `Actual sales · ${salesRange.value.slice(5)}`
  }
  const month = salesRange.value.slice(6)
  return `Actual sales · ${salesMonthLabel.format(new Date(`${month}-01T00:00:00Z`))}`
})
const formatSalesLabel = (label: string) => salesGrain.value === 'month'
  ? salesMonthLabel.format(new Date(`${label}-01T00:00:00Z`))
  : formatDay(label)
const formatSalesTick = (label: string) => {
  if (salesGrain.value === 'month') {
    return salesMonthTick.format(new Date(`${label}-01T00:00:00Z`))
  }
  const day = Number(label.slice(8, 10))
  const points = salesPoints.value
  if (points.length <= 16) {
    return String(day)
  }
  const first = points[0]?.label
  const last = points[points.length - 1]?.label
  if (label === first || label === last || day % 5 === 0) {
    return String(day)
  }
  return ''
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
  cancelled: '#a8a29e',
  rejected: '#78716c',
  draft: '#d6d3d1',
}
const COMMISSIONER_CHART_LIMIT = 8
const commissionerBars = computed(() => (data.value?.commissionerRanks ?? []).slice(0, COMMISSIONER_CHART_LIMIT).map(rank => ({
  key: rank.uuid,
  label: `${rank.firstName} ${rank.lastName}`.trim(),
  value: rank.commissionAmount,
  hint: `${rank.bookings} booking${rank.bookings === 1 ? '' : 's'}`,
})))
const hiddenCommissioners = computed(() => Math.max(0, (data.value?.commissionerRanks.length ?? 0) - COMMISSIONER_CHART_LIMIT))

const kpis = computed(() => data.value?.kpis)
const promoSale = computed(() => data.value?.promoSale)
const todayOps = computed(() => data.value?.todayOps)
const openMoney = computed(() => data.value?.openMoney)
const kitUtilization = computed(() => data.value?.kitUtilization)
const addonUtilization = computed(() => data.value?.addonUtilization)
const salesVisible = useCookie('jry-admin-dashboard-sales-visible', {
  default: () => true,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 365,
})
const money = (value?: number) => value === undefined ? '—' : formatMoney(value)
const salesMoney = (value?: number) => salesVisible.value ? money(value) : maskCountedAmount(money(value))
const count = (value?: number) => value === undefined ? '—' : String(value)
function utilizationTone(percent?: number) {
  const value = percent ?? 0
  if (value >= 80) {
    return 'warn' as const
  }
  if (value >= 40) {
    return 'good' as const
  }
  return 'default' as const
}
const promoLeaderLabel = computed(() => {
  const promo = promoSale.value
  if (!promo || promo.leader === 'none') {
    return 'No bookings this month yet.'
  }
  if (promo.leader === 'tie') {
    return 'Sale and regular bookings are even this month.'
  }
  if (promo.leader === 'sale') {
    return 'Sale-priced bookings lead this month.'
  }
  return 'Regular-priced bookings lead this month.'
})
const promoBars = computed(() => {
  const promo = promoSale.value
  if (!promo) {
    return []
  }
  return [
    {
      key: 'regular',
      label: 'Regular price',
      value: promo.regularBookings,
      hint: `${salesMoney(promo.regularRentAmount)} actual`,
    },
    {
      key: 'sale',
      label: 'Sale price',
      value: promo.saleBookings,
      hint: `${salesMoney(promo.saleRentAmount)} actual`,
    },
  ]
})
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Dashboard"
      description="Sales, today’s pickups and returns, open balances, kit utilization, commissioner rankings, and most-rented equipment. Totals are computed on the server in Asia/Manila."
    />

    <AdminNotice
      v-if="remote.unavailable"
      title="Analytics are not connected"
      description="Add live Supabase credentials to load operations KPIs."
    />

    <AdminNotice
      v-else-if="remote.failed"
      tone="alert"
      title="Analytics could not load"
      description="Try again in a moment. Operations KPIs will appear when the request succeeds."
    />

    <AdminBento
      v-else-if="remote.loading"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="col-span-2 h-36 rounded-2xl" />
      <USkeleton
        v-for="index in 10"
        :key="index"
        class="col-span-1 h-28 rounded-2xl"
      />
    </AdminBento>

    <AdminBento v-else>
      <AdminStat
        wide
        tone="dark"
        label="Actual sales · all time"
        :value="salesMoney(kpis?.totalSales)"
        hint="Paid rent on the rental dates, after discounts. Deposits are held. Commission comes off when the booking is fully paid and confirmed, even before the rental is done."
        to="/admin/sales"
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
      <AdminStat
        label="Today"
        icon="i-lucide-sun"
        :value="salesMoney(kpis?.todaySales)"
        hint="Actual sales"
      />
      <AdminStat
        label="This month"
        icon="i-lucide-calendar-days"
        :value="salesMoney(kpis?.monthSales)"
        hint="Actual sales"
      >
        <template
          v-if="kpis?.monthSalesDelta"
          #badge
        >
          <AdminDeltaBadge
            :delta="kpis.monthSalesDelta"
            comparison="last month"
          />
          <span class="text-xs text-stone-500">vs last month</span>
        </template>
      </AdminStat>
      <AdminStat
        label="Net revenue"
        icon="i-lucide-wallet"
        tone="accent"
        :value="salesMoney(kpis?.netRevenue)"
        to="/admin/reports"
      >
        <template
          v-if="kpis?.netRevenueShare"
          #badge
        >
          <AdminDeltaBadge
            :delta="kpis.netRevenueShare"
            share-of="total sales"
          />
          <span class="text-xs text-stone-500">of total sales</span>
        </template>
      </AdminStat>
      <AdminStat
        label="All spending"
        icon="i-lucide-receipt"
        :value="salesMoney(kpis?.totalSpent)"
        to="/admin/expenses"
      />

      <AdminStat
        label="Pending"
        icon="i-lucide-hourglass"
        :value="count(kpis?.pendingRentals)"
        hint="Waiting for approval"
        to="/admin/rentals"
      />
      <AdminStat
        label="Active"
        icon="i-lucide-activity"
        :value="count(kpis?.activeRentals)"
        hint="Out with customers"
        to="/admin/rentals"
      />
      <AdminStat
        label="Upcoming"
        icon="i-lucide-calendar-clock"
        :value="count(kpis?.upcomingRentals)"
        to="/admin/calendar"
      />
      <AdminStat
        label="Overdue"
        icon="i-lucide-alarm-clock"
        :tone="(kpis?.overdueRentals ?? 0) > 0 ? 'warn' : 'default'"
        :value="count(kpis?.overdueRentals)"
        :hint="(kpis?.overdueRentals ?? 0) > 0 ? 'Past return time' : 'All on time'"
        to="/admin/rentals?status=overdue"
      />
      <AdminStat
        label="Customers"
        icon="i-lucide-users"
        :value="count(kpis?.totalCustomers)"
        to="/admin/customers"
      />
      <AdminStat
        label="Inventory value"
        icon="i-lucide-boxes"
        :value="salesMoney(kpis?.inventoryValue)"
        to="/admin/inventory"
      />

      <AdminTile
        size="third"
        title="Today"
        icon="i-lucide-sun"
        description="Pickups, returns, and awaiting payment (Asia/Manila)."
        to="/admin/rentals"
      >
        <div class="space-y-2">
          <NuxtLink
            to="/admin/calendar"
            class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm transition hover:bg-stone-100"
          >
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Pickups
            </p>
            <p class="text-lg font-semibold tabular-nums text-stone-900">
              <AdminCount :value="count(todayOps?.pickupsToday)" />
            </p>
          </NuxtLink>
          <NuxtLink
            to="/admin/rentals?group=active"
            class="flex items-center justify-between rounded-lg bg-stone-50 px-3 py-2 text-sm transition hover:bg-stone-100"
          >
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Returns
            </p>
            <p class="text-lg font-semibold tabular-nums text-stone-900">
              <AdminCount :value="count(todayOps?.returnsToday)" />
            </p>
          </NuxtLink>
          <NuxtLink
            to="/admin/rentals?status=awaiting_payment"
            class="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-2 text-sm transition hover:bg-amber-100"
          >
            <p class="text-xs font-medium uppercase tracking-wide text-amber-800">
              Awaiting payment
            </p>
            <p class="text-lg font-semibold tabular-nums text-stone-900">
              <AdminCount :value="count(todayOps?.awaitingPayment)" />
            </p>
          </NuxtLink>
        </div>
      </AdminTile>

      <AdminTile
        size="third"
        title="Open money"
        icon="i-lucide-banknote"
        description="Rent still to collect on confirmed bookings awaiting payment, unpaid balances, and extensions, plus deposits still held on fully paid open bookings. Draft, pending approval, completed, cancelled, and archived bookings stay out of Unpaid rent."
        to="/admin/rentals"
      >
        <div class="space-y-2">
          <div class="rounded-lg bg-stone-50 px-3 py-2 text-sm">
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Unpaid rent
            </p>
            <p class="mt-1 text-lg font-semibold tabular-nums text-stone-900">
              <AdminCount :value="salesMoney(openMoney?.unpaidRentBalance)" />
            </p>
            <p class="mt-0.5 text-xs text-stone-500">
              <AdminCount :value="count(openMoney?.unpaidRentBookings)" /> booking{{ (openMoney?.unpaidRentBookings ?? 0) === 1 ? '' : 's' }}
            </p>
          </div>
          <div class="rounded-lg bg-stone-50 px-3 py-2 text-sm">
            <p class="text-xs font-medium uppercase tracking-wide text-stone-500">
              Deposits held
            </p>
            <p class="mt-1 text-lg font-semibold tabular-nums text-stone-900">
              <AdminCount :value="salesMoney(openMoney?.depositsHeld)" />
            </p>
            <p class="mt-0.5 text-xs text-stone-500">
              <AdminCount :value="count(openMoney?.depositsHeldCount)" /> booking{{ (openMoney?.depositsHeldCount ?? 0) === 1 ? '' : 's' }}
            </p>
          </div>
        </div>
      </AdminTile>

      <AdminTile
        size="third"
        title="Rentals by status"
        icon="i-lucide-clipboard-list"
        to="/admin/rentals"
      >
        <AdminDonutChart
          v-if="data?.rentalsByStatus.length"
          compact
          :points="data.rentalsByStatus"
          :colors="STATUS_COLORS"
          total-label="Rentals"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          No rentals yet.
        </p>
      </AdminTile>

      <AdminTile
        size="half"
        title="Promo Sale"
        icon="i-lucide-badge-percent"
        description="Sale vs regular this month, using the rental dates. Amounts are actual sales after discounts. Commission comes off when the booking is fully paid and confirmed, even before the rental is done."
        to="/admin/rentals"
      >
        <template v-if="promoBars.some(bar => bar.value > 0)">
          <AdminBarChart
            compact
            :points="promoBars"
            total-label="Bookings this month"
            :format="(value: number) => String(value)"
            :format-axis="(value: number) => String(value)"
          />
          <p class="mt-2 text-xs text-stone-500">
            {{ promoLeaderLabel }}
          </p>
        </template>
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Sale vs regular booking counts appear after rentals are created this month.
        </p>
      </AdminTile>

      <AdminTile
        size="half"
        title="Utilization"
        icon="i-lucide-gauge"
        description="Kits and add-ons booked or out versus capacity, with the most-booked items."
        to="/admin/inventory"
      >
        <div class="grid gap-4 sm:grid-cols-2 sm:gap-5">
          <div class="@container min-w-0 overflow-hidden">
            <p class="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Kits
            </p>
            <div class="mt-2 flex min-w-0 items-start gap-2 @min-[18rem]:gap-2.5">
              <div class="shrink-0">
                <AdminProgressRing
                  compact
                  :value="kitUtilization?.unitsOut ?? 0"
                  :max="kitUtilization?.capacityUnits ?? 0"
                  label="Booked"
                  :tone="utilizationTone(kitUtilization?.utilizationPercent)"
                  :hint="`${count(kitUtilization?.unitsAvailable)} free`"
                  :format="(value: number) => String(value)"
                />
              </div>
              <ol
                v-if="kitUtilization?.top?.length"
                class="min-w-0 flex-1 space-y-0.5 overflow-hidden pt-0.5"
              >
                <li
                  v-for="(item, index) in kitUtilization.top.slice(0, 7)"
                  :key="item.uuid"
                  class="flex min-w-0 flex-col gap-0.5 text-xs @min-[18rem]:flex-row @min-[18rem]:items-center @min-[18rem]:gap-1"
                >
                  <p class="flex min-w-0 items-center gap-1 @min-[18rem]:contents">
                    <span class="w-3 shrink-0 tabular-nums text-stone-400">{{ index + 1 }}</span>
                    <span class="min-w-0 flex-1 break-words leading-snug text-stone-800 @min-[18rem]:truncate">{{ item.name }}</span>
                  </p>
                  <p class="flex items-center gap-1 pl-4 tabular-nums text-stone-500 @min-[18rem]:contents @min-[18rem]:pl-0">
                    <span
                      class="rounded-full px-1 py-0.5 text-[10px] font-semibold @min-[18rem]:px-1.5"
                      :class="item.availableQuantity > 0
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-stone-100 text-stone-600'"
                    >
                      {{ item.availableQuantity }} avail
                    </span>
                    <span class="shrink-0 text-[10px] @min-[18rem]:text-xs">
                      <AdminCount :value="String(item.quantity)" />
                    </span>
                  </p>
                </li>
              </ol>
              <p
                v-else
                class="min-w-0 pt-2 text-xs text-stone-500"
              >
                No kit bookings yet.
              </p>
            </div>
          </div>
          <div class="@container min-w-0 overflow-hidden">
            <p class="text-xs font-semibold uppercase tracking-wide text-stone-500">
              Add-ons
            </p>
            <div class="mt-2 flex min-w-0 items-start gap-2 @min-[18rem]:gap-2.5">
              <div class="shrink-0">
                <AdminProgressRing
                  compact
                  :value="addonUtilization?.unitsOut ?? 0"
                  :max="addonUtilization?.capacityUnits ?? 0"
                  label="Booked"
                  :tone="utilizationTone(addonUtilization?.utilizationPercent)"
                  :hint="`${count(addonUtilization?.unitsAvailable)} free`"
                  :format="(value: number) => String(value)"
                />
              </div>
              <ol
                v-if="addonUtilization?.top?.length"
                class="min-w-0 flex-1 space-y-0.5 overflow-hidden pt-0.5"
              >
                <li
                  v-for="(item, index) in addonUtilization.top.slice(0, 7)"
                  :key="item.uuid"
                  class="flex min-w-0 flex-col gap-0.5 text-xs @min-[18rem]:flex-row @min-[18rem]:items-center @min-[18rem]:gap-1"
                >
                  <p class="flex min-w-0 items-center gap-1 @min-[18rem]:contents">
                    <span class="w-3 shrink-0 tabular-nums text-stone-400">{{ index + 1 }}</span>
                    <span class="min-w-0 flex-1 break-words leading-snug text-stone-800 @min-[18rem]:truncate">{{ item.name }}</span>
                  </p>
                  <p class="flex items-center gap-1 pl-4 tabular-nums text-stone-500 @min-[18rem]:contents @min-[18rem]:pl-0">
                    <span
                      class="rounded-full px-1 py-0.5 text-[10px] font-semibold @min-[18rem]:px-1.5"
                      :class="item.availableQuantity > 0
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-stone-100 text-stone-600'"
                    >
                      {{ item.availableQuantity }} avail
                    </span>
                    <span class="shrink-0 text-[10px] @min-[18rem]:text-xs">
                      <AdminCount :value="String(item.quantity)" />
                    </span>
                  </p>
                </li>
              </ol>
              <p
                v-else
                class="min-w-0 pt-2 text-xs text-stone-500"
              >
                No add-on bookings yet.
              </p>
            </div>
          </div>
        </div>
      </AdminTile>

      <AdminTile
        size="full"
        :title="salesChartTitle"
        icon="i-lucide-chart-line"
      >
        <template #action>
          <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
            <UPopover
              v-model:open="salesFilterOpen"
              :content="{ align: 'end', side: 'bottom', sideOffset: 6 }"
            >
              <button
                id="dashboard-sales-month"
                type="button"
                class="inline-flex max-w-[11.5rem] items-center gap-1 rounded-md border border-stone-200 bg-white px-2 py-1 text-xs text-stone-700"
                aria-haspopup="listbox"
                :aria-expanded="salesFilterOpen"
              >
                <span class="min-w-0 truncate">{{ salesFilterLabel }}</span>
                <UIcon
                  name="i-lucide-chevron-down"
                  class="size-3.5 shrink-0 text-stone-400"
                />
              </button>
              <template #content>
                <div class="min-w-44 py-1">
                  <button
                    type="button"
                    class="flex w-full items-center px-3 py-1.5 text-left text-xs hover:bg-stone-50"
                    :class="salesRange === 'recent' ? 'font-medium text-stone-900' : 'text-stone-600'"
                    @click="chooseSalesRange('recent')"
                  >
                    Last 14 days
                  </button>
                  <div
                    v-for="year in salesYears"
                    :key="year"
                  >
                    <button
                      type="button"
                      class="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs hover:bg-stone-50"
                      :class="salesRange === `year:${year}` || salesRange.startsWith(`month:${year}`) ? 'font-medium text-stone-900' : 'text-stone-600'"
                      @click="openSalesYear(year)"
                    >
                      {{ year }}
                      <UIcon
                        :name="salesOpenYear === year ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'"
                        class="size-3.5 text-stone-400"
                      />
                    </button>
                    <div
                      v-if="salesOpenYear === year"
                      class="pb-1"
                    >
                      <button
                        v-for="item in salesMonthsByYear[year] ?? []"
                        :key="item.value"
                        type="button"
                        class="flex w-full items-center px-3 py-1.5 pl-6 text-left text-xs hover:bg-stone-50"
                        :class="salesRange === item.value ? 'font-medium text-stone-900' : 'text-stone-600'"
                        @click="chooseSalesRange(item.value)"
                      >
                        {{ item.label }}
                      </button>
                    </div>
                  </div>
                </div>
              </template>
            </UPopover>
            <NuxtLink
              to="/admin/sales"
              class="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-lumen-700 hover:text-lumen-800 max-sm:min-h-11"
            >
              View all
              <UIcon
                name="i-lucide-arrow-right"
                class="size-3.5"
              />
            </NuxtLink>
          </div>
        </template>
        <p
          v-if="salesRange !== 'recent' && salesChartPending && !salesChartMatchesRange"
          class="text-sm text-stone-500"
        >
          Loading this range…
        </p>
        <p
          v-else-if="salesRange !== 'recent' && salesChartError"
          class="text-sm text-stone-500"
        >
          This range could not be loaded.
        </p>
        <AdminLineChart
          v-else-if="salesPoints.length"
          compact
          :points="salesPoints"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
          :format-label="formatSalesLabel"
          :format-tick="formatSalesTick"
          :concealed="!salesVisible"
        />
      </AdminTile>

      <AdminTile
        size="half"
        title="Commissioners by commission"
        icon="i-lucide-hand-coins"
        description="Highest commission first. A booking counts once it is approved."
        to="/admin/commissioners"
      >
        <template v-if="commissionerBars.length">
          <AdminBarChart
            compact
            :points="commissionerBars"
            :total-label="hiddenCommissioners ? `Top ${COMMISSIONER_CHART_LIMIT} total` : 'Total commission'"
            :format="formatMoney"
            :format-axis="formatAxisMoney"
            :concealed="!salesVisible"
          />
          <p
            v-if="hiddenCommissioners"
            class="mt-2 text-xs text-stone-500"
          >
            Top {{ COMMISSIONER_CHART_LIMIT }} shown. {{ hiddenCommissioners }} more on the commissioners page.
          </p>
        </template>
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Rankings appear after a commissioner booking is approved.
        </p>
      </AdminTile>

      <AdminTile
        size="half"
        class="self-start"
        title="Expenses"
        icon="i-lucide-receipt"
        description="Voided costs stay listed and are left out of totals."
        to="/admin/expenses"
      >
        <ul
          v-if="data?.recentExpenses.length || data?.recurringExpenses.length"
          class="max-h-[14rem] divide-y divide-stone-100 overflow-y-auto overscroll-contain"
        >
          <li
            v-for="expense in data.recentExpenses"
            :key="expense.uuid"
          >
            <NuxtLink
              :to="`/admin/expenses/${expense.uuid}`"
              class="flex min-h-11 items-center justify-between gap-3 py-2 text-sm"
            >
              <span class="min-w-0">
                <span class="block truncate text-stone-800">{{ expense.name }}</span>
                <span class="text-xs capitalize text-stone-500">{{ expense.status }} · {{ formatBusinessDate(expense.incurredOn) }}</span>
              </span>
              <span class="shrink-0 tabular-nums text-stone-900"><AdminCount :value="salesMoney(expense.amount)" /></span>
            </NuxtLink>
          </li>
          <li
            v-for="expense in data.recurringExpenses"
            :key="expense.uuid"
          >
            <NuxtLink
              :to="`/admin/expenses/recurring/${expense.uuid}`"
              class="flex min-h-11 items-center justify-between gap-3 py-2 text-sm"
            >
              <span class="min-w-0">
                <span class="block truncate text-stone-800">{{ expense.name }}</span>
                <span class="text-xs text-stone-500">Recurring · next {{ formatBusinessDate(expense.nextOccurrenceOn) }}</span>
              </span>
              <span class="shrink-0 tabular-nums text-stone-900"><AdminCount :value="salesMoney(expense.amount)" /></span>
            </NuxtLink>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-stone-500"
        >
          No expenses yet.
        </p>
      </AdminTile>

      <AdminTile
        size="full"
        title="Most-rented products"
        icon="i-lucide-package"
        to="/admin/products"
      >
        <ul
          v-if="data?.topProducts.length"
          class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
        >
          <li
            v-for="(product, index) in data.topProducts"
            :key="product.uuid"
            class="flex min-w-0 items-center justify-between gap-3 rounded-xl bg-stone-50 px-3 py-2.5 text-sm"
          >
            <span class="flex min-w-0 items-center gap-2">
              <span class="flex size-6 shrink-0 items-center justify-center rounded-full bg-white text-xs font-semibold text-stone-600">{{ index + 1 }}</span>
              <span class="truncate font-medium text-stone-900">{{ product.name }}</span>
            </span>
            <span class="shrink-0 text-xs text-stone-600"><AdminCount :value="String(product.quantity)" /> rented</span>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Product demand will appear after rentals are created.
        </p>
      </AdminTile>
    </AdminBento>
  </div>
</template>
