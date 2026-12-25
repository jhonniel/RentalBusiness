<script setup lang="ts">
import type { PublicRental, RentalListResponse } from '~/types/rental'
import { useSignInRedirect } from '~/composables/useSignInRedirect'
import { BUSINESS_TIMEZONE } from '~/utils/constants'
import { customerRentalNextLabel, customerRentalNextPath } from '~/utils/rental'

definePageMeta({
  layout: 'account',
  middleware: ['auth', 'customer-home'],
})

useSiteMeta({
  title: 'Dashboard',
  path: '/dashboard',
})

const { profile } = useAuth()
const { data, error, pending, refresh } = await useFetch<RentalListResponse>('/api/rentals', {
  query: { pageSize: 50 },
})
const hasData = computed(() => Boolean(data.value))
const remote = useRemoteState(error, pending, hasData)
useSignInRedirect(error)

const greeting = computed(() => {
  const hour = Number(new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIMEZONE,
    hour: 'numeric',
    hourCycle: 'h23',
  }).format(new Date()))
  const timeOfDay = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const name = profile.value?.firstName?.trim()
  return name ? `${timeOfDay}, ${name}` : timeOfDay
})

const items = computed(() => data.value?.items ?? [])
const counts = computed(() => {
  const rentals = items.value
  return {
    drafts: rentals.filter(item => item.status === 'draft').length,
    upcoming: rentals.filter(item => ['pending', 'awaiting_payment', 'paid', 'approved', 'ready_for_pickup'].includes(item.status)).length,
    active: rentals.filter(item => ['active', 'overdue'].includes(item.status)).length,
    past: rentals.filter(item => ['returned', 'completed', 'cancelled', 'rejected'].includes(item.status)).length,
  }
})
const attention = computed(() => items.value.filter(item => customerRentalNextLabel(item)))
const recent = computed(() => items.value.slice(0, 8))
const cards = computed(() => [
  { title: 'To finish', hint: 'Drafts still open', icon: 'i-lucide-list-checks', value: counts.value.drafts },
  { title: 'Upcoming', hint: 'Booked or waiting', icon: 'i-lucide-calendar', value: counts.value.upcoming },
  { title: 'With you', hint: 'Out on a shoot', icon: 'i-lucide-package', value: counts.value.active },
  { title: 'Past', hint: 'Closed requests', icon: 'i-lucide-archive', value: counts.value.past },
])

