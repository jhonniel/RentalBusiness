<script setup lang="ts">
import type { PublicRental, RentalListResponse } from '~/types/rental'
import type { AdminRentalFeedback, SentFeedbackLink } from '~/types/feedback'
import type { AdminAnalytics } from '~/types/analytics'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { ADMIN_RENTAL_GROUPS, RENTAL_STATUSES } from '~/utils/constants'
import { formatBookingDateRange, formatBusinessDateTime } from '~/utils/datetime'
import { personDisplayName } from '~/utils/person'
import { adminRentalBadgeStatus, isAdminRentalLate } from '~/utils/rental'
import { rentalBalanceUnpaid } from '~/utils/rental-balance'
import { formatPickupClock } from '~/utils/rental-window'
import { canModifyAdminRental, canOpenAdminContinue } from '~/utils/waiver-invite'
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Rentals',
  path: '/admin/rentals',
})

const route = useRoute()
const searchInput = ref('')
const search = refDebounced(searchInput, 300)
const queryStatus = typeof route.query.status === 'string' ? route.query.status : ''
const queryGroup = typeof route.query.group === 'string' && (ADMIN_RENTAL_GROUPS as readonly string[]).includes(route.query.group) ? route.query.group : ''
const initialStatus = (RENTAL_STATUSES as readonly string[]).includes(queryStatus)
  ? queryStatus
  : queryStatus || queryGroup
    ? ''
    : 'active'
const status = ref(initialStatus)
const initialGroup = !initialStatus ? queryGroup : ''
const group = ref(initialGroup)
const { data: analytics } = useFetch<AdminAnalytics>('/api/admin/analytics', { lazy: true, server: false })
const kpis = computed(() => analytics.value?.kpis)
const count = (value?: number) => value === undefined ? '—' : String(value)

interface RentalTile {
  key: string
  kind: 'status' | 'group'
  label: string
  value?: number
  hint: string
  icon: string
}

const tiles = computed<RentalTile[]>(() => [
  { key: 'pending', kind: 'status', label: 'Pending', value: kpis.value?.pendingRentals, hint: 'Waiting for approval', icon: 'i-lucide-hourglass' },
  { key: 'upcoming', kind: 'group', label: 'Upcoming', value: kpis.value?.upcomingRentals, hint: 'Paid, pickup still ahead', icon: 'i-lucide-calendar-clock' },
  { key: 'active', kind: 'group', label: 'Active', value: kpis.value?.activeRentals, hint: 'Out with customers', icon: 'i-lucide-activity' },
  { key: 'overdue', kind: 'status', label: 'Overdue', value: kpis.value?.overdueRentals, hint: 'Past the return time', icon: 'i-lucide-alarm-clock' },
  { key: 'done', kind: 'group', label: 'Done', value: kpis.value?.doneRentals, hint: 'Returned and completed', icon: 'i-lucide-circle-check' },
  { key: 'cancelled', kind: 'group', label: 'Cancelled', value: kpis.value?.cancelledRentals, hint: 'Cancelled, rejected, or archived', icon: 'i-lucide-circle-x' },
])

function isTileOn(tile: RentalTile) {
  return tile.kind === 'group' ? group.value === tile.key : !group.value && status.value === tile.key
}

function toggleTile(tile: RentalTile) {
  const on = isTileOn(tile)
  group.value = !on && tile.kind === 'group' ? tile.key : ''
  status.value = !on && tile.kind === 'status' ? tile.key : ''
}

/** Rows get a tag only while upcoming or active. Done and cancelled rows already say so in their status. */
function groupTag(rental: PublicRental) {
  if (adminRentalBadgeStatus(rental) === 'return') {
    return ''
  }
  if (rental.group === 'upcoming') {
    return 'upcoming'
  }
  return rental.group === 'active' && rental.status !== 'active' ? 'active' : ''
}

const filterLabel = computed(() => {
  if (group.value) {
    return `Showing: ${group.value}`
  }
  return status.value ? `Status: ${status.value.replaceAll('_', ' ')}` : ''
})
const PAGE_SIZE_OPTIONS = [10, 20, 50, 100] as const
const page = ref(1)
const pageSize = ref<(typeof PAGE_SIZE_OPTIONS)[number]>(10)
const { formatMoney } = useCurrency()

