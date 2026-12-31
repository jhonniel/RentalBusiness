<script setup lang="ts">
import type { PublicRental } from '~/types/rental'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { RENTAL_STATUSES } from '~/utils/constants'
import { commissionerPayoutLabel } from '~/utils/commission'
import { formatBookingDateRange } from '~/utils/datetime'
import { customerPaymentStatus } from '~/utils/rental'
import { rentalBalanceUnpaid } from '~/utils/rental-balance'
import { formatPickupClock } from '~/utils/rental-window'
import { canModifyAdminRental } from '~/utils/waiver-invite'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Rentals',
  path: '/commissioner/rentals',
})

const { formatMoney } = useCurrency()
const status = ref('')
const search = ref('')
const { data, error, pending } = await useFetch<{ items: PublicRental[] }>('/api/commissioner/rentals')

function clientName(booking: PublicRental) {
  if (!booking.customer) {
    return 'Client'
  }
  return `${booking.customer.firstName} ${booking.customer.lastName}`.trim() || 'Client'
}

const items = computed<PublicRental[]>(() => {
  const term = search.value.trim().toLowerCase()
  return (data.value?.items ?? []).filter((rental: PublicRental) => {
    if (status.value && rental.status !== status.value) {
      return false
    }
    if (!term) {
      return true
    }
    return rental.code.toLowerCase().includes(term)
      || clientName(rental).toLowerCase().includes(term)
      || (rental.items[0]?.product.name || '').toLowerCase().includes(term)
  })
})
</script>

