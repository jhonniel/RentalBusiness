<script setup lang="ts">
import type { AdminGoalResponse } from '~/types/goal'
import type { ReportTrendPoint } from '~/types/report'
import { monthBounds } from '~/utils/calendar'
import { bufferRatePercent } from '~/utils/goal-settings'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Goal',
  path: '/admin/goal',
})

const toast = useToast()
const { formatMoney } = useCurrency()
const { data, error, pending } = await useFetch<AdminGoalResponse>('/api/admin/goal')
const unavailable = computed(() => error.value?.statusCode === 503)
const progress = computed(() => data.value?.progress ?? null)

const settingsForm = reactive({
  bufferPercent: 15,
  useManualGoal: false,
  manualSalesGoal: '' as string,
})
const savingSettings = ref(false)

watch(() => data.value?.settings, (settings) => {
  if (!settings) {
    return
  }
  settingsForm.bufferPercent = bufferRatePercent(settings.bufferRate)
  settingsForm.useManualGoal = settings.useManualGoal
  settingsForm.manualSalesGoal = settings.manualSalesGoal == null ? '' : String(settings.manualSalesGoal)
}, { immediate: true })

async function saveGoalSettings() {
  savingSettings.value = true
  try {
    const body = {
      bufferRate: Math.min(1, Math.max(0, Number(settingsForm.bufferPercent) / 100)),
      useManualGoal: settingsForm.useManualGoal,
      manualSalesGoal: settingsForm.useManualGoal
        ? Math.max(0, Number(settingsForm.manualSalesGoal) || 0)
        : null,
    }
    const next = await $fetch<AdminGoalResponse>('/api/admin/goal/settings', {
      method: 'PUT',
      body,
    })
    data.value = next
    toast.add({ title: 'Goal settings saved', color: 'success' })
  }
  catch (err: unknown) {
    const message = err && typeof err === 'object' && 'data' in err
      && err.data && typeof err.data === 'object' && 'message' in err.data
      ? String((err.data as { message?: unknown }).message || 'Could not save goal settings.')
      : 'Could not save goal settings.'
    toast.add({ title: message, color: 'error' })
  }
  finally {
    savingSettings.value = false
  }
}

const compactMoney = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const formatAxisMoney = (value: number) => compactMoney.format(value)
const formatCount = (value: number) => String(value)

const EXPENSE_COLORS = {
  Recurring: '#0f766e',
  Variable: '#d97706',
}
const BOOKING_COLORS = {
  Done: '#1d4e3a',
  Remaining: '#d6d3d1',
}

const trendLabel = (value: number | null | undefined) => {
  if (value == null) {
    return 'n/a'
  }
  const sign = value > 0 ? '+' : ''
  return `${sign}${value}%`
}

const salesGoalHint = computed(() => {
  const row = progress.value
  const settings = data.value?.settings
  if (!row) {
    return ''
  }
  const source = settings?.useManualGoal
    ? `Manual · auto was ${formatMoney(row.autoSalesGoal)}`
    : `Auto · ${bufferRatePercent(settings?.bufferRate ?? 0.15)}% buffer`
  if (row.onTrack) {
    return `${source} · on track`
  }
  return `${source} · ${formatMoney(row.remainingToGoal)} still needed`
})

const paceLabels = computed(() => (data.value?.paceChart.days ?? []).map(day => day.date))
const paceSeries = computed(() => {
  const days = data.value?.paceChart.days ?? []
  return [
    {
      key: 'actual',
      label: 'Actual MTD',
      color: '#1d4e3a',
      values: days.map(day => day.cumulativeSales),
    },
    {
      key: 'required',
      label: 'Required pace',
      color: '#d97706',
      values: days.map(day => day.requiredCumulative),
    },
  ]
})
const hasPaceChart = computed(() => (data.value?.paceChart.days.length ?? 0) > 0)

