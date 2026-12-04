<script setup lang="ts">
import FeedbackStarRating from '~/components/feedback/FeedbackStarRating.vue'
import AdminFeedbackReward from '~/components/admin/AdminFeedbackReward.vue'
import type { AdminFeedbackList, AdminFeedbackListItem } from '~/types/feedback'
import { formatBusinessDateTime } from '~/utils/datetime'
import { FEEDBACK_RATING_LABELS, OVERALL_EXPERIENCE } from '~/utils/feedback'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Feedback',
  path: '/admin/feedback',
})

const searchInput = ref('')
const search = refDebounced(searchInput, 300)
const device = ref('')
const status = ref<'submitted' | 'sent' | 'expired' | 'all'>('submitted')
const rating = ref('')
const page = ref(1)
const expanded = ref<string | null>(null)

const query = computed(() => ({
  search: search.value || undefined,
  device: device.value || undefined,
  status: status.value,
  rating: rating.value || undefined,
  page: page.value,
  pageSize: 20,
}))

watch([search, device, status, rating], () => {
  page.value = 1
})

const { data, error, pending } = await useFetch<AdminFeedbackList>('/api/admin/feedback', {
  query,
  watch: [query],
})

const unavailable = computed(() => error.value?.statusCode === 503)
const summary = computed(() => data.value?.summary)
const totalPages = computed(() => Math.max(1, Math.ceil((data.value?.total ?? 0) / 20)))
const starRows = computed(() => {
  const stars = summary.value?.stars
  const total = summary.value?.responses || 0
  return ([5, 4, 3, 2, 1] as const).map(star => ({
    star,
    count: stars?.[star] ?? 0,
    percent: total ? Math.round(((stars?.[star] ?? 0) / total) * 100) : 0,
  }))
})

const starChartRows = computed(() => [...starRows.value].reverse())

const ratingQuality = computed(() => {
  const score = summary.value?.averageRating
  if (score == null) return null
  if (score >= 4.5) return { label: 'Excellent', tone: 'text-amber-300' }
  if (score >= 4) return { label: 'Strong', tone: 'text-emerald-300' }
  if (score >= 3) return { label: 'Fair', tone: 'text-sky-300' }
  return { label: 'Needs attention', tone: 'text-rose-300' }
})

const maxDeviceResponses = computed(() =>
  Math.max(1, ...(summary.value?.devices.map(item => item.responses) ?? [1])),
)

function toggleStarFilter(star: number) {
  const next = String(star)
  rating.value = rating.value === next ? '' : next
}

const landingBusy = ref<string | null>(null)

async function toggleLanding(item: AdminFeedbackListItem) {
  if (item.status !== 'submitted' || landingBusy.value) {
    return
  }
  landingBusy.value = item.uuid
  try {
    const next = await $fetch<{ uuid: string, hideFromLanding: boolean }>(`/api/admin/feedback/${item.uuid}/landing`, {
      method: 'PATCH',
      body: { hideFromLanding: !item.hideFromLanding },
    })
    item.hideFromLanding = next.hideFromLanding
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    useToast().add({
      title: payload?.message || 'Could not update landing visibility.',
      color: 'error',
    })
  }
  finally {
    landingBusy.value = null
  }
}

const STATUS_LABELS: Record<AdminFeedbackListItem['status'], { label: string, class: string }> = {
  submitted: { label: 'Answered', class: 'bg-emerald-50 text-emerald-700' },
  sent: { label: 'Waiting', class: 'bg-sky-50 text-sky-700' },
  expired: { label: 'Expired', class: 'bg-amber-50 text-amber-700' },
  not_sent: { label: 'Not sent', class: 'bg-stone-100 text-stone-600' },
}