<template>
  <div class="space-y-6">
    <div>
      <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
        Commissioner
      </p>
      <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
        Rentals
      </h1>
      <p class="mt-1 text-sm leading-6 text-stone-600">
        Manage rentals for clients who booked through your storefront or whom you booked for. Open a rental to review documents, payment, devices, sales, and extensions. When a rental is returned or done, you can send the customer a feedback link.
      </p>
    </div>

    <div class="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2">
      <label class="block text-sm">
        <span class="mb-1 block text-xs font-medium text-stone-600">Search</span>
        <input
          v-model="search"
          type="search"
          maxlength="80"
          placeholder="Booking ID, client, or equipment"
          class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
        >
      </label>
      <label class="block text-sm">
        <span class="mb-1 block text-xs font-medium text-stone-600">Status</span>
        <select
          v-model="status"
          class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm capitalize"
        >
          <option value="">
            All
          </option>
          <option
            v-for="item in RENTAL_STATUSES"
            :key="item"
            :value="item"
          >
            {{ item.replaceAll('_', ' ') }}
          </option>
        </select>
      </label>
    </div>

    <AdminNotice
      v-if="error"
      title="Rentals are not available"
      description="Sign in again, or ask the shop to finish the commissioner setup."
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
    >
      <USkeleton class="h-16 w-full" />
      <USkeleton class="h-16 w-full" />
    </div>

    <AdminNotice
      v-else-if="!items.length"
      title="No rentals yet"
      description="Rentals from your storefront and bookings you create for a client appear here."
    />

    <ul
      v-else
      class="space-y-3 lg:space-y-0 lg:divide-y lg:divide-stone-100 lg:overflow-hidden lg:rounded-xl lg:border lg:border-stone-200 lg:bg-white"
    >
      <li
        v-for="rental in items"
        :key="rental.uuid"
        class="overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm lg:rounded-none lg:border-0 lg:shadow-none"
      >
        <div class="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:gap-3 lg:px-4 lg:py-4">
          <NuxtLink
            :to="`/commissioner/bookings/${rental.code}`"
            class="grid min-w-0 flex-1 gap-3 hover:opacity-80 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto_auto] lg:items-center lg:gap-3"
          >
            <div class="min-w-0 space-y-2">
              <div class="flex items-start justify-between gap-3">
                <p class="flex min-w-0 items-center gap-1.5 text-base font-semibold text-stone-900 lg:text-sm lg:font-medium">
                  <span class="min-w-0 truncate">{{ rental.items[0]?.product.name || rental.code }}</span>
                  <RentalSaleBadge
                    v-if="rental.items.some(item => item.bookedOnSale)"
                    class="shrink-0"
                    compact
                  />
                </p>
                <span class="flex shrink-0 flex-wrap justify-end gap-1.5 lg:hidden">
                  <StatusBadge :status="rental.status" />
                </span>
              </div>
              <div class="space-y-1 text-sm lg:space-y-0">
                <p class="font-mono text-[13px] tracking-wide text-stone-700 lg:inline lg:font-sans lg:text-sm lg:tracking-normal lg:text-stone-500">
                  {{ rental.code }}
                </p>
                <p class="text-stone-600 lg:mt-1 lg:inline lg:text-stone-500">
                  <span class="hidden lg:inline"> · </span>
                  {{ clientName(rental) }}
                </p>
              </div>
              <p class="text-xs text-stone-500">
                Waiver {{ rental.waiver ? 'signed' : 'unsigned' }}
                · Identification {{ rental.identity ? 'submitted' : 'pending' }}
                · {{ customerPaymentStatus(rental).label }}
              </p>
              <p
                v-if="rentalBalanceUnpaid(rental.paymentBalance) > 0"
                class="text-xs font-medium text-amber-800"
              >
                Balance unpaid · {{ formatMoney(rentalBalanceUnpaid(rental.paymentBalance)) }}
              </p>
            </div>

            <div class="flex items-end justify-between gap-3 border-t border-stone-100 pt-3 lg:block lg:border-0 lg:pt-0">
              <p class="text-sm leading-5 text-stone-600">
                <span class="block lg:inline">{{ formatBookingDateRange(rental.startsOn, rental.endsOn) }}</span>
                <span class="mt-0.5 block text-stone-500 lg:mt-0 lg:inline lg:text-stone-600">
                  <span class="hidden lg:inline"> · </span>{{ formatPickupClock(rental.pickupTime) }}
                </span>
              </p>
              <span class="text-base font-semibold tabular-nums text-stone-900 lg:hidden">
                <AdminCount :value="formatMoney(rental.commissionAmount || 0)" />
              </span>
            </div>

            <span class="hidden text-right text-sm font-medium tabular-nums text-stone-900 lg:inline">
              <AdminCount :value="formatMoney(rental.commissionAmount || 0)" />
              <span class="mt-0.5 block text-xs font-normal text-stone-500">
                {{ commissionerPayoutLabel(rental.commissionStatus, rental.status) }}
              </span>
            </span>
            <span class="hidden shrink-0 items-center gap-1.5 lg:flex">
              <StatusBadge :status="rental.status" />
            </span>
          </NuxtLink>
          <div
            v-if="canModifyAdminRental(rental) || rental.feedback"
            class="flex flex-wrap gap-2 border-t border-stone-100 pt-3 lg:shrink-0 lg:justify-end lg:border-0 lg:pt-0"
          >
            <NuxtLink
              v-if="rental.feedback?.status === 'submitted'"
              :to="`/commissioner/bookings/${rental.code}#feedback`"
              class="inline-flex min-w-[calc(50%-0.25rem)] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-800 hover:bg-amber-100 lg:min-w-0 lg:flex-none lg:rounded-md lg:px-3 lg:py-1.5"
              :title="`Customer rated this booking ${rental.feedback.averageRating?.toFixed(1)} of 5`"
            >
              {{ rental.feedback.averageRating?.toFixed(1) }} feedback
            </NuxtLink>
            <UButton
              v-else-if="rental.feedback"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-star"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              :to="`/commissioner/bookings/${rental.code}#feedback`"
            >
              Feedback link
            </UButton>
            <UButton
              v-if="canModifyAdminRental(rental)"
              size="sm"
              color="neutral"
              variant="outline"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              :to="`/commissioner/bookings/${rental.code}/edit`"
            >
              Edit
            </UButton>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