const commissionerBars = computed(() => (data.value?.commissionerSplit.contributions ?? []).map(row => ({
  key: row.uuid,
  label: `${row.firstName} ${row.lastName}`.trim() || 'Commissioner',
  value: row.mtdSales,
  hint: `${row.bookings} booking${row.bookings === 1 ? '' : 's'} · ${row.shareOfGoalPercent}% of goal`,
})))

function formatDayTick(label: string) {
  return label.slice(8)
}

function formatDayLabel(label: string) {
  const [year, month, day] = label.split('-').map(Number)
  if (!year || !month || !day) {
    return label
  }
  return new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day)))
}

const mtdSalesHint = computed(() => {
  const row = progress.value
  if (!row) {
    return ''
  }
  return `Day ${row.dayOfMonth} of ${row.daysInMonth}`
})

const bookingsHint = computed(() => {
  const row = progress.value
  if (!row) {
    return ''
  }
  if (row.averageBookingRevenue > 0) {
    return `About ${formatMoney(row.averageBookingRevenue)} per booking`
  }
  return 'Need more paid bookings to estimate average ticket'
})

const projectedProfitHint = computed(() => {
  const row = progress.value
  if (!row) {
    return ''
  }
  return `If pace holds: ~${formatMoney(row.projectedMonthSales)} sales`
})

const goalRingHint = computed(() => {
  const row = progress.value
  if (!row) {
    return ''
  }
  if (row.remainingToGoal <= 0) {
    return 'Sales goal reached for this month'
  }
  return `${formatMoney(row.remainingToGoal)} left to the goal`
})

const expenseDonut = computed(() => {
  const breakdown = data.value?.expenseBreakdown
  if (!breakdown) {
    return []
  }
  return [
    { label: 'Recurring', value: breakdown.recurringPredicted },
    { label: 'Variable', value: breakdown.variablePredicted },
  ].filter(point => point.value > 0)
})

const bookingDonut = computed(() => {
  const row = progress.value
  if (!row) {
    return []
  }
  return [
    { label: 'Done', value: row.mtdBookings },
    { label: 'Remaining', value: row.bookingsNeededRemaining },
  ].filter(point => point.value > 0)
})

const financeTrend = computed<ReportTrendPoint[]>(() => (data.value?.history ?? []).map((point) => {
  const bounds = monthBounds(point.month)
  return {
    label: point.label,
    startsOn: bounds.startsOn,
    endsOn: bounds.endsOn,
    sales: point.sales,
    expenses: point.expenses,
    commissions: 0,
    profit: point.profit,
  }
}))

const areaLabels = computed(() => (data.value?.history ?? []).map(point => point.month))

const areaSeries = computed(() => {
  const history = data.value?.history ?? []
  return [
    {
      key: 'sales',
      label: 'Sales',
      color: '#1d4e3a',
      values: history.map(point => point.sales),
    },
    {
      key: 'expenses',
      label: 'Expenses',
      color: '#d97706',
      values: history.map(point => point.expenses),
    },
    {
      key: 'profit',
      label: 'Profit',
      color: '#0284c7',
      values: history.map(point => Math.max(0, point.profit)),
    },
  ]
})

const bookingLine = computed(() => (data.value?.history ?? []).map(point => ({
  label: point.month,
  value: point.bookings,
})))

const targetBars = computed(() => {
  const row = progress.value
  if (!row) {
    return []
  }
  return [
    {
      key: 'mtd',
      label: 'MTD sales',
      value: row.mtdSales,
      hint: mtdSalesHint.value,
    },
    {
      key: 'break',
      label: 'Break-even',
      value: row.breakEvenSales,
      hint: 'Cover predicted costs',
    },
    {
      key: 'goal',
      label: 'Sales goal',
      value: row.salesGoal,
      hint: row.onTrack ? 'On track' : 'Aim here',
    },
  ]
})

function formatMonthLabel(label: string) {
  return data.value?.history.find(point => point.month === label)?.label || label
}