function groups(item: AdminFeedbackListItem) {
  const map = new Map<string, AdminFeedbackListItem['answers']>()
  for (const answer of item.answers) {
    const title = answer.product ?? OVERALL_EXPERIENCE
    map.set(title, [...(map.get(title) ?? []), answer])
  }
  return [...map.entries()].map(([title, answers]) => ({ title, answers }))
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Customers"
      title="Feedback"
      description="Star ratings and comments customers sent after their booking. Send a link from Rentals or from a booking once it is returned or done."
    />

    <AdminNotice
      v-if="unavailable"
      title="Feedback is not connected"
      description="Add live Supabase credentials to load feedback."
    />

    <AdminNotice
      v-else-if="data && !data.ready"
      title="Paste the feedback SQL to turn this on"
      description="Run supabase/migrations/20261028000000_rental_feedback.sql in the Supabase SQL editor, then send links from Rentals."
    />

    <template v-else-if="data && summary">
      <AdminFeedbackReward compact />

      <section class="overflow-hidden rounded-2xl border border-stone-200 bg-white">
        <div class="grid lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <div class="relative isolate overflow-hidden bg-[#12201a] px-5 py-6 text-white sm:px-7 sm:py-8">
            <div
              class="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-amber-400/15 blur-3xl"
              aria-hidden="true"
            />
            <div
              class="pointer-events-none absolute -bottom-24 left-1/4 size-48 rounded-full bg-emerald-400/10 blur-3xl"
              aria-hidden="true"
            />
            <p class="relative text-[11px] font-medium uppercase tracking-[0.18em] text-white/55">
              Average rating
            </p>
            <div class="relative mt-4 flex flex-wrap items-end gap-x-5 gap-y-3">
              <p class="text-6xl font-semibold tabular-nums tracking-tight sm:text-7xl">
                {{ summary.averageRating?.toFixed(1) ?? '—' }}
              </p>
              <div class="mb-1.5 space-y-2">
                <FeedbackStarRating
                  :model-value="summary.averageRating ?? 0"
                  read-only
                  size="md"
                  label="Average rating"
                />
                <p
                  v-if="ratingQuality"
                  class="text-sm font-medium"
                  :class="ratingQuality.tone"
                >
                  {{ ratingQuality.label }}
                </p>
              </div>
            </div>
            <p class="relative mt-5 max-w-sm text-sm text-white/55">
              From {{ summary.responses }} answered review{{ summary.responses === 1 ? '' : 's' }}.
              {{ summary.waiting ? `${summary.waiting} still waiting.` : 'Inbox is clear.' }}
            </p>
          </div>

          <div class="grid grid-cols-3 divide-x divide-stone-100 border-t border-stone-100 lg:border-t-0">
            <div class="flex flex-col justify-between gap-3 px-4 py-5 sm:px-5 sm:py-6">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                  Responses
                </p>
                <UIcon
                  name="i-lucide-message-square-heart"
                  class="size-4 text-stone-400"
                />
              </div>
              <p class="text-3xl font-semibold tabular-nums tracking-tight text-stone-900 sm:text-4xl">
                {{ summary.responses }}
              </p>
            </div>
            <div class="flex flex-col justify-between gap-3 px-4 py-5 sm:px-5 sm:py-6">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                  Waiting
                </p>
                <UIcon
                  name="i-lucide-hourglass"
                  class="size-4 text-stone-400"
                />
              </div>
              <div>
                <p class="text-3xl font-semibold tabular-nums tracking-tight text-stone-900 sm:text-4xl">
                  {{ summary.waiting }}
                </p>
                <p
                  v-if="summary.expired"
                  class="mt-1 text-xs text-amber-700"
                >
                  {{ summary.expired }} expired
                </p>
              </div>
            </div>
            <div class="flex flex-col justify-between gap-3 px-4 py-5 sm:px-5 sm:py-6">
              <div class="flex items-center justify-between gap-2">
                <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                  Rate
                </p>
                <UIcon
                  name="i-lucide-percent"
                  class="size-4 text-stone-400"
                />
              </div>
              <p class="text-3xl font-semibold tabular-nums tracking-tight text-stone-900 sm:text-4xl">
                {{ summary.responseRate === null ? '—' : `${summary.responseRate}%` }}
              </p>
            </div>
          </div>
        </div>
      </section>

      <div class="grid gap-4 lg:grid-cols-2">
        <section class="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <div class="flex items-end justify-between gap-3">
            <div>
              <h3 class="text-sm font-semibold text-stone-900">
                Ratings by device
              </h3>
              <p class="mt-1 text-xs text-stone-500">
                Average score and how many reviews each kit collected.
              </p>
            </div>
          </div>
          <p
            v-if="!summary.devices.length"
            class="mt-8 text-sm text-stone-500"
          >
            No ratings yet.
          </p>
          <ul
            v-else
            class="mt-6 space-y-5"
          >
            <li
              v-for="item in summary.devices"
              :key="item.name"
              class="group"
            >
              <div class="flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium text-stone-900">
                    {{ item.name }}
                  </p>
                  <p class="mt-0.5 text-xs text-stone-500">
                    {{ item.responses }} response{{ item.responses === 1 ? '' : 's' }}
                  </p>
                </div>
                <div class="flex shrink-0 items-center gap-2">
                  <FeedbackStarRating
                    :model-value="item.averageRating"
                    read-only
                    size="sm"
                    :label="item.name"
                  />
                  <span class="min-w-8 text-right text-lg font-semibold tabular-nums text-stone-900">
                    {{ item.averageRating.toFixed(1) }}
                  </span>
                </div>
              </div>
              <div class="mt-2.5 grid grid-cols-[1fr_auto] items-center gap-3">
                <div class="h-2 overflow-hidden rounded-full bg-stone-100">
                  <div
                    class="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500 transition-[width] duration-700 ease-out"
                    :style="{ width: `${(item.averageRating / 5) * 100}%` }"
                  />
                </div>
                <div
                  class="h-1.5 w-16 overflow-hidden rounded-full bg-stone-100"
                  :title="`${item.responses} responses`"
                >
                  <div
                    class="h-full rounded-full bg-stone-300 transition-[width] duration-700 ease-out"
                    :style="{ width: `${(item.responses / maxDeviceResponses) * 100}%` }"
                  />
                </div>
              </div>
            </li>
          </ul>
        </section>

        <section class="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
          <div>
            <h3 class="text-sm font-semibold text-stone-900">
              Star breakdown
            </h3>
            <p class="mt-1 text-xs text-stone-500">
              Based on each customer's average. Tap a bar to filter the list.
            </p>
          </div>

          <div class="mt-6 flex h-40 items-end gap-2 sm:gap-3">
            <button
              v-for="row in starChartRows"
              :key="row.star"
              type="button"
              class="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2 rounded-xl px-1 py-1 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-900"
              :class="rating === String(row.star) ? 'bg-amber-50' : 'hover:bg-stone-50'"
              :aria-pressed="rating === String(row.star)"
              :aria-label="`Filter ${row.star} star reviews`"
              @click="toggleStarFilter(row.star)"
            >
              <span
                class="text-xs font-medium tabular-nums"
                :class="row.count ? 'text-stone-700' : 'text-stone-400'"
              >
                {{ row.count }}
              </span>
              <div class="relative flex w-full flex-1 items-end justify-center">
                <div
                  class="w-full max-w-10 rounded-t-lg transition-[height,background-color] duration-700 ease-out sm:max-w-12"
                  :class="row.count
                    ? (rating === String(row.star) ? 'bg-amber-500' : 'bg-amber-400 group-hover:bg-amber-500')
                    : 'bg-stone-100'"
                  :style="{ height: row.count ? `${Math.max(12, row.percent)}%` : '8%' }"
                />
              </div>
              <span
                class="text-[11px] font-medium uppercase tracking-wide"
                :class="rating === String(row.star) ? 'text-amber-800' : 'text-stone-500'"
              >
                {{ row.star }}★
              </span>
            </button>
          </div>
        </section>
      </div>

      <form
        class="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
        @submit.prevent
      >
        <input
          v-model="searchInput"
          class="rounded-md border border-stone-200 px-3 py-2 text-sm"
          placeholder="Search booking, customer, or comment"
        >
        <select
          v-model="device"
          class="rounded-md border border-stone-200 px-3 py-2 text-sm"
        >
          <option value="">
            All devices
          </option>
          <option
            v-for="name in data.devices"
            :key="name"
            :value="name"
          >
            {{ name }}
          </option>
        </select>
        <select
          v-model="status"
          class="rounded-md border border-stone-200 px-3 py-2 text-sm"
        >
          <option value="submitted">
            Answered
          </option>
          <option value="sent">
            Waiting for an answer
          </option>
          <option value="expired">
            Expired links
          </option>
          <option value="all">
            All links
          </option>
        </select>
        <select
          v-model="rating"
          class="rounded-md border border-stone-200 px-3 py-2 text-sm"
        >
          <option value="">
            Any rating
          </option>
          <option
            v-for="star in [5, 4, 3, 2, 1]"
            :key="star"
            :value="String(star)"
          >
            {{ star }} star{{ star === 1 ? '' : 's' }}
          </option>
        </select>
      </form>

      <div
        v-if="pending && !data.items.length"
        class="space-y-3"
      >
        <USkeleton class="h-20 w-full" />
        <USkeleton class="h-20 w-full" />
      </div>

      <AdminNotice
        v-else-if="!data.items.length"
        title="No feedback here yet"
        :description="status === 'submitted' ? 'When a customer answers a feedback link, it shows up here.' : 'Try another filter.'"
      />

      <ul
        v-else
        class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white"
      >
        <li
          v-for="item in data.items"
          :key="item.uuid"
          class="px-4 py-4"
        >
          <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <NuxtLink
                  :to="`/admin/rentals/${item.rentalCode}#feedback`"
                  class="inline-flex items-center font-medium text-stone-900 hover:underline max-sm:min-h-11"
                >
                  {{ item.rentalCode }}
                </NuxtLink>
                <span
                  class="rounded-full px-2 py-0.5 text-xs font-medium"
                  :class="STATUS_LABELS[item.status].class"
                >{{ STATUS_LABELS[item.status].label }}</span>
                <span
                  v-if="item.status === 'submitted' && item.hideFromLanding"
                  class="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600"
                >Hidden on landing</span>
              </div>
              <p class="mt-0.5 text-sm text-stone-600">
                {{ item.customerName }} · {{ item.products.join(', ') || 'Rental' }}
              </p>
              <p class="mt-0.5 text-xs text-stone-500">
                {{ item.submittedAt ? `Answered ${formatBusinessDateTime(item.submittedAt)}` : `Link sent ${formatBusinessDateTime(item.sentAt)}` }}
              </p>
            </div>
            <div
              v-if="item.averageRating !== null"
              class="flex shrink-0 items-center gap-2"
            >
              <FeedbackStarRating
                :model-value="item.averageRating"
                read-only
                size="sm"
                label="Customer average"
              />
              <span class="text-lg font-semibold tabular-nums text-stone-900">{{ item.averageRating.toFixed(1) }}</span>
            </div>
          </div>

          <p
            v-if="item.rewardCode"
            class="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800"
          >
            <UIcon
              name="i-lucide-ticket"
              class="size-3.5"
            />
            Thank-you voucher {{ item.rewardCode }}
          </p>
          <p
            v-if="item.comment"
            class="mt-3 whitespace-pre-line rounded-lg bg-stone-50 px-3 py-2 text-sm text-stone-700"
          >
            “{{ item.comment }}”
          </p>

          <div
            v-if="item.status === 'submitted'"
            class="mt-3"
          >
            <UButton
              color="neutral"
              variant="outline"
              size="xs"
              :loading="landingBusy === item.uuid"
              :icon="item.hideFromLanding ? 'i-lucide-eye' : 'i-lucide-eye-off'"
              @click="toggleLanding(item)"
            >
              {{ item.hideFromLanding ? 'Show on landing' : 'Hide on landing' }}
            </UButton>
          </div>

          <template v-if="item.answers.length">
            <UButton
              color="neutral"
              variant="ghost"
              size="xs"
              class="mt-2 -ml-2"
              :icon="expanded === item.uuid ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
              @click="expanded = expanded === item.uuid ? null : item.uuid"
            >
              {{ expanded === item.uuid ? 'Hide ratings' : `Show ${item.answers.length} ratings` }}
            </UButton>
            <div
              v-if="expanded === item.uuid"
              class="mt-2 grid gap-4 md:grid-cols-2"
            >
              <div
                v-for="group in groups(item)"
                :key="group.title"
              >
                <p class="text-xs font-semibold uppercase tracking-wider text-stone-500">
                  {{ group.title }}
                </p>
                <ul class="mt-1 divide-y divide-stone-100">
                  <li
                    v-for="answer in group.answers"
                    :key="answer.key"
                    class="flex items-center justify-between gap-3 py-1.5 text-sm"
                  >
                    <span class="text-stone-700">{{ answer.text }}</span>
                    <span
                      class="flex shrink-0 items-center gap-1.5"
                      :title="FEEDBACK_RATING_LABELS[answer.rating]"
                    >
                      <FeedbackStarRating
                        :model-value="answer.rating"
                        read-only
                        size="sm"
                        :label="answer.text"
                      />
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </template>
        </li>
      </ul>

      <div
        v-if="totalPages > 1"
        class="flex flex-wrap items-center justify-end gap-2"
      >
        <span class="text-sm text-stone-500">Page {{ page }} of {{ totalPages }}</span>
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
    </template>
  </div>
</template>