const query = computed(() => ({
  search: search.value || undefined,
  status: status.value || undefined,
  group: group.value || undefined,
  page: page.value,
  pageSize: pageSize.value,
}))

const toast = useToast()
const deleteCode = ref('')
const deletePending = ref(false)

const { data, error, pending, refresh } = await useFetch<RentalListResponse>('/api/admin/rentals', {
  query,
  watch: [query],
})

const unavailable = computed(() => error.value?.statusCode === 503)
const total = computed(() => data.value?.total ?? 0)
const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))
const rangeStart = computed(() => (total.value === 0 ? 0 : (page.value - 1) * pageSize.value + 1))
const rangeEnd = computed(() => Math.min(page.value * pageSize.value, total.value))

watch(status, (value) => {
  if (value) {
    group.value = ''
  }
})

watch([search, status, group, pageSize], () => {
  page.value = 1
})

const feedbackBusy = ref('')
const feedbackLink = ref<SentFeedbackLink | null>(null)
const feedbackTarget = ref<PublicRental | null>(null)
const feedbackEarns = ref(true)
const feedbackOpen = ref(false)
const feedbackStep = ref<'view' | 'create'>('create')
const feedbackLoadingExisting = ref(false)
const existingFeedbackUrl = ref('')
const existingFeedbackExpiresAt = ref<string | null>(null)
const existingFeedbackEarns = ref(true)

async function loadExistingFeedbackLink(rental: PublicRental) {
  feedbackLoadingExisting.value = true
  existingFeedbackUrl.value = ''
  existingFeedbackExpiresAt.value = null
  existingFeedbackEarns.value = true
  try {
    const detail = await $fetch<AdminRentalFeedback>(`/api/admin/rentals/${rental.uuid}/feedback`)
    if (detail.feedbackUrl && (detail.status === 'sent' || detail.status === 'expired')) {
      existingFeedbackUrl.value = detail.feedbackUrl
      existingFeedbackExpiresAt.value = detail.expiresAt
      existingFeedbackEarns.value = detail.rewardEligible
      feedbackStep.value = 'view'
      return
    }
  }
  catch {
    // Fall through to create if the open link cannot be loaded.
  }
  finally {
    feedbackLoadingExisting.value = false
  }
  feedbackStep.value = 'create'
}

async function openFeedback(rental: PublicRental) {
  feedbackTarget.value = rental
  feedbackLink.value = null
  feedbackEarns.value = true
  feedbackOpen.value = true
  if (rental.feedback?.status === 'sent' || rental.feedback?.status === 'expired') {
    feedbackStep.value = 'view'
    await loadExistingFeedbackLink(rental)
  }
  else {
    feedbackStep.value = 'create'
  }
}

function startCreateFeedbackLink() {
  feedbackLink.value = null
  feedbackStep.value = 'create'
}

async function createFeedbackLink() {
  const rental = feedbackTarget.value
  if (!rental) {
    return
  }
  feedbackBusy.value = rental.uuid
  try {
    feedbackLink.value = await $fetch<SentFeedbackLink>(`/api/admin/rentals/${rental.uuid}/feedback`, {
      method: 'POST',
      body: { earnsReward: feedbackEarns.value },
    })
    existingFeedbackUrl.value = feedbackLink.value.feedbackUrl
    existingFeedbackExpiresAt.value = feedbackLink.value.expiresAt
    existingFeedbackEarns.value = feedbackLink.value.earnsReward
    feedbackStep.value = 'view'
    await refresh()
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    toast.add({ title: payload?.message || 'We could not create the feedback link.', color: 'error' })
  }
  finally {
    feedbackBusy.value = ''
  }
}

async function copyFeedbackLink(url = feedbackLink.value?.feedbackUrl || existingFeedbackUrl.value) {
  if (!url) {
    return
  }
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Feedback link copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Select the link and copy it manually.', color: 'error' })
  }
}

