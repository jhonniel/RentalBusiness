<script setup lang="ts">
import type { PublicRental } from '~/types/rental'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { formatBookingDateRange, formatBusinessDateTime } from '~/utils/datetime'
import { customerRentalNextLabel } from '~/utils/rental'
import { productVisual } from '~/utils/storefront'

const props = defineProps<{
  rental: PublicRental
  to: string
  action?: boolean
  amount?: boolean
}>()

const firstItem = computed(() => props.rental.items[0])
const name = computed(() => {
  const productName = firstItem.value?.product.name || props.rental.code
  const extra = props.rental.items.length - 1
  return extra > 0 ? `${productName} + ${extra} more` : productName
})
const kitImage = computed(() =>
  firstItem.value
    ? productVisual(firstItem.value.product.slug)
    : '/storefront/action-camera.png',
)
const nextLabel = computed(() => customerRentalNextLabel(props.rental))
</script>

<template>
  <NuxtLink
    :to="to"
    class="flex items-start gap-3 p-4 transition-colors hover:bg-[#f7f8f7] sm:items-center sm:justify-between sm:px-5"
  >
    <div class="flex min-w-0 flex-1 items-start gap-3 sm:items-center">
      <div class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#f4f6f5] ring-1 ring-[#12201a]/6 sm:size-16">
        <img
          :src="kitImage"
          :alt="name"
          class="size-full object-contain p-2"
        >
      </div>
      <div class="min-w-0">
        <p class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[#12201a]">
          <span class="min-w-0 break-words">{{ name }}</span>
          <RentalSaleBadge
            v-if="rental.items.some(item => item.bookedOnSale)"
            compact
          />
        </p>
        <p class="mt-1 flex items-center gap-1.5 text-sm text-[#3b4a44]">
          <UIcon
            name="i-lucide-calendar"
            class="size-4 shrink-0 text-[#5c6a64]"
          />
          {{ formatBookingDateRange(rental.startsOn, rental.endsOn) }}
        </p>
        <p class="mt-0.5 text-xs text-[#5c6a64]">
          {{ rental.code }}
          <template v-if="rental.pickupAt">
            · Pickup {{ formatBusinessDateTime(rental.pickupAt) }}
          </template>
        </p>
      </div>
    </div>
    <div class="flex shrink-0 flex-col items-end gap-1.5 sm:flex-row sm:flex-wrap sm:items-center">
      <AccountStatus :status="rental.status" />
      <PaymentStatusBadge
        v-if="amount"
        :rental="rental"
      />
      <span
        v-if="action && nextLabel"
        class="inline-flex rounded-full bg-[#12201a] px-3 py-1.5 text-xs font-semibold text-white"
      >
        {{ nextLabel }}
      </span>
    </div>
  </NuxtLink>
</template>
