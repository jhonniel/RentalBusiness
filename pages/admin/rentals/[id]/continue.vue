<script setup lang="ts">
import type { CatalogProduct } from '~/types/catalog'
import type { PublicAddonOffer } from '~/types/addon'
import type { PublicRental, PublicRentalHistoryEntry, RentalPaymentChange, RentalQuote } from '~/types/rental'
import type { AdminSystemUser } from '~/types/notification'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { fieldErrors } from '~/utils/auth-validation'
import { calendarDateInZone, formatBusinessDateTime } from '~/utils/datetime'
import { continueAdminRentalSchema } from '~/utils/rental-validation'
import { MAX_RENTAL_HOURS, MIN_RENTAL_HOURS, defaultRentalReturnOn, formatRentalReturnLabel, normalizePickupTime, resolveHourlyRentalWindow, resolveRentalWindow } from '~/utils/rental-window'
import { personDisplayName } from '~/utils/person'
import { canModifyAdminRental, canOpenAdminContinue } from '~/utils/waiver-invite'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

const route = useRoute()
const toast = useToast()
const { formatMoney } = useCurrency()
const identifier = computed(() => String(route.params.id))
const today = calendarDateInZone()

const { data: rental, error, refresh } = await useFetch<PublicRental>(
  () => `/api/admin/rentals/${identifier.value}`,
)
const { data: commissioners } = await useFetch<AdminSystemUser[]>('/api/admin/commissioners')
const { data: history, refresh: refreshHistory } = await useFetch<PublicRentalHistoryEntry[]>(
  () => `/api/admin/rentals/${identifier.value}/history`,
)
const productSlug = computed(() => rental.value?.items[0]?.product.slug || '')
const { data: product } = await useFetch<CatalogProduct>(
  () => `/api/products/${productSlug.value}`,
  { immediate: Boolean(productSlug.value), watch: [productSlug] },
)

async function refreshRental() {
  await Promise.all([refresh(), refreshHistory()])
}

async function refreshBalance() {
  await Promise.all([refreshRental(), refreshQuote()])
}

if (error.value?.statusCode === 404) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Rental not found',
  })
}

useSiteMeta({
  title: rental.value ? `Continue ${rental.value.code}` : 'Continue rental',
  path: `/admin/rentals/${identifier.value}/continue`,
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
  commissionerUuid: rental.value?.commissioner?.uuid || '',
})
const errors = ref<Record<string, string>>({})
const formError = ref('')
const quoteError = ref('')
const pending = ref(false)
const quoting = ref(false)
type AdminQuote = RentalQuote & { commissionAmount?: number, paymentChange?: RentalPaymentChange | null }
const quote = ref<AdminQuote | null>(null)
const selectedAddons = ref<Record<string, number>>({})
const seededAddonRental = ref<string | null>(null)

/** Admin arrange mode: hourly stays hourly unless switched to day (one-way). */
const billingMode = ref<'day' | 'hour'>(rental.value?.billingUnit === 'hour' ? 'hour' : 'day')
const wasHourlyBooking = computed(() => rental.value?.billingUnit === 'hour')
const hourlyBooking = computed(() => billingMode.value === 'hour')
const canModify = computed(() => rental.value ? canModifyAdminRental(rental.value) : false)
const canConvertToDay = computed(() => wasHourlyBooking.value && canModify.value)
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
const linkedAddonOffers = computed(() => product.value?.addons ?? [])
const orphanAddonOffers = computed(() => {
  const linked = new Set(linkedAddonOffers.value.map(offer => offer.uuid))
  return (rental.value?.addons ?? [])
    .filter(item => !linked.has(item.addon.uuid))
    .map(item => ({
      uuid: item.addon.uuid,
      name: item.addon.name,
      description: '',
      unitPrice: item.unitPrice,
      // Catalog stock already counts this booking; heldHere is added in addonAvailable.
      available: 0,
      bookable: true,
      imageUrl: item.addon.imageUrl,
    } satisfies PublicAddonOffer))
})
const addonOffers = computed(() => [...linkedAddonOffers.value, ...orphanAddonOffers.value])
const addonSelections = computed(() => Object.entries(selectedAddons.value)
  .filter(([, quantity]) => quantity > 0)
  .map(([uuid, quantity]) => ({ uuid, quantity })))