function formatMonthTick(label: string) {
  const full = formatMonthLabel(label)
  return full.split(' ')[0] || full
}

const hasFinanceTrend = computed(() => financeTrend.value.some(point => point.sales > 0 || point.expenses > 0))
const hasBookingLine = computed(() => bookingLine.value.some(point => point.value > 0))
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Goal"
      description="Auto forecast for this Asia/Manila month: predicted expenses, sales to aim for, and how many bookings it takes to stay profitable."
    />

    <AdminNotice
      v-if="unavailable"
      title="Goal is not connected"
      description="Add live Supabase credentials to load sales and expense forecasts."
    />

    <AdminNotice
      v-else-if="error"
      tone="alert"
      title="Goal could not be loaded"
      description="Try again in a moment."
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-48 w-full" />
      <USkeleton class="h-48 w-full" />
    </div>

    <AdminBento v-else-if="data && progress">
      <AdminStat
        wide
        tone="dark"
        icon="i-lucide-target"
        label="Sales goal · this month"
        :value="formatMoney(progress.salesGoal)"
        :hint="salesGoalHint"
      />
      <AdminStat
        icon="i-lucide-wallet"
        label="Predicted expenses"
        :value="formatMoney(progress.predictedExpenses)"
        hint="Recurring due + average variable costs"
        to="/admin/expenses"
      />
      <AdminStat
        icon="i-lucide-trending-up"
        label="MTD sales"
        :value="formatMoney(progress.mtdSales)"
        :hint="mtdSalesHint"
        to="/admin/sales"
      />
      <AdminStat
        icon="i-lucide-clipboard-list"
        label="Bookings still needed"
        :value="String(progress.bookingsNeededRemaining)"
        :hint="bookingsHint"
        to="/admin/rentals"
      />
      <AdminStat
        icon="i-lucide-gauge"
        label="Projected month profit"
        :value="formatMoney(progress.projectedMonthProfit)"
        :value-tone="progress.projectedMonthProfit >= 0 ? 'good' : 'bad'"
        :hint="projectedProfitHint"
      />
      <AdminStat
        icon="i-lucide-scale"
        label="Break-even sales"
        :value="formatMoney(progress.breakEvenSales)"
        hint="Cover predicted costs before profit"
      />

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              Goal settings
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Keep the auto forecast, raise the buffer, or lock a fixed peso target for this shop.
            </p>
          </div>
          <p class="text-xs tabular-nums text-stone-500">
            Auto goal {{ formatMoney(progress.autoSalesGoal) }}
          </p>
        </div>
        <form
          class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          @submit.prevent="saveGoalSettings"
        >
          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Buffer %</span>
            <input
              v-model.number="settingsForm.bufferPercent"
              type="number"
              min="0"
              max="100"
              step="0.5"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
              :disabled="settingsForm.useManualGoal"
            >
          </label>
          <label class="block text-sm text-stone-700">
            <span class="mb-1 block text-xs font-medium uppercase tracking-wide text-stone-500">Manual sales goal (₱)</span>
            <input
              v-model="settingsForm.manualSalesGoal"
              type="number"
              min="0"
              step="100"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
              :disabled="!settingsForm.useManualGoal"
              placeholder="e.g. 50000"
            >
          </label>
          <label class="flex items-center gap-2 self-end rounded-md border border-stone-200 px-3 py-2 text-sm text-stone-700">
            <input
              v-model="settingsForm.useManualGoal"
              type="checkbox"
              class="size-4 rounded border-stone-300"
            >
            Use manual goal
          </label>
          <div class="flex items-end">
            <UButton
              type="submit"
              class="w-full"
              :loading="savingSettings"
            >
              Save goal
            </UButton>
          </div>
        </form>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              Daily runway
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              What to clear today and over remaining weekend days to stay on goal.
            </p>
          </div>
          <div class="flex flex-wrap gap-2 text-xs">
            <span class="rounded-full bg-stone-100 px-2.5 py-1 tabular-nums text-stone-700">
              Need today {{ formatMoney(data.runway.needToday) }}
            </span>
            <span class="rounded-full bg-stone-100 px-2.5 py-1 tabular-nums text-stone-700">
              Weekend {{ formatMoney(data.runway.needThisWeekend) }}
            </span>
            <span
              class="rounded-full px-2.5 py-1 font-medium"
              :class="data.runway.onPace ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'"
            >
              {{ data.runway.onPace ? 'On pace' : 'Behind pace' }}
            </span>
          </div>
        </div>
        <ul class="grid gap-3 sm:grid-cols-3">
          <li
            v-for="item in data.runway.checklist"
            :key="item.id"
            class="rounded-xl border p-4"
            :class="item.done ? 'border-emerald-100 bg-emerald-50/60' : 'border-stone-100 bg-stone-50/80'"
          >
            <div class="flex items-start gap-2">
              <UIcon
                :name="item.done ? 'i-lucide-circle-check' : 'i-lucide-circle-dashed'"
                class="mt-0.5 size-4 shrink-0"
                :class="item.done ? 'text-emerald-700' : 'text-stone-400'"
              />
              <div class="min-w-0">
                <p class="text-sm font-medium text-stone-900">
                  {{ item.label }}
                </p>
                <p class="mt-1 text-xs leading-relaxed text-stone-500">
                  {{ item.detail }}
                </p>
              </div>
            </div>
          </li>
        </ul>
        <p class="mt-3 text-xs text-stone-500">
          Current pace {{ formatMoney(data.runway.currentDailyPace) }}/day · required {{ formatMoney(data.runway.requiredDailyPace) }}/day
          · {{ data.runway.weekendDaysRemaining }} weekend day{{ data.runway.weekendDaysRemaining === 1 ? '' : 's' }} left
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Pace vs actual
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Cumulative MTD sales against the straight-line pace needed to hit this month goal.
          </p>
        </div>
        <AdminAreaChart
          v-if="hasPaceChart"
          :labels="paceLabels"
          :series="paceSeries"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
          :format-tick="formatDayTick"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Pace tracking starts once the month has begun.
        </p>
        <p
          v-if="hasPaceChart"
          class="mt-2 text-xs text-stone-500"
        >
          Hover a day · {{ formatDayLabel(paceLabels[paceLabels.length - 1] || '') }} actual
          {{ formatMoney(data.paceChart.days[data.paceChart.days.length - 1]?.cumulativeSales || 0) }}
          vs required
          {{ formatMoney(data.paceChart.days[data.paceChart.days.length - 1]?.requiredCumulative || 0) }}.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              Pipeline to goal
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Open bookings that can still convert this month.
            </p>
          </div>
          <span class="text-xs tabular-nums text-stone-600">
            {{ formatMoney(data.pipeline.totalPotential) }} · {{ data.pipeline.coversRemainingPercent }}% of gap
          </span>
        </div>
        <div class="grid grid-cols-3 gap-2">
          <div class="rounded-xl bg-amber-50 px-3 py-3">
            <p class="text-[11px] uppercase tracking-wide text-amber-800/80">
              Pending
            </p>
            <p class="mt-1 text-sm font-semibold tabular-nums text-stone-900">
              {{ formatMoney(data.pipeline.pending.amount) }}
            </p>
            <p class="text-xs text-stone-500">
              {{ data.pipeline.pending.count }} booking{{ data.pipeline.pending.count === 1 ? '' : 's' }}
            </p>
          </div>
          <div class="rounded-xl bg-sky-50 px-3 py-3">
            <p class="text-[11px] uppercase tracking-wide text-sky-800/80">
              Awaiting pay
            </p>
            <p class="mt-1 text-sm font-semibold tabular-nums text-stone-900">
              {{ formatMoney(data.pipeline.awaitingPayment.amount) }}
            </p>
            <p class="text-xs text-stone-500">
              {{ data.pipeline.awaitingPayment.count }} booking{{ data.pipeline.awaitingPayment.count === 1 ? '' : 's' }}
            </p>
          </div>
          <div class="rounded-xl bg-rose-50 px-3 py-3">
            <p class="text-[11px] uppercase tracking-wide text-rose-800/80">
              Unpaid bal.
            </p>
            <p class="mt-1 text-sm font-semibold tabular-nums text-stone-900">
              {{ formatMoney(data.pipeline.unpaidBalance.amount) }}
            </p>
            <p class="text-xs text-stone-500">
              {{ data.pipeline.unpaidBalance.count }} booking{{ data.pipeline.unpaidBalance.count === 1 ? '' : 's' }}
            </p>
          </div>
        </div>
        <ul
          v-if="data.pipeline.items.length"
          class="mt-3 divide-y divide-stone-100"
        >
          <li
            v-for="item in data.pipeline.items"
            :key="item.uuid"
            class="flex items-center justify-between gap-3 py-2 text-sm"
          >
            <div class="min-w-0">
              <NuxtLink
                :to="`/admin/rentals/${item.code}`"
                class="font-medium text-lumen-700 hover:text-lumen-800"
              >
                {{ item.code }}
              </NuxtLink>
              <span class="ml-2 text-xs capitalize text-stone-500">{{ item.kind.replaceAll('_', ' ') }}</span>
            </div>
            <span class="shrink-0 tabular-nums text-stone-900">{{ formatMoney(item.amount) }}</span>
          </li>
        </ul>
        <p
          v-else
          class="mt-3 text-sm text-stone-500"
        >
          No open pipeline right now — new bookings will show here.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Push these kits
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Strong recent movers with open calendar days in the next week.
          </p>
        </div>
        <ul
          v-if="data.pushKits.length"
          class="space-y-3"
        >
          <li
            v-for="kit in data.pushKits"
            :key="kit.uuid"
            class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-100 bg-stone-50/70 px-3 py-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-stone-900">
                {{ kit.name }}
              </p>
              <p class="mt-0.5 text-xs text-stone-500">
                {{ kit.recentUnits }} unit{{ kit.recentUnits === 1 ? '' : 's' }} rented recently ·
                {{ kit.openDaysNext7 }}/7 open days · stock {{ kit.capacity }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton
                size="sm"
                color="neutral"
                variant="soft"
                :to="kit.slug ? `/products/${kit.slug}` : '/products'"
              >
                View kit
              </UButton>
              <UButton
                size="sm"
                :to="kit.slug ? `/rentals/new?product=${kit.slug}` : '/rentals/new'"
              >
                Book
              </UButton>
            </div>
          </li>
        </ul>
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Kit suggestions appear after equipment starts getting booked.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              Commissioner contribution
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Booking sales this month from each commissioner toward the sales goal.
            </p>
          </div>
          <span class="text-xs tabular-nums text-stone-600">
            {{ formatMoney(data.commissionerSplit.summary.commissionerMtdSales) }}
            · {{ data.commissionerSplit.summary.percentOfGoalFromCommissioners }}% of goal
          </span>
        </div>
        <AdminBarChart
          v-if="commissionerBars.length"
          :points="commissionerBars"
          total-label="Commissioner sales"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Commissioner sales show up after referred bookings are paid this month.
        </p>
        <p class="mt-3 text-xs">
          <NuxtLink
            to="/admin/commissioners"
            class="font-medium text-lumen-700 hover:text-lumen-800"
          >
            Open commissioners
          </NuxtLink>
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-2">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Goal ring
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Share of this month sales goal already earned.
          </p>
        </div>
        <AdminProgressRing
          v-if="progress"
          :value="progress.mtdSales"
          :max="Math.max(progress.salesGoal, 1)"
          label="of sales goal"
          :hint="goalRingHint"
          :format="formatMoney"
          :tone="progress.onTrack ? 'good' : progress.mtdSales / Math.max(progress.salesGoal, 1) < 0.5 ? 'warn' : 'default'"
        />
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-2">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Predicted costs
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Recurring due this month versus average variable spend.
          </p>
        </div>
        <AdminDonutChart
          v-if="expenseDonut.length"
          :points="expenseDonut"
          total-label="Costs"
          :colors="EXPENSE_COLORS"
          :format="formatMoney"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Add recurring or recent expenses to predict costs.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-2">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Bookings mix
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Paid bookings so far versus bookings still needed for the goal.
          </p>
        </div>
        <AdminDonutChart
          v-if="bookingDonut.length"
          :points="bookingDonut"
          total-label="Bookings"
          :colors="BOOKING_COLORS"
          :format="formatCount"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Booking targets appear after average ticket size is known.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Monthly area · sales · costs · profit
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Hover a month to compare by color. Vs prior month: sales {{ trendLabel(data.trend.salesChangePercent) }},
            expenses {{ trendLabel(data.trend.expenseChangePercent) }},
            bookings {{ trendLabel(data.trend.bookingChangePercent) }}.
          </p>
        </div>
        <AdminAreaChart
          v-if="hasFinanceTrend"
          :labels="areaLabels"
          :series="areaSeries"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
          :format-tick="formatMonthTick"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          History builds after paid bookings and expenses land.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Sales · costs · profit bars
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Same months as grouped bars for a second read.
          </p>
        </div>
        <ReportTrendChart
          v-if="hasFinanceTrend"
          :points="financeTrend"
          :series="['sales', 'expenses', 'profit']"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          History builds after paid bookings and expenses land.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Target ladder
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            MTD sales next to break-even and the sales goal.
          </p>
        </div>
        <AdminBarChart
          v-if="targetBars.length"
          :points="targetBars"
          total-label="Targets"
          :format="formatMoney"
          :format-axis="formatAxisMoney"
        />
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-2 2xl:col-span-3">
        <div class="mb-4">
          <h3 class="text-sm font-medium text-stone-900">
            Bookings over time
          </h3>
          <p class="mt-1 text-xs text-stone-500">
            Paid bookings by month. Aim for about {{ progress.bookingsNeededForGoal || 0 }} this month.
          </p>
        </div>
        <AdminLineChart
          v-if="hasBookingLine"
          :points="bookingLine"
          :format="formatCount"
          :format-label="formatMonthLabel"
          :format-tick="formatMonthTick"
        />
        <p
          v-else
          class="text-sm text-stone-500"
        >
          Booking trend appears after paid rentals start landing.
        </p>
      </section>

      <section class="col-span-2 min-w-0 rounded-xl border border-stone-200 bg-white p-5 lg:col-span-4 2xl:col-span-6">
        <div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h3 class="text-sm font-medium text-stone-900">
              How to make more sales
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              {{ data.tipsSource === 'ai'
                ? 'Tips from free Groq AI using only shop totals (no customer data).'
                : 'Rule-based tips from your totals. Add GROQ_API_KEY for AI narrative tips.' }}
            </p>
          </div>
          <span class="rounded-full bg-stone-100 px-2.5 py-1 text-[11px] font-medium uppercase tracking-wide text-stone-600">
            {{ data.tipsSource === 'ai' ? 'AI' : 'Rules' }}
          </span>
        </div>
        <ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <li
            v-for="tip in data.tips"
            :key="tip.title"
            class="rounded-xl border border-stone-100 bg-stone-50/80 p-4"
          >
            <p class="text-sm font-medium text-stone-900">
              {{ tip.title }}
            </p>
            <p class="mt-1.5 text-sm leading-relaxed text-stone-600">
              {{ tip.body }}
            </p>
          </li>
        </ul>
      </section>
    </AdminBento>
  </div>
</template>