async function removeRental(uuid: string) {
  deletePending.value = true
  try {
    await $fetch(`/api/admin/rentals/${uuid}`, { method: 'DELETE' })
    toast.add({ title: 'Rental deleted', color: 'success' })
    deleteCode.value = ''
    await refresh()
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not delete that rental.',
      color: 'error',
    })
  }
  finally {
    deletePending.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Rentals"
      description="Create a booking for a client, send the waiver link, finish a draft, or confirm a request."
    >
      <template #actions>
        <UButton
          to="/admin/rentals/new"
          icon="i-lucide-plus"
        >
          New booking
        </UButton>
      </template>
    </AdminPageHeader>

    <AdminBento :columns="4">
      <button
        v-for="tile in tiles"
        :key="tile.key"
        type="button"
        class="col-span-1 flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-colors sm:p-5"
        :class="isTileOn(tile)
          ? 'border-transparent bg-[#12201a] text-white'
          : tile.key === 'overdue' && (tile.value ?? 0) > 0
            ? 'border-amber-200 bg-amber-50 text-stone-900 hover:border-amber-300'
            : 'border-stone-200 bg-white text-stone-900 hover:border-stone-300'"
        :aria-pressed="isTileOn(tile)"
        @click="toggleTile(tile)"
      >
        <span class="flex w-full items-start justify-between gap-2">
          <span
            class="text-[11px] font-medium uppercase tracking-wider"
            :class="isTileOn(tile) ? 'text-white/60' : 'text-stone-500'"
          >{{ tile.label }}</span>
          <UIcon
            :name="tile.icon"
            class="size-4 shrink-0"
            :class="isTileOn(tile) ? 'text-white/60' : 'text-stone-400'"
          />
        </span>
        <span>
          <span class="block text-xl font-semibold tabular-nums sm:text-2xl">{{ count(tile.value) }}</span>
          <span
            class="mt-1 block text-xs"
            :class="isTileOn(tile) ? 'text-white/60' : 'text-stone-500'"
          >{{ isTileOn(tile) ? 'Showing these · tap to clear' : tile.hint }}</span>
        </span>
      </button>
      <AdminStat
        wide
        tone="accent"
        label="All rentals"
        icon="i-lucide-clipboard-list"
        :value="String(data?.total ?? '—')"
        :hint="filterLabel || (search ? `Matching \u201C${search}\u201D` : 'All statuses')"
      />
    </AdminBento>

    <form
      class="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2"
      method="get"
      @submit.prevent
    >
      <input
        v-model="searchInput"
        class="rounded-md border border-stone-200 px-3 py-2 text-sm"
        placeholder="Search code"
      >
      <select
        v-model="status"
        class="rounded-md border border-stone-200 px-3 py-2 text-sm"
      >
        <option value="">
          All statuses
        </option>
        <option
          v-for="item in RENTAL_STATUSES"
          :key="item"
          :value="item"
        >
          {{ item.replaceAll('_', ' ') }}
        </option>
      </select>
    </form>

    <AdminNotice
      v-if="unavailable"
      title="Rentals are not connected"
      description="Add live Supabase credentials to load rental requests."
    />

    <AdminNotice
      v-else-if="error"
      title="Rentals could not be loaded"
      description="Refresh the page, then try again."
      tone="alert"
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
    >
      <USkeleton class="h-20 w-full" />
      <USkeleton class="h-20 w-full" />
    </div>

    <AdminNotice
      v-else-if="!data?.items.length"
      :title="filterLabel || search ? 'No rentals match' : 'No rentals'"
      :description="filterLabel || search ? 'Clear the filter or search to see all rentals.' : 'Customer requests will appear here.'"
    />

    <ul
      v-else
      class="space-y-3 lg:space-y-0 lg:divide-y lg:divide-stone-100 lg:overflow-hidden lg:rounded-xl lg:border lg:border-stone-200 lg:bg-white"
    >
      <li
        v-for="rental in data.items"
        :key="rental.uuid"
        class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:rounded-none lg:border-0 lg:shadow-none"
      >
        <div class="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:gap-3 lg:px-4 lg:py-4">
          <NuxtLink
            :to="`/admin/rentals/${rental.code}`"
            class="grid min-w-0 flex-1 gap-3 hover:opacity-80 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto_auto] lg:items-center lg:gap-3"
          >
            <div class="min-w-0 space-y-2">
              <div class="flex items-start justify-between gap-3">
                <p class="flex min-w-0 items-center gap-1.5 text-base font-semibold text-stone-900 lg:text-sm lg:font-medium">
                  <span
                    v-if="isAdminRentalLate(rental)"
                    class="relative mt-0.5 inline-flex size-2.5 shrink-0"
                    title="Past return time"
                    aria-label="Late booking"
                  >
                    <span class="absolute inline-flex size-full animate-ping rounded-full bg-red-400 opacity-75" />
                    <span class="relative inline-flex size-2.5 rounded-full bg-red-500" />
                  </span>
                  <span class="min-w-0 truncate">{{ rental.items[0]?.product.name || rental.code }}</span>
                  <RentalSaleBadge
                    v-if="rental.items.some(item => item.bookedOnSale)"
                    class="shrink-0"
                    compact
                  />
                </p>
                <span class="flex shrink-0 flex-wrap justify-end gap-1.5 lg:hidden">
                  <StatusBadge
                    v-if="groupTag(rental)"
                    :status="groupTag(rental)"
                    :color="groupTag(rental) === 'active' ? 'info' : undefined"
                  />
                  <StatusBadge
                    :status="adminRentalBadgeStatus(rental)"
                    :color="adminRentalBadgeStatus(rental) === 'active' ? 'info' : undefined"
                  />
                </span>
              </div>

              <div class="space-y-1 text-sm lg:space-y-0">
                <p class="font-mono text-[13px] tracking-wide text-stone-700 lg:inline lg:font-sans lg:text-sm lg:tracking-normal lg:text-stone-500">
                  {{ rental.code }}
                </p>
                <p class="text-stone-600 lg:mt-1 lg:inline lg:text-stone-500">
                  <span class="hidden lg:inline"> · </span>
                  {{ rental.customer ? `${rental.customer.firstName} ${rental.customer.lastName}` : 'Customer' }}
                </p>
                <p
                  v-if="rental.commissioner"
                  class="text-stone-500 lg:inline"
                >
                  <span class="hidden lg:inline"> · </span>
                  <span class="lg:hidden">Commissioner · </span>
                  <span class="hidden lg:inline">Commissioner </span>
                  {{ personDisplayName(rental.commissioner) }}
                </p>
              </div>

              <p
                v-if="rentalBalanceUnpaid(rental.paymentBalance) > 0"
                class="text-xs font-medium text-amber-800"
              >
                Balance unpaid · {{ formatMoney(rentalBalanceUnpaid(rental.paymentBalance)) }}
              </p>
              <p
                v-if="(rental.pendingExtensionAmount ?? 0) > 0"
                class="text-xs font-medium text-amber-800"
              >
                Extension unpaid · {{ formatMoney(rental.pendingExtensionAmount ?? 0) }}
              </p>
              <p
                v-else-if="rental.paymentBalance && rental.paymentBalance.refundDue > 0"
                class="text-xs font-medium text-sky-800"
              >
                To refund · {{ formatMoney(rental.paymentBalance.refundDue) }}
              </p>
            </div>

            <div class="flex items-end justify-between gap-3 border-t border-stone-100 pt-3 lg:block lg:border-0 lg:pt-0">
              <p class="text-sm leading-5 text-stone-600">
                <span class="block lg:inline">{{ formatBookingDateRange(rental.startsOn, rental.endsOn) }}</span>
                <span class="mt-0.5 block text-stone-500 lg:mt-0 lg:inline lg:text-stone-600">
                  <span class="hidden lg:inline"> · </span>{{ formatPickupClock(rental.pickupTime) }}
                </span>
              </p>
              <span
                class="text-base font-semibold tabular-nums text-stone-900 lg:hidden"
                title="Actual sale: rent after discounts, minus unpaid extensions and unpaid balances. Commission comes off when the booking is fully paid and confirmed, even before the rental is done. Deposit not included."
              >{{ formatMoney(rental.actualSale ?? rental.totalAmount) }}</span>
            </div>

            <span
              class="hidden text-sm font-medium tabular-nums text-stone-900 lg:inline"
              title="Actual sale: rent after discounts, minus unpaid extensions and unpaid balances. Commission comes off when the booking is fully paid and confirmed, even before the rental is done. Deposit not included."
            >{{ formatMoney(rental.actualSale ?? rental.totalAmount) }}</span>
            <span class="hidden shrink-0 items-center gap-1.5 lg:flex">
              <StatusBadge
                v-if="groupTag(rental)"
                :status="groupTag(rental)"
                :color="groupTag(rental) === 'active' ? 'info' : undefined"
              />
              <StatusBadge
                :status="adminRentalBadgeStatus(rental)"
                :color="adminRentalBadgeStatus(rental) === 'active' ? 'info' : undefined"
              />
            </span>
          </NuxtLink>

          <div class="flex flex-wrap gap-2 border-t border-stone-100 pt-3 lg:shrink-0 lg:justify-end lg:border-0 lg:pt-0">
            <NuxtLink
              v-if="rental.feedback?.status === 'submitted'"
              :to="`/admin/rentals/${rental.code}#feedback`"
              class="inline-flex min-w-[calc(50%-0.25rem)] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-800 hover:bg-amber-100 lg:min-w-0 lg:flex-none lg:rounded-md lg:px-3 lg:py-1.5"
              :title="`Customer rated this booking ${rental.feedback.averageRating?.toFixed(1)} of 5`"
            >
              <svg
                viewBox="0 0 24 24"
                class="size-4 fill-amber-400"
                aria-hidden="true"
              ><path d="M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.53L12 17.5l-5.87 3.07 1.12-6.53L2.5 9.41l6.56-.95L12 2.5z" /></svg>
              {{ rental.feedback.averageRating?.toFixed(1) }} feedback
            </NuxtLink>
            <UButton
              v-else-if="rental.feedback"
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-lucide-star"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              :loading="feedbackBusy === rental.uuid"
              :disabled="Boolean(feedbackBusy) && feedbackBusy !== rental.uuid"
              :title="rental.feedback.status === 'sent'
                ? 'View or copy the open link, or create a new one (the old link stops working).'
                : rental.feedback.status === 'expired'
                  ? 'The last link expired. View it if still stored, or create a new one.'
                  : 'Create a feedback link for this customer'"
              @click="openFeedback(rental)"
            >
              {{ rental.feedback.status === 'sent' ? 'Feedback link' : rental.feedback.status === 'expired' ? 'New feedback link' : 'Feedback link' }}
            </UButton>
            <UButton
              v-if="canOpenAdminContinue(rental)"
              :to="`/admin/rentals/${rental.uuid}/continue`"
              color="neutral"
              variant="outline"
              size="sm"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
            >
              {{ canModifyAdminRental(rental) && rental.status !== 'draft' ? 'Edit' : 'Continue' }}
            </UButton>
            <template v-if="deleteCode === rental.code">
              <UButton
                color="error"
                size="sm"
                class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
                :loading="deletePending"
                @click="removeRental(rental.uuid)"
              >
                Confirm
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
                :disabled="deletePending"
                @click="deleteCode = ''"
              >
                Cancel
              </UButton>
            </template>
            <UButton
              v-else
              color="error"
              variant="ghost"
              size="sm"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              @click="deleteCode = rental.code"
            >
              Delete
            </UButton>
          </div>
        </div>
      </li>
    </ul>

    <UModal
      v-model:open="feedbackOpen"
      :title="feedbackTarget ? `Feedback link for ${feedbackTarget.code}` : 'Feedback link'"
      :description="feedbackStep === 'view'
        ? (feedbackLink
          ? (feedbackLink.sent ? 'We emailed this link to the customer. You can also copy it and send it on Messenger.' : 'No email was sent. Copy this link and send it to the customer.')
          : 'Copy the open link, or create a new one (the old link stops working).')
        : 'Choose if this feedback earns the thank-you voucher, then create the link.'"
      :fullscreen="false"
      :transition="false"
      :ui="{
        content: modalContentFit('max-w-lg'),
        header: 'shrink-0 pr-12',
        body: 'min-h-0 overflow-y-auto overscroll-contain',
        footer: MODAL_FOOTER_SAFE,
      }"
    >
      <template #body>
        <div
          v-if="feedbackStep === 'view'"
          class="space-y-3"
        >
          <p
            v-if="feedbackLoadingExisting"
            class="text-sm text-stone-500"
          >
            Loading the open link…
          </p>
          <template v-else-if="existingFeedbackUrl || feedbackLink">
            <div class="flex flex-col gap-2 sm:flex-row">
              <UInput
                :model-value="feedbackLink?.feedbackUrl || existingFeedbackUrl"
                readonly
                class="min-w-0 flex-1"
                @focus="($event.target as HTMLInputElement).select()"
              />
              <UButton
                icon="i-lucide-copy"
                class="w-full justify-center sm:w-auto"
                @click="copyFeedbackLink()"
              >
                Copy
              </UButton>
            </div>
            <p class="text-xs text-stone-500">
              <template v-if="existingFeedbackExpiresAt || feedbackLink?.expiresAt">
                Works until {{ formatBusinessDateTime(feedbackLink?.expiresAt || existingFeedbackExpiresAt!) }}.
              </template>
              Only the customer with this link can answer, once.
              {{ (feedbackLink?.earnsReward ?? existingFeedbackEarns) ? 'This feedback earns the thank-you voucher.' : 'This feedback does not earn a voucher.' }}
            </p>
            <SentLinkPreview kind="feedback" />
          </template>
          <p
            v-else
            class="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900"
          >
            This open link was sent before copy-again was available. Create a new link to get a URL you can copy.
          </p>
        </div>
        <div
          v-else
          class="space-y-4"
        >
          <label class="flex items-start gap-3 rounded-lg border border-stone-200 p-3 text-sm">
            <UCheckbox
              v-model="feedbackEarns"
              :disabled="Boolean(feedbackBusy)"
              class="mt-0.5"
            />
            <span class="min-w-0">
              <span class="block font-medium text-stone-900">Earns the thank-you voucher</span>
              <span class="mt-1 block text-stone-600">If the customer rates every question and leaves a comment, they get the voucher set in Vouchers (while codes last). Turn off to only collect feedback.</span>
            </span>
          </label>
          <p
            v-if="feedbackTarget?.feedback?.status === 'sent' || feedbackTarget?.feedback?.status === 'expired'"
            class="text-xs text-amber-700"
          >
            A link was already sent. Creating a new one turns off the old link.
          </p>
        </div>
      </template>
      <template
        v-if="feedbackStep === 'create'"
        #footer
      >
        <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            color="neutral"
            variant="ghost"
            class="w-full justify-center sm:w-auto"
            :disabled="Boolean(feedbackBusy)"
            @click="existingFeedbackUrl || feedbackTarget?.feedback?.status === 'sent' || feedbackTarget?.feedback?.status === 'expired'
              ? (feedbackStep = 'view')
              : (feedbackOpen = false)"
          >
            {{ existingFeedbackUrl || feedbackTarget?.feedback?.status === 'sent' || feedbackTarget?.feedback?.status === 'expired' ? 'Back' : 'Cancel' }}
          </UButton>
          <UButton
            icon="i-lucide-send"
            class="w-full justify-center sm:w-auto"
            :loading="Boolean(feedbackBusy)"
            @click="createFeedbackLink"
          >
            Create link
          </UButton>
        </div>
      </template>
      <template
        v-else
        #footer
      >
        <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            color="neutral"
            variant="ghost"
            class="w-full justify-center sm:w-auto"
            @click="feedbackOpen = false"
          >
            Done
          </UButton>
          <UButton
            v-if="feedbackTarget?.feedback?.status !== 'submitted'"
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            class="w-full justify-center sm:w-auto"
            :disabled="feedbackLoadingExisting || Boolean(feedbackBusy)"
            @click="startCreateFeedbackLink"
          >
            Create new link
          </UButton>
        </div>
      </template>
    </UModal>

    <div
      v-if="total > 0"
      class="flex flex-wrap items-center justify-between gap-3"
    >
      <div class="flex flex-wrap items-center gap-3 text-sm text-stone-500">
        <p>
          {{ rangeStart }}–{{ rangeEnd }} of {{ total }}
          <span class="text-stone-400">·</span>
          Page {{ page }} of {{ totalPages }}
        </p>
        <label class="flex items-center gap-2">
          <span class="text-stone-400">Per page</span>
          <select
            v-model.number="pageSize"
            class="h-9 rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800 focus:border-stone-300 focus:outline-none focus:ring-0"
            aria-label="Rows per page"
          >
            <option
              v-for="size in PAGE_SIZE_OPTIONS"
              :key="size"
              :value="size"
            >
              {{ size }}
            </option>
          </select>
        </label>
      </div>
      <div class="flex flex-wrap gap-2">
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
          :disabled="page >= totalPages"
          @click="page += 1"
        >
          Next
        </UButton>
      </div>
    </div>
  </div>
</template>