function addonAvailable(offer: PublicAddonOffer) {
  const heldHere = rental.value?.addons?.find(item => item.addon.uuid === offer.uuid)?.quantity ?? 0
  return offer.available + heldHere
}

function isAddonChecked(uuid: string) {
  return (selectedAddons.value[uuid] ?? 0) > 0
}

function setAddonChecked(uuid: string, checked: boolean, available: number) {
  selectedAddons.value = {
    ...selectedAddons.value,
    [uuid]: checked && available > 0 ? 1 : 0,
  }
}

function seedSelectedAddons() {
  const current = rental.value
  if (!current) {
    return
  }
  const next: Record<string, number> = {}
  for (const offer of addonOffers.value) {
    next[offer.uuid] = 0
  }
  for (const item of current.addons ?? []) {
    next[item.addon.uuid] = item.quantity > 0 ? 1 : 0
  }
  selectedAddons.value = next
  seededAddonRental.value = current.uuid
}

watch(
  () => [rental.value?.uuid, linkedAddonOffers.value.map(offer => offer.uuid).join(',')] as const,
  () => {
    const current = rental.value
    if (!current) {
      return
    }
    if (seededAddonRental.value !== current.uuid) {
      seedSelectedAddons()
      return
    }
    const next = { ...selectedAddons.value }
    for (const offer of addonOffers.value) {
      if (next[offer.uuid] === undefined) {
        next[offer.uuid] = 0
      }
    }
    selectedAddons.value = next
  },
  { immediate: true },
)
const listedCommissioner = computed(() => {
  const uuid = rental.value?.commissioner?.uuid
  return Boolean(uuid && commissioners.value?.some(person => person.uuid === uuid))
})
const canOpen = computed(() => rental.value ? canOpenAdminContinue(rental.value) : false)

watch(rental, (value) => {
  if (!value) {
    return
  }
  billingMode.value = value.billingUnit === 'hour' ? 'hour' : 'day'
  form.startsOn = value.startsOn
  form.endsOn = value.endsOn <= value.startsOn ? defaultRentalReturnOn(value.startsOn) : value.endsOn
  form.pickupTime = normalizePickupTime(value.pickupTime)
  form.quantity = value.items[0]?.quantity || 1
  form.hours = value.billedHours || 1
  form.firstName = value.customer?.firstName || ''
  form.lastName = value.customer?.lastName || ''
  form.phone = value.customer?.phone || ''
  form.notes = value.notes || ''
  form.commissionerUuid = value.commissioner?.uuid || ''
}, { immediate: true })

watch(() => form.startsOn, (value, previous) => {
  if (!value) {
    return
  }
  if (!form.endsOn || form.endsOn <= value || (previous && form.endsOn === defaultRentalReturnOn(previous))) {
    form.endsOn = defaultRentalReturnOn(value)
  }
})

watch(billingMode, (mode, previous) => {
  if (mode === previous) {
    return
  }
  if (mode === 'day' && form.endsOn <= form.startsOn) {
    form.endsOn = defaultRentalReturnOn(form.startsOn)
  }
})

function setBillingMode(mode: 'day' | 'hour') {
  if (!canModify.value) {
    return
  }
  if (mode === 'hour' && !wasHourlyBooking.value) {
    return
  }
  billingMode.value = mode
}

async function refreshQuote() {
  if (!productSlug.value || !form.startsOn) {
    return
  }
  if (!hourlyBooking.value && !form.endsOn) {
    return
  }

  quoting.value = true
  quoteError.value = ''
  try {
    const window = rentalWindow.value
    quote.value = await $fetch<AdminQuote>('/api/admin/rentals/quote', {
      method: 'POST',
      body: {
        productSlug: productSlug.value,
        startsOn: form.startsOn,
        endsOn: window.endsOn,
        pickupTime: form.pickupTime,
        quantity: form.quantity,
        ...(hourlyBooking.value ? { hours: form.hours } : {}),
        addons: addonSelections.value,
        exceptRentalUuid: rental.value?.uuid,
        ...(form.commissionerUuid ? { commissionerUuid: form.commissionerUuid } : {}),
      },
    })
  }
  catch (error) {
    quote.value = null
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    quoteError.value = payload?.message || 'We could not price those dates.'
  }
  finally {
    quoting.value = false
  }
}