function cardTo(rental: PublicRental) {
  return customerRentalNextPath(rental)
}
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col">
    <section class="flex min-w-0 flex-1 flex-col px-3 py-4 sm:px-6 sm:py-5 lg:px-8">
      <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div class="flex min-w-0 items-center gap-4">
          <AccountAvatar
            :uuid="profile?.uuid"
            :email="profile?.email"
            :first-name="profile?.firstName"
            :last-name="profile?.lastName"
            :avatar-choice="profile?.avatarChoice"
            size="lg"
          />
          <div class="min-w-0">
            <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5c6a64]">
              Account
            </p>
            <h1 class="mt-1 text-2xl font-semibold tracking-tight break-words text-[#12201a] sm:text-3xl">
              {{ greeting }}
              <VerifiedBadge
                :uuid="profile?.uuid"
                size="lg"
              />
            </h1>
            <p class="mt-1 text-sm text-[#5c6a64]">
              Your bookings, next steps, and recent rentals.
            </p>
          </div>
        </div>
        <div class="grid grid-cols-2 gap-2 sm:flex">
          <UButton
            to="/products"
            size="lg"
            icon="i-lucide-plus"
            class="justify-center rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
          >
            Book<span class="hidden sm:inline"> equipment</span>
          </UButton>
          <UButton
            to="/my-rentals"
            color="neutral"
            variant="outline"
            size="lg"
            class="justify-center rounded-full border-[#12201a]/15 text-[#12201a] hover:bg-white"
          >
            All rentals
          </UButton>
        </div>
      </header>

      <CatalogNotice
        v-if="remote.unavailable"
        class="mt-6"
        title="Dashboard is not connected"
        description="Add live Supabase credentials to load rental counts for this account."
      />

      <CatalogNotice
        v-else-if="remote.failed"
        class="mt-6"
        tone="alert"
        title="Dashboard could not load"
        description="Try again in a moment. Your rental counts will appear here when the request succeeds."
      >
        <UButton
          color="neutral"
          variant="outline"
          :loading="pending"
          @click="refresh()"
        >
          Try again
        </UButton>
      </CatalogNotice>

      <div
        v-else-if="remote.loading"
        class="mt-6 space-y-4"
        role="status"
        aria-busy="true"
      >
        <USkeleton class="h-24 w-full rounded-2xl" />
        <USkeleton class="h-48 w-full rounded-2xl" />
        <USkeleton class="h-72 w-full rounded-2xl" />
      </div>

      <div
        v-else
        class="mt-6 flex flex-1 flex-col gap-6"
      >
        <div class="grid shrink-0 grid-cols-2 gap-3 lg:grid-cols-4">
          <article
            v-for="card in cards"
            :key="card.title"
            class="account-panel p-4 sm:p-5"
          >
            <div class="flex items-center justify-between gap-3">
              <p class="text-sm font-medium text-[#5c6a64]">
                {{ card.title }}
              </p>
              <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#f4f6f5] text-[#12201a]">
                <UIcon
                  :name="card.icon"
                  class="size-4"
                />
              </span>
            </div>
            <p class="mt-3 text-2xl font-semibold tabular-nums text-[#12201a] sm:text-3xl">
              {{ card.value }}
            </p>
            <p class="mt-1 text-xs text-[#5c6a64]">
              {{ card.hint }}
            </p>
          </article>
        </div>

        <section class="account-panel shrink-0">
          <div class="flex items-start justify-between gap-3 border-b border-[#12201a]/8 px-4 py-4 sm:items-center sm:px-5">
            <div class="min-w-0">
              <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
                <UIcon
                  name="i-lucide-circle-alert"
                  class="size-4 text-[#5c6a64]"
                />
                Action required
              </h2>
              <p class="mt-0.5 text-sm text-[#5c6a64]">
                Finish these before the dates can be locked or paid.
              </p>
            </div>
            <span
              v-if="attention.length"
              class="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900"
            >
              {{ attention.length }}
            </span>
          </div>
          <div
            v-if="!attention.length"
            class="px-5 py-10 text-center"
          >
            <p class="font-semibold text-[#12201a]">
              Nothing needs your attention
            </p>
            <p class="mt-1 text-sm text-[#5c6a64]">
              Open steps such as the waiver, ID photos, or payment will show here.
            </p>
          </div>
          <ul
            v-else
            class="divide-y divide-[#12201a]/8"
          >
            <li
              v-for="rental in attention"
              :key="rental.uuid"
            >
              <AccountRentalCard
                :rental="rental"
                :to="cardTo(rental)"
                action
                amount
              />
            </li>
          </ul>
        </section>

        <section class="account-panel flex min-h-0 flex-1 flex-col">
          <div class="flex items-start justify-between gap-3 border-b border-[#12201a]/8 px-4 py-4 sm:items-center sm:px-5">
            <div class="min-w-0">
              <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
                <UIcon
                  name="i-lucide-clipboard-list"
                  class="size-4 text-[#5c6a64]"
                />
                Recent rentals
              </h2>
              <p class="mt-0.5 text-sm text-[#5c6a64]">
                Latest requests on this account.
              </p>
            </div>
            <NuxtLink
              v-if="items.length"
              to="/my-rentals"
              class="shrink-0 text-sm font-medium text-[#12201a] underline-offset-4 hover:underline"
            >
              View all
            </NuxtLink>
          </div>

          <div
            v-if="!recent.length"
            class="flex flex-1 flex-col items-center justify-center px-5 py-12 text-center"
          >
            <span class="flex size-14 items-center justify-center rounded-2xl bg-[#f4f6f5] text-[#12201a]">
              <UIcon
                name="i-lucide-package-open"
                class="size-7"
              />
            </span>
            <p class="mt-4 font-semibold text-[#12201a]">
              No rentals yet
            </p>
            <p class="mx-auto mt-2 max-w-md text-sm leading-6 text-[#5c6a64]">
              When you book equipment, your rentals will appear here.
            </p>
            <UButton
              to="/products"
              size="lg"
              class="mt-5 rounded-full bg-[#12201a] text-white hover:bg-[#1b2d26]"
            >
              Browse equipment
            </UButton>
          </div>

          <ul
            v-else
            class="divide-y divide-[#12201a]/8"
          >
            <li
              v-for="rental in recent"
              :key="rental.uuid"
            >
              <AccountRentalCard
                :rental="rental"
                :to="`/rentals/${rental.code}`"
                amount
              />
            </li>
          </ul>
        </section>
      </div>
    </section>
  </div>
</template>
