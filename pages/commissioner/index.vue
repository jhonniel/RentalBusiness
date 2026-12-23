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
const { data, error, pending } = await useFetch<{ items: PublicRental[] }>('/api/commissioner/rentals')
const { data: promoQrs } = await useFetch<{ items: CommissionerPromoQrLink[] }>('/api/commissioner/promo-qrs')
const { data: commissions } = await useFetch<CommissionerCommissionsResponse>('/api/commissioner/commissions')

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
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="min-w-0">
        <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
          Commissioner
        </p>
        <h1 class="mt-2 text-2xl font-medium text-stone-900">
          Bookings
        </h1>
        <p class="mt-1 max-w-2xl text-sm leading-6 text-stone-600">
          Equipment booked for a client stays on the calendar until you or the shop cancels it. The shop still confirms the booking.
        </p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton
          v-if="bookingLink"
          color="neutral"
          variant="soft"
          icon="i-lucide-link"
          @click="copyBookingLink"
        >
          Copy booking link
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
        class="rounded-xl border border-stone-200 bg-white px-4 py-4 hover:bg-stone-50"
      >
        <p class="text-xs font-medium uppercase tracking-[0.16em] text-stone-500">
          Unclaimed
        </p>
        <p class="mt-2 text-xl font-medium text-stone-900">
          {{ formatMoney(commissions.unclaimedAmount) }}
        </p>
      </NuxtLink>
      <NuxtLink
        to="/commissioner/commissions"
        class="rounded-xl border border-stone-200 bg-white px-4 py-4 hover:bg-stone-50"
      >
        <p class="text-xs font-medium uppercase tracking-[0.16em] text-stone-500">
          Collected
        </p>
        <p class="mt-2 text-xl font-medium text-stone-900">
          {{ formatMoney(commissions.collectedAmount) }}
        </p>
      </NuxtLink>
      <NuxtLink
        to="/commissioner/commissions"
        class="rounded-xl border border-stone-200 bg-white px-4 py-4 hover:bg-stone-50"
      >
        <p class="text-xs font-medium uppercase tracking-[0.16em] text-stone-500">
          Waiting
        </p>
        <p class="mt-2 text-xl font-medium text-stone-900">
          {{ formatMoney(commissions.waitingAmount) }}
        </p>
      </NuxtLink>
    </div>

    <div
      v-if="bookingLink"
      class="rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600"
    >
      <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div class="min-w-0">
          <p class="font-medium text-stone-900">
            Your customer booking link
          </p>
          <p class="mt-1 break-all font-mono text-xs text-stone-500">
            {{ bookingLink }}
          </p>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="soft"
          icon="i-lucide-copy"
          class="shrink-0"
          @click="copyBookingLink"
        >
          Copy
        </UButton>
      </div>
      <p class="mt-2">
        When a customer books through this link, the shop sees you as the commissioner for that booking.
      </p>
    </div>

    <div
      v-if="promoQrs?.items.length"
      class="rounded-xl border border-stone-200 bg-white px-4 py-3 text-sm text-stone-600"
    >
      <p class="font-medium text-stone-900">
        Your promotion QR codes
      </p>
      <p class="mt-1">
        The shop linked these to you. Bookings that use a voucher from one of them are recorded under your name.
      </p>
      <ul class="mt-3 divide-y divide-stone-100">
        <li
          v-for="promo in promoQrs.items"
          :key="promo.uuid"
          class="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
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
      class="divide-y divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white"
    >
      <li
        v-for="rental in data.items"
        :key="rental.uuid"
      >
        <NuxtLink
          :to="`/commissioner/bookings/${rental.code}`"
          class="flex flex-col gap-3 px-4 py-4 hover:bg-stone-50 sm:flex-row sm:items-center sm:justify-between"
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
            <p class="mt-0.5 text-sm text-stone-500">
              {{ formatBusinessDateTime(rental.pickupAt) }} – {{ formatBusinessDateTime(rental.returnAt) }}
            </p>
          </div>
          <div class="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
            <div class="text-left sm:text-right">
              <p class="text-sm font-medium text-stone-900">
                {{ formatMoney(rental.commissionAmount || 0) }}
              </p>
              <p class="text-xs text-stone-500">
                {{ commissionerPayoutLabel(rental.commissionStatus, rental.status) }}
              </p>
            </div>
            <StatusBadge :status="rental.status" />
          </div>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