watchDebounced(
  () => [form.startsOn, form.endsOn, form.pickupTime, form.quantity, form.hours, form.commissionerUuid, productSlug.value, rental.value?.uuid, billingMode.value, addonSelections.value],
  () => {
    void refreshQuote()
  },
  { debounce: 300, immediate: true },
)

async function onSubmit() {
  if (!rental.value) {
    return false
  }

  formError.value = ''
  errors.value = {}
  const convertingToDay = wasHourlyBooking.value && billingMode.value === 'day'
  const parsed = continueAdminRentalSchema.safeParse({
    ...form,
    endsOn: hourlyBooking.value ? rentalWindow.value.endsOn : form.endsOn,
    hours: hourlyBooking.value ? form.hours : undefined,
    billingUnit: convertingToDay ? 'day' : (hourlyBooking.value ? 'hour' : undefined),
    addons: addonSelections.value,
  })
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    formError.value = parsed.error.issues[0]?.message || 'Please check the submitted information.'
    return false
  }

  pending.value = true
  try {
    const saved = await $fetch<{ paymentChange?: RentalPaymentChange | null }>(`/api/admin/rentals/${rental.value.uuid}/continue`, {
      method: 'PATCH',
      body: parsed.data,
    })
    const payment = saved.paymentChange
    toast.add({
      title: convertingToDay
        ? 'Switched to daily billing'
        : rental.value.waiver && rental.value.status === 'draft'
          ? 'Rental booked'
          : rental.value.status === 'draft'
            ? 'Rental details saved'
            : 'Booking updated',
      description: payment?.balanceDue
        ? `Balance of ${formatMoney(payment.balanceDue)} stays unpaid until you mark it paid.`
        : payment?.refundDue
          ? `${formatMoney(payment.refundDue)} stays to refund until you mark it refunded.`
          : undefined,
      color: 'success',
    })
    seededAddonRental.value = null
    await refreshRental()
    return true
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save those rental details.'
    return false
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <UButton
      :to="`/admin/rentals/${identifier}`"
      color="neutral"
      variant="ghost"
      class="-ml-2"
    >
      Back to rental
    </UButton>

    <div>
      <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
        {{ rental?.code || 'Rental' }}
      </p>
      <h2 class="mt-2 text-2xl font-medium text-stone-900">
        Continue rental form
      </h2>
      <p class="mt-1 text-sm text-stone-600">
        Finish the customer details and send the waiver link. After the waiver is signed, saving books the rental. A confirmed booking can still be changed here, including add-ons; paid bookings show a balance due or amount to refund when the total changes.
      </p>
    </div>

    <AdminNotice
      v-if="error?.statusCode === 503"
      title="Rentals are not connected"
      description="Add live Supabase credentials to continue this request."
    />

    <AdminNotice
      v-else-if="rental && !canOpen"
      title="This rental cannot be continued"
      description="Only open rentals can be finished or unsigned so the customer can agree and sign again."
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
          <h3 class="text-sm font-medium text-stone-900">
            Equipment
          </h3>
          <p class="mt-2 inline-flex items-center gap-2 text-sm text-stone-700">
            <span>{{ rental.items[0]?.product.name || 'No equipment' }}</span>
            <RentalSaleBadge v-if="rental.items.some(item => item.bookedOnSale)" />
          </p>
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h3 class="text-sm font-medium text-stone-900">
            Pickup and return
          </h3>
          <p class="mt-2 text-sm text-stone-600">
            <template v-if="wasHourlyBooking">
              Arrange this hourly booking’s pickup and hours, or switch it to daily billing if the customer asks. Daily bookings cannot be switched back to hourly — use an hourly extension instead.
            </template>
            <template v-else>
              You can change the pickup date, return date, and pickup time, including past dates. Return stays at the same clock on the return date. Hourly extensions are available on the rental detail page.
            </template>
          </p>

          <div
            v-if="canConvertToDay"
            class="mt-4 flex flex-wrap gap-2"
          >
            <UButton
              size="sm"
              :color="billingMode === 'hour' ? 'primary' : 'neutral'"
              :variant="billingMode === 'hour' ? 'solid' : 'outline'"
              :disabled="pending || !canModify"
              @click="setBillingMode('hour')"
            >
              Hourly
            </UButton>
            <UButton
              size="sm"
              :color="billingMode === 'day' ? 'primary' : 'neutral'"
              :variant="billingMode === 'day' ? 'solid' : 'outline'"
              :disabled="pending || !canModify"
              @click="setBillingMode('day')"
            >
              Switch to daily
            </UButton>
          </div>
          <p
            v-if="wasHourlyBooking && billingMode === 'day'"
            class="mt-2 text-xs text-amber-800"
          >
            Saving reprices this booking at the daily rate and clears hourly billing. Cancel any active extensions first.
          </p>

          <div
            v-if="hourlyBooking"
            class="mt-4 grid gap-3 sm:grid-cols-2"
          >
            <BookingDateField
              v-model="form.startsOn"
              label="Pickup date"
              :product-slug="productSlug || undefined"
              :quantity="form.quantity"
              :disabled="pending || !canModify"
              flexible
              allow-past
            />
            <BookingPickupTime
              v-model="form.pickupTime"
              :product-slug="productSlug || undefined"
              :starts-on="form.startsOn"
              :ends-on="rentalWindow.endsOn"
              :hours="form.hours"
              :own-pickup-at="rental.pickupAt"
              :own-return-at="rental.returnAt"
              :disabled="pending || !canModify"
              flexible
            />
            <label class="block text-sm sm:col-span-2 sm:max-w-xs">
              <span class="mb-1.5 block text-stone-700">Hours</span>
              <UInput
                v-model.number="form.hours"
                type="number"
                :min="MIN_RENTAL_HOURS"
                :max="MAX_RENTAL_HOURS"
                step="1"
                :disabled="pending || !canModify"
              />
              <span class="mt-1 block text-xs text-stone-500">
                From {{ MIN_RENTAL_HOURS }} to {{ MAX_RENTAL_HOURS }} hours. Return is pickup plus these hours.
              </span>
            </label>
          </div>
          <div
            v-else
            class="mt-4 grid gap-3 sm:grid-cols-2"
          >
            <BookingDateRange
              v-model:starts-on="form.startsOn"
              v-model:ends-on="form.endsOn"
              :product-slug="productSlug || undefined"
              :quantity="form.quantity"
              :disabled="pending || !canModify"
              flexible
              allow-past
            >
              <template #between>
                <BookingPickupTime
                  v-model="form.pickupTime"
                  :product-slug="productSlug || undefined"
                  :starts-on="form.startsOn"
                  :ends-on="form.endsOn"
                  :own-pickup-at="rental.pickupAt"
                  :own-return-at="rental.returnAt"
                  :disabled="pending || !canModify"
                  flexible
                />
              </template>
            </BookingDateRange>
          </div>
          <p class="mt-3 text-sm text-stone-600">
            <template v-if="hourlyBooking">Return {{ formatBusinessDateTime(rentalWindow.returnAt) }}</template>
            <template v-else>Return {{ formatRentalReturnLabel(rentalWindow.endsOn, rentalWindow.pickupTime) }}</template>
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
          :show-commission="Boolean(form.commissionerUuid)"
        />

        <AdminRentalBalance
          v-if="rental"
          :rental="rental"
          @changed="refreshBalance"
        />

        <AdminRentalHistory
          v-if="history"
          :entries="history"
        />
      </div>

      <div class="space-y-6">
        <section
          v-if="addonOffers.length"
          class="rounded-xl border border-stone-200 bg-white p-5"
        >
          <h3 class="text-sm font-medium text-stone-900">
            Add-ons
          </h3>
          <p class="mt-2 text-sm text-stone-600">
            Add or remove add-ons on this booking. The quote and payment balance update when you save.
          </p>
          <ul class="mt-4 space-y-3">
            <li
              v-for="addon in addonOffers"
              :key="addon.uuid"
            >
              <label class="flex cursor-pointer items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  class="mt-1 size-4 rounded border-stone-300 text-lumen-700 focus:ring-lumen-600"
                  :checked="isAddonChecked(addon.uuid)"
                  :disabled="pending || !canModify || (!isAddonChecked(addon.uuid) && addonAvailable(addon) < 1)"
                  @change="setAddonChecked(addon.uuid, ($event.target as HTMLInputElement).checked, addonAvailable(addon))"
                >
                <span class="flex min-w-0 items-start gap-2">
                  <AddonImageThumb
                    :name="addon.name"
                    :image-url="addon.imageUrl"
                  />
                  <span class="min-w-0">
                    <span class="font-medium text-stone-900">{{ addon.name }}</span>
                    <span class="mt-0.5 block text-xs text-stone-500">
                      <template v-if="addon.unitPrice > 0">{{ formatMoney(addon.unitPrice) }} flat</template>
                      <template v-else>No charge</template>
                      <template v-if="!addon.bookable || addonAvailable(addon) < 1">
                        <template v-if="addon.unitPrice > 0"> · </template>
                        {{ isAddonChecked(addon.uuid) ? 'On this booking' : 'Not available' }}
                      </template>
                    </span>
                  </span>
                </span>
              </label>
            </li>
          </ul>
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5">
          <h3 class="text-sm font-medium text-stone-900">
            Customer details
          </h3>
          <div class="mt-4 grid gap-4 sm:grid-cols-2">
            <p class="text-sm text-stone-600 sm:col-span-2">
              Account email: {{ rental.customer?.email || 'Not on file' }}
            </p>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">First name</span>
              <UInput
                v-model="form.firstName"
                :disabled="pending || !canModify"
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
                :disabled="pending || !canModify"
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
                :disabled="pending || !canModify"
              />
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Commissioner</span>
              <select
                v-model="form.commissionerUuid"
                class="h-10 w-full rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800"
                :disabled="pending || !canModify"
              >
                <option value="">
                  No commissioner
                </option>
                <option
                  v-if="rental.commissioner && !listedCommissioner"
                  :value="rental.commissioner.uuid"
                >
                  {{ personDisplayName(rental.commissioner) }}
                </option>
                <option
                  v-for="person in commissioners"
                  :key="person.uuid"
                  :value="person.uuid"
                >
                  {{ personDisplayName(person) }}
                </option>
              </select>
              <span
                v-if="errors.commissionerUuid"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.commissionerUuid }}</span>
              <span class="mt-1 block text-xs text-stone-500">
                Assigning a commissioner records their commission for this booking.
              </span>
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-stone-700">Notes</span>
              <UTextarea
                v-model="form.notes"
                :rows="3"
                :disabled="pending || !canModify"
              />
            </label>
          </div>
        </section>

        <AdminIdentityUpload
          :rental="rental"
          @uploaded="refreshRental"
        />

        <AdminWaiverSign
          :rental="rental"
          :disabled="pending"
          @signed="refreshRental"
          @reset="refreshRental"
        />

        <div
          v-if="canModify"
          class="space-y-3"
        >
          <p class="text-sm text-stone-600">
            {{ rental.status !== 'draft'
              ? 'Saving updates this booking. The new dates stay held for this equipment.'
              : rental.waiver
                ? 'Saving books this rental and holds these dates for this equipment.'
                : 'After the waiver is signed, saving books this rental and holds these dates.' }}
          </p>
          <UButton
            type="submit"
            class="w-full justify-center sm:w-auto"
            :loading="pending || quoting"
            :disabled="!quote?.canFulfill"
          >
            Save rental details
          </UButton>
        </div>
      </div>
    </form>
  </div>
</template>
