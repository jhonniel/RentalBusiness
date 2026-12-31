<script setup lang="ts">
import type { AvailabilityCalendar } from '~/types/availability'
import type { PublicRental, RentalPaymentChange, RentalQuote } from '~/types/rental'
import { fieldErrors } from '~/utils/auth-validation'
import { calendarDateInZone, formatBusinessDateTime } from '~/utils/datetime'
import { continueCommissionerRentalSchema } from '~/utils/rental-validation'
import { defaultRentalReturnOn, formatRentalReturnLabel, normalizePickupTime, resolveHourlyRentalWindow, resolveRentalWindow } from '~/utils/rental-window'
import { canModifyAdminRental } from '~/utils/waiver-invite'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

const route = useRoute()
const toast = useToast()
const { formatMoney } = useCurrency()
const identifier = computed(() => String(route.params.id || ''))
const today = calendarDateInZone()

const { data: rental, error, refresh } = await useFetch<PublicRental>(
  () => `/api/commissioner/rentals/${identifier.value}`,
)

useSiteMeta({
  title: rental.value ? `Edit ${rental.value.code}` : 'Edit booking',
  path: `/commissioner/bookings/${identifier.value}/edit`,
})

const form = reactive({
  startsOn: rental.value?.startsOn || today,
  endsOn: rental.value?.endsOn || defaultRentalReturnOn(today),
  pickupTime: normalizePickupTime(rental.value?.pickupTime),
  quantity: rental.value?.items[0]?.quantity || 1,
  hours: rental.value?.billedHours || 1,
  firstName: rental.value?.customer?.firstName || '',
  lastName: rental.value?.customer?.lastName || '',
  phone: rental.value?.customer?.phone || '',
  notes: rental.value?.notes || '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const quoteError = ref('')
const pending = ref(false)
const quoting = ref(false)
type CommissionerEditQuote = RentalQuote & {
  commissionAmount?: number
  paymentChange?: RentalPaymentChange | null
}
const quote = ref<CommissionerEditQuote | null>(null)
const calendar = ref<AvailabilityCalendar | null>(null)
const calendarFetch = useRequestFetch()
const hourlyBooking = computed(() => rental.value?.billingUnit === 'hour')
const canModify = computed(() => rental.value ? canModifyAdminRental(rental.value) : false)
const productUuid = computed(() => rental.value?.items[0]?.product.uuid || '')
const rentalWindow = computed(() => hourlyBooking.value
  ? resolveHourlyRentalWindow({
      startsOn: form.startsOn,
      pickupTime: form.pickupTime,
      hours: form.hours,
    })
  : resolveRentalWindow({
      startsOn: form.startsOn,
      endsOn: form.endsOn,
      pickupTime: form.pickupTime,
    }))
watch(rental, (value) => {
  if (!value) {
    return
  }
  form.startsOn = value.startsOn
  form.endsOn = value.endsOn <= value.startsOn ? defaultRentalReturnOn(value.startsOn) : value.endsOn
  form.pickupTime = normalizePickupTime(value.pickupTime)
  form.quantity = value.items[0]?.quantity || 1
  form.hours = value.billedHours || 1
  form.firstName = value.customer?.firstName || ''
  form.lastName = value.customer?.lastName || ''
  form.phone = value.customer?.phone || ''
  form.notes = value.notes || ''
}, { immediate: true })

function clientEmail(booking: PublicRental) {
  const email = booking.customer?.email?.trim() || ''
  if (!email) {
    return ''
  }
  const normalized = email.toLowerCase()
  if (normalized.startsWith('booking.') && normalized.endsWith('@guests.jryrentals.online')) {
    return ''
  }
  return email
}

async function refreshCalendar() {
  calendar.value = null
  if (!productUuid.value || !rental.value) {
    return
  }
  try {
    calendar.value = await calendarFetch<AvailabilityCalendar>('/api/commissioner/availability/calendar', {
      query: {
        productUuid: productUuid.value,
        quantity: form.quantity,
        exceptRentalUuid: rental.value.uuid,
      },
    })
  }
  catch {
    calendar.value = null
  }
}

async function refreshQuote() {
  quote.value = null
  quoteError.value = ''
  if (!rental.value || !productUuid.value || !form.startsOn || !form.endsOn) {
    return
  }
  quoting.value = true
  try {
    quote.value = await $fetch<CommissionerEditQuote>('/api/commissioner/rentals/quote', {
      method: 'POST',
      body: {
        productUuid: productUuid.value,
        startsOn: form.startsOn,
        endsOn: hourlyBooking.value ? rentalWindow.value.endsOn : form.endsOn,
        pickupTime: form.pickupTime,
        quantity: form.quantity,
        ...(hourlyBooking.value ? { hours: form.hours } : {}),
        exceptRentalUuid: rental.value.uuid,
      },
    })
  }
  catch (cause) {
    quote.value = null
    const payload = typeof cause === 'object' && cause && 'data' in cause
      ? (cause as { data?: { message?: string } }).data
      : null
    quoteError.value = payload?.message || 'We could not price those dates.'
  }
  finally {
    quoting.value = false
  }
}

watch(() => form.quantity, () => {
  void refreshCalendar()
})
watchDebounced(
  () => [form.startsOn, form.endsOn, form.pickupTime, form.quantity, form.hours, rental.value?.uuid] as const,
  () => {
    void refreshQuote()
  },
  { debounce: 300, immediate: true },
)
watch(() => rental.value?.uuid, () => {
  void refreshCalendar()
}, { immediate: true })

async function onSubmit() {
  if (!rental.value || !canModify.value) {
    return
  }
  formError.value = ''
  errors.value = {}
  const parsed = continueCommissionerRentalSchema.safeParse({
    ...form,
    endsOn: hourlyBooking.value ? rentalWindow.value.endsOn : form.endsOn,
    hours: hourlyBooking.value ? form.hours : undefined,
  })
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    formError.value = parsed.error.issues[0]?.message || 'Please check the submitted information.'
    return
  }

  pending.value = true
  try {
    const saved = await $fetch<{ paymentChange?: RentalPaymentChange | null }>(`/api/commissioner/rentals/${rental.value.uuid}/continue`, {
      method: 'PATCH',
      body: parsed.data,
    })
    const payment = saved.paymentChange
    toast.add({
      title: 'Booking updated',
      description: payment?.balanceDue
        ? `Balance of ${formatMoney(payment.balanceDue)} stays unpaid until it is recorded.`
        : payment?.refundDue
          ? `${formatMoney(payment.refundDue)} stays to refund until the shop records it.`
          : undefined,
      color: 'success',
    })
    await refresh()
    await navigateTo(`/commissioner/bookings/${rental.value.code}`)
  }
  catch (cause) {
    const payload = typeof cause === 'object' && cause && 'data' in cause
      ? (cause as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save those booking details.'
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <UButton
      :to="`/commissioner/bookings/${identifier}`"
      color="neutral"
      variant="ghost"
      class="-ml-2"
    >
      Back to booking
    </UButton>

    <div>
      <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
        {{ rental?.code || 'Booking' }}
      </p>
      <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
        Edit booking
      </h1>
      <p class="mt-1 text-sm leading-6 text-stone-600">
        Change the dates, client details, and notes on this booking. A paid booking shows a balance due or amount to refund when the total changes.
      </p>
    </div>

    <AdminNotice
      v-if="error"
      title="Booking not found"
      description="This booking is not on your account."
    />

    <AdminNotice
      v-else-if="rental && !canModify"
      title="This booking cannot be edited"
      description="Only an open booking can be changed."
    />

    <form
      v-else-if="rental"
      class="grid gap-6 xl:grid-cols-2 xl:items-start"
      method="post"
      @submit.prevent="onSubmit"
    >
      <div class="space-y-6">
        <AuthAlert
          v-if="formError"
          :description="formError"
        />

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Equipment
          </h2>
          <p class="mt-2 text-sm text-stone-700">
            {{ rental.items[0]?.product.name || 'No equipment' }}
          </p>
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Pickup and return
          </h2>
          <p class="mt-2 text-sm text-stone-600">
            You can change the pickup date, return date, and pickup time. Return stays at the same clock on the return date.
          </p>
          <div
            v-if="hourlyBooking"
            class="mt-4 grid gap-3"
          >
            <BookingDateField
              v-model="form.startsOn"
              label="Pickup date"
              :availability="calendar"
              :quantity="form.quantity"
              :disabled="pending"
              flexible
              allow-past
            />
            <BookingPickupTime
              v-model="form.pickupTime"
              :availability="calendar"
              :quantity="form.quantity"
              :starts-on="form.startsOn"
              :ends-on="rentalWindow.endsOn"
              :hours="form.hours"
              :own-pickup-at="rental.pickupAt"
              :own-return-at="rental.returnAt"
              :disabled="pending"
              flexible
            />
            <p class="text-sm text-stone-600">
              {{ form.hours }} hour{{ form.hours === 1 ? '' : 's' }}. The shop arranges hourly length.
            </p>
          </div>
          <div
            v-else
            class="mt-4 grid gap-3"
          >
            <BookingDateRange
              v-model:starts-on="form.startsOn"
              v-model:ends-on="form.endsOn"
              :availability="calendar"
              :quantity="form.quantity"
              :disabled="pending"
              flexible
              allow-past
            >
              <template #between>
                <BookingPickupTime
                  v-model="form.pickupTime"
                  :availability="calendar"
                  :quantity="form.quantity"
                  :starts-on="form.startsOn"
                  :ends-on="form.endsOn"
                  :own-pickup-at="rental.pickupAt"
                  :own-return-at="rental.returnAt"
                  :disabled="pending"
                  flexible
                />
              </template>
            </BookingDateRange>
          </div>
          <p class="mt-3 text-sm text-stone-600">
            <template v-if="hourlyBooking">
              Return {{ formatBusinessDateTime(rentalWindow.returnAt) }}
            </template>
            <template v-else>
              Return {{ formatRentalReturnLabel(rentalWindow.endsOn, rentalWindow.pickupTime) }}
            </template>
          </p>
          <p
            v-if="quoteError"
            class="mt-3 text-sm text-red-800"
          >
            {{ quoteError }}
          </p>
        </section>

        <AdminRentalSummary
          v-if="quote"
          :quote="quote"
          show-commission
          :commission-label="rental.hostedListing ? 'Your storefront share' : 'Your commission'"
        />
      </div>

      <div class="space-y-6">
        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h2 class="text-sm font-medium text-stone-900">
            Customer details
          </h2>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <p class="text-sm text-stone-600 sm:col-span-2">
              Account email: {{ clientEmail(rental) || 'No account email' }}
            </p>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">First name</span>
              <UInput
                v-model="form.firstName"
                :disabled="pending"
              />
              <span
                v-if="errors.firstName"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.firstName }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Last name</span>
              <UInput
                v-model="form.lastName"
                :disabled="pending"
              />
              <span
                v-if="errors.lastName"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.lastName }}</span>
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Phone</span>
              <UInput
                v-model="form.phone"
                type="tel"
                :disabled="pending"
              />
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Quantity</span>
              <UInput
                v-model.number="form.quantity"
                type="number"
                min="1"
                max="99"
                :disabled="pending"
              />
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Notes</span>
              <UTextarea
                v-model="form.notes"
                :rows="3"
                :disabled="pending"
              />
            </label>
          </div>
        </section>

        <div class="space-y-3">
          <p class="text-sm text-stone-600">
            Saving updates this booking. The new dates stay held for this equipment.
          </p>
          <UButton
            type="submit"
            class="w-full justify-center sm:w-auto"
            :loading="pending || quoting"
            :disabled="!quote?.canFulfill"
          >
            Save booking
          </UButton>
        </div>
      </div>
    </form>
  </div>
</template>
