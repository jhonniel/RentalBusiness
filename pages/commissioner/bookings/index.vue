<script setup lang="ts">
import type { CommissionerCommissionsResponse } from '~/types/commission'
import type { CommissionerPromoQrLink } from '~/types/notification'
import type { PublicRental, PublicRentalItem } from '~/types/rental'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { commissionerPayoutLabel } from '~/utils/commission'
import { formatBookingDateRange } from '~/utils/datetime'
import { rentalBalanceUnpaid } from '~/utils/rental-balance'
import { canModifyAdminRental } from '~/utils/waiver-invite'
import { formatPickupClock } from '~/utils/rental-window'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Bookings',
  path: '/commissioner/bookings',
})

const { formatMoney } = useCurrency()
const [
  { data, error, pending, refresh },
  { data: promoQrs },
  { data: commissions },
] = await Promise.all([
  useFetch<{ items: PublicRental[] }>('/api/commissioner/rentals'),
  useFetch<{ items: CommissionerPromoQrLink[] }>('/api/commissioner/promo-qrs'),
  useFetch<CommissionerCommissionsResponse>('/api/commissioner/commissions'),
])

const toast = useToast()
const accepting = ref('')

async function acceptBooking(rental: PublicRental) {
  accepting.value = rental.uuid
  try {
    await $fetch(`/api/commissioner/rentals/${rental.uuid}/confirm`, { method: 'POST' })
    toast.add({ title: 'Booking accepted', color: 'success' })
    await refresh()
  }
  catch (cause) {
    const payload = typeof cause === 'object' && cause && 'data' in cause
      ? (cause as { data?: { message?: string } }).data
      : null
    toast.add({ title: payload?.message || 'We could not accept that booking.', color: 'error' })
  }
  finally {
    accepting.value = ''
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

function clientName(rental: PublicRental) {
  if (!rental.customer) {
    return 'Client'
  }
  return `${rental.customer.firstName} ${rental.customer.lastName}`.trim() || 'Client'
}
</script>

<template>
  <div class="space-y-6">
    <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div class="min-w-0 flex-1">
        <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
          Commissioner
        </p>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
          Bookings
        </h1>
        <p class="mt-1 text-sm leading-6 text-stone-600">
          Accept bookings from your storefront and bookings you create for a client. You can record payment and confirm the booking after payment.
        </p>
      </div>
      <div class="flex w-full shrink-0 flex-wrap gap-2 lg:w-auto">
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
        <UButton
          to="/commissioner/commissions"
          color="neutral"
          variant="outline"
        >
          View commissions
        </UButton>
        <UButton to="/commissioner/bookings/new">
          New booking
        </UButton>
      </div>
    </div>

    <div
      v-if="commissions"
      class="grid gap-3 sm:grid-cols-3"
    >
      <NuxtLink
        to="/commissioner/commissions"
        class="rounded-2xl border border-transparent bg-[#12201a] px-5 py-4 text-white hover:bg-[#1a2d25]"
      >
        <p class="text-[11px] font-medium uppercase tracking-wider text-white/60">
          Unclaimed
        </p>
        <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
          <AdminCount :value="formatMoney(commissions.unclaimedAmount)" />
        </p>
        <p class="mt-1 text-xs text-white/60">
          {{ commissions.unclaimedCount }} booking{{ commissions.unclaimedCount === 1 ? '' : 's' }} earned, not paid out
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
          <AdminCount :value="formatMoney(commissions.collectedAmount)" />
        </p>
        <p class="mt-1 text-xs text-stone-500">
          {{ commissions.collectedCount }} paid out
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
          <AdminCount :value="formatMoney(commissions.waitingAmount)" />
        </p>
        <p class="mt-1 text-xs text-stone-500">
          {{ commissions.waitingCount }} booking{{ commissions.waitingCount === 1 ? '' : 's' }} before approval
        </p>
      </NuxtLink>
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

    <AdminNotice
      v-if="error"
      title="Bookings are not available"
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
      v-else-if="!data?.items.length"
      title="No bookings yet"
      description="Book equipment for a client. Those dates are held as soon as you save."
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
            :to="`/commissioner/bookings/${rental.code}`"
            class="grid min-w-0 flex-1 gap-3 hover:opacity-80 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1.2fr)_auto_auto] lg:items-center lg:gap-3"
          >
            <div class="min-w-0 space-y-2">
              <div class="flex items-start justify-between gap-3">
                <p class="flex min-w-0 items-center gap-1.5 text-base font-semibold text-stone-900 lg:text-sm lg:font-medium">
                  <span class="min-w-0 truncate">{{ rental.items[0]?.product.name || rental.code }}</span>
                  <RentalSaleBadge
                    v-if="rental.items.some((item: PublicRentalItem) => item.bookedOnSale)"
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

            <span class="hidden text-sm font-medium tabular-nums text-stone-900 lg:inline">
              <AdminCount :value="formatMoney(rental.commissionAmount || 0)" />
            </span>
            <span class="hidden shrink-0 items-center gap-1.5 lg:flex">
              <StatusBadge :status="rental.status" />
            </span>
          </NuxtLink>

          <div class="flex flex-wrap gap-2 border-t border-stone-100 pt-3 lg:shrink-0 lg:justify-end lg:border-0 lg:pt-0">
            <p class="hidden text-xs text-stone-500 lg:block lg:self-center">
              {{ commissionerPayoutLabel(rental.commissionStatus, rental.status) }}
            </p>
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
            <UButton
              v-if="rental.status === 'pending'"
              size="sm"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              :loading="accepting === rental.uuid"
              @click="acceptBooking(rental)"
            >
              Accept
            </UButton>
            <UButton
              v-else
              size="sm"
              color="neutral"
              variant="outline"
              class="min-w-[calc(50%-0.25rem)] flex-1 justify-center rounded-xl py-2.5 lg:min-w-0 lg:flex-none lg:rounded-md lg:py-1.5"
              :to="`/commissioner/bookings/${rental.code}`"
            >
              Open
            </UButton>
          </div>
        </div>
      </li>
    </ul>
  </div>
</template>
