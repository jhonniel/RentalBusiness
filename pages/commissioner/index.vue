<script setup lang="ts">
import type { CommissionerCommissionsResponse } from '~/types/commission'
import type { CommissionerPromoQrLink } from '~/types/notification'
import type { PublicRental } from '~/types/rental'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { commissionerPayoutLabel } from '~/utils/commission'
import { formatBusinessDateTime } from '~/utils/datetime'
import { commissionerBookingUrl, commissionerShareToken } from '~/utils/commissioner-referral'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Bookings',
  path: '/commissioner',
})

const toast = useToast()
const { formatMoney } = useCurrency()
const { profile } = useAuth()
const config = useRuntimeConfig()
const [
  { data, error, pending },
  { data: promoQrs },
  { data: commissions },
] = await Promise.all([
  useFetch<{ items: PublicRental[] }>('/api/commissioner/rentals'),
  useFetch<{ items: CommissionerPromoQrLink[] }>('/api/commissioner/promo-qrs'),
  useFetch<CommissionerCommissionsResponse>('/api/commissioner/commissions'),
])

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
      title: 'Booking link copied',
      description: 'Share it with customers. Bookings through this link assign your commission automatically.',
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
        <p class="mt-1 max-w-2xl text-sm leading-6 text-stone-600">
          Equipment booked for a client stays on the calendar until you or the shop cancels it. The shop still confirms the booking.
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap gap-2">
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
          {{ formatMoney(commissions.unclaimedAmount) }}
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
          {{ formatMoney(commissions.collectedAmount) }}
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
          {{ formatMoney(commissions.waitingAmount) }}
        </p>
        <p class="mt-1 text-xs text-stone-500">
          {{ commissions.waitingCount }} booking{{ commissions.waitingCount === 1 ? '' : 's' }} before approval
        </p>
      </NuxtLink>
    </div>

    <div
      v-if="bookingLink"
      class="rounded-2xl border border-stone-200 bg-white p-5"
    >
      <div class="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <p class="text-sm font-medium text-stone-900">
            Your customer booking link
          </p>
          <p class="mt-1 break-all font-mono text-xs text-stone-500">
            {{ bookingLink }}
          </p>
          <p class="mt-2 text-sm text-stone-600">
            When a customer books through this link, the shop sees you as the commissioner for that booking.
          </p>
        </div>
        <UButton
          size="sm"
          color="neutral"
          variant="soft"
          icon="i-lucide-copy"
          class="shrink-0"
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
        The shop linked these to you. Bookings that use a voucher from one of them are recorded under your name.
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

    <section
      v-else
      class="overflow-hidden rounded-2xl border border-stone-200 bg-white"
    >
      <h2 class="sr-only">
        Your bookings
      </h2>
      <div class="hidden border-b border-stone-100 px-5 py-3 text-xs font-medium uppercase tracking-wide text-stone-500 lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(16rem,1fr)_8.5rem_7rem] lg:gap-4">
        <span>Booking</span>
        <span>Rental period</span>
        <span class="text-right">Commission</span>
        <span class="text-right">Status</span>
      </div>
      <div class="border-b border-stone-100 px-5 py-3 lg:hidden">
        <p class="text-sm font-medium text-stone-900">
          Your bookings
        </p>
      </div>
      <ul class="divide-y divide-stone-100">
        <li
          v-for="rental in data.items"
          :key="rental.uuid"
        >
          <NuxtLink
            :to="`/commissioner/bookings/${rental.code}`"
            class="grid gap-3 px-5 py-4 hover:bg-stone-50 lg:grid-cols-[minmax(0,1.3fr)_minmax(16rem,1fr)_8.5rem_7rem] lg:items-center lg:gap-4"
          >
            <div class="min-w-0">
              <p class="flex min-w-0 items-center gap-2 font-medium text-stone-900">
                <span class="min-w-0 truncate">{{ rental.items[0]?.product.name || rental.code }}</span>
                <RentalSaleBadge
                  v-if="rental.items.some(item => item.bookedOnSale)"
                  compact
                />
              </p>
              <p class="mt-1 text-sm text-stone-500">
                {{ rental.code }} · {{ clientName(rental) }}
              </p>
            </div>
            <div class="text-sm text-stone-600">
              <p>{{ formatBusinessDateTime(rental.pickupAt) }}</p>
              <p class="mt-0.5 text-stone-500">
                to {{ formatBusinessDateTime(rental.returnAt) }}
              </p>
            </div>
            <div class="flex items-center justify-between gap-3 lg:block lg:text-right">
              <div>
                <p class="text-sm font-semibold tabular-nums text-stone-900">
                  {{ formatMoney(rental.commissionAmount || 0) }}
                </p>
                <p class="text-xs text-stone-500">
                  {{ commissionerPayoutLabel(rental.commissionStatus, rental.status) }}
                </p>
              </div>
              <div class="lg:hidden">
                <StatusBadge :status="rental.status" />
              </div>
            </div>
            <div class="hidden justify-end lg:flex">
              <StatusBadge :status="rental.status" />
            </div>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
