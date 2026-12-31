<script setup lang="ts">
import type { AvailabilityCalendar } from '~/types/availability'
import type { PublicAddonOffer } from '~/types/addon'
import { bookableAddonOffers, groupAddonQuoteLines } from '~/utils/addon'
import type { RentalQuote } from '~/types/rental'
import { fieldErrors } from '~/utils/auth-validation'
import { calendarDateInZone, formatBusinessDateTime } from '~/utils/datetime'
import { hourlyDiscountNote } from '~/utils/pricing'
import { createCommissionerRentalSchema } from '~/utils/rental-validation'
import { DEFAULT_PICKUP_TIME, MAX_RENTAL_HOURS, MIN_RENTAL_HOURS, defaultRentalReturnOn, formatRentalReturnLabel, resolveHourlyRentalWindow, resolveRentalWindow } from '~/utils/rental-window'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'New booking',
  path: '/commissioner/bookings/new',
})

type CustomerOption = {
  uuid: string
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
}

type EquipmentOption = {
  uuid: string
  slug: string
  name: string
  sku: string
  dailyPrice: number
  saleActive: boolean
  effectiveDailyPrice: number
  hourlyEnabled: boolean
  hourlyPrice: number | null
  hourlySaleActive: boolean
  effectiveHourlyPrice: number | null
  hourlyDiscount: 'none' | 'per_hour' | 'hours'
  hourlyLess: number
  hourlyLessHours: number
  hourlyLessMinHours: number
  commissionPerDay: number
  hosted?: boolean
  listedDailyPrice?: number | null
}

type CommissionerQuote = RentalQuote & {
  commissionPerDay: number
  commissionAmount: number
}

const today = calendarDateInZone()
const toast = useToast()
const { formatMoney } = useCurrency()
const { authHeaders } = useAuth()
const commissionerHeaders = computed(() => authHeaders() ?? {})
const clientMode = ref<'existing' | 'new'>('existing')
const customerSearchInput = ref('')
const customerSearch = refDebounced(customerSearchInput, 300)
const productSearchInput = ref('')
const productSearch = refDebounced(productSearchInput, 300)
const selectedCustomer = ref<CustomerOption | null>(null)
const selectedProduct = ref<(Pick<EquipmentOption, 'uuid' | 'slug' | 'name' | 'dailyPrice' | 'hourlyEnabled' | 'hourlyPrice' | 'hourlyDiscount' | 'hourlyLess' | 'hourlyLessHours' | 'hourlyLessMinHours' | 'commissionPerDay' | 'hosted' | 'listedDailyPrice'> & { originalHourlyPrice?: number | null, originalDailyPrice?: number | null }) | null>(null)
const billing = ref<'day' | 'hour'>('day')
const form = reactive({
  startsOn: today,
  endsOn: defaultRentalReturnOn(today),
  pickupTime: DEFAULT_PICKUP_TIME,
  quantity: 1,
  hours: 1,
  firstName: '',
  lastName: '',
  phone: '',
  email: '',
  notes: '',
})
const voucherCode = ref('')
const errors = ref<Record<string, string>>({})
const formError = ref('')
const pending = ref(false)
const created = ref<{ uuid: string, code: string, waiverUrl: string | null, commissionAmount: number } | null>(null)
const quoting = ref(false)
const quote = ref<CommissionerQuote | null>(null)
const quoteError = ref('')
const addonOffers = ref<PublicAddonOffer[]>([])
const selectedAddons = ref<Record<string, number>>({})
const complimentaryAddons = ref<Record<string, boolean>>({})
const calendar = ref<AvailabilityCalendar | null>(null)
const calendarFetch = useRequestFetch()
const addonSelections = computed(() => Object.entries(selectedAddons.value)
  .filter(([, quantity]) => quantity > 0)
  .map(([uuid, quantity]) => ({ uuid, quantity })))

const customerQuery = computed(() => ({
  search: customerSearch.value || undefined,
}))

const { data: customers, pending: customersPending, execute: loadCustomers } = await useFetch<{ items: CustomerOption[] }>('/api/commissioner/customers', {
  query: customerQuery,
  headers: commissionerHeaders,
  immediate: false,
  watch: false,
})

watch(customerSearch, (value) => {
  if (value.trim()) {
    loadCustomers()
  }
})

const { data: equipment, error: equipmentError } = await useFetch<{ items: EquipmentOption[] }>('/api/commissioner/products', {
  headers: commissionerHeaders,
})

const products = computed(() => {
  const term = productSearch.value.trim().toLowerCase()
  const items: EquipmentOption[] = equipment.value?.items ?? []
  if (!term) {
    return []
  }
  return items.filter(item => item.name.toLowerCase().includes(term) || item.sku.toLowerCase().includes(term))
})

const unavailable = computed(() => equipmentError.value?.statusCode === 503)
const hourlyBooking = computed(() => billing.value === 'hour' && Boolean(selectedProduct.value?.hourlyEnabled))
const discountNote = computed(() => hourlyBooking.value && selectedProduct.value
  ? hourlyDiscountNote(selectedProduct.value, formatMoney)
  : '')
const activeRateLabel = computed(() => {
  const product = selectedProduct.value
  if (!product) {
    return ''
  }
  if (product.hosted) {
    return `${formatMoney(product.listedDailyPrice || 0)} per day`
  }
  if (!product.hourlyEnabled) {
    return ''
  }
  if (hourlyBooking.value) {
    return product.hourlyPrice ? `${formatMoney(product.hourlyPrice)} per hour` : ''
  }
  return `${formatMoney(product.dailyPrice)} per day`
})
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

watch(() => form.startsOn, (value, previous) => {
  if (!value) {
    return
  }
  if (!form.endsOn || form.endsOn <= value || (previous && form.endsOn === defaultRentalReturnOn(previous))) {
    form.endsOn = defaultRentalReturnOn(value)
  }
})

watch(clientMode, (mode) => {
  if (mode === 'new') {
    selectedCustomer.value = null
  }
})

watch(() => [selectedProduct.value?.uuid, form.quantity] as const, async ([productUuid, quantity]) => {
  calendar.value = null
  if (!productUuid) {
    return
  }
  try {
    calendar.value = await calendarFetch<AvailabilityCalendar>('/api/commissioner/availability/calendar', {
      query: { productUuid, quantity },
      headers: commissionerHeaders.value,
    })
  }
  catch {
    calendar.value = null
  }
}, { immediate: true })

function chooseCustomer(customer: CustomerOption) {
  selectedCustomer.value = customer
  form.firstName = customer.firstName
  form.lastName = customer.lastName
  form.phone = customer.phone || ''
  form.email = customer.email || ''
  customerSearchInput.value = ''
}

function clearCustomer() {
  selectedCustomer.value = null
  form.firstName = ''
  form.lastName = ''
  form.phone = ''
  form.email = ''
}

function clearProduct() {
  selectedProduct.value = null
  addonOffers.value = []
  selectedAddons.value = {}
  complimentaryAddons.value = {}
  calendar.value = null
}

function listedDailyPrice(product: EquipmentOption) {
  if (product.hosted) {
    return Number(product.listedDailyPrice ?? 0)
  }
  return product.saleActive ? product.effectiveDailyPrice : product.dailyPrice
}

async function chooseProduct(product: EquipmentOption) {
  selectedProduct.value = {
    uuid: product.uuid,
    slug: product.slug,
    name: product.name,
    dailyPrice: listedDailyPrice(product),
    originalDailyPrice: product.hosted ? null : (product.saleActive ? product.dailyPrice : null),
    hourlyEnabled: product.hourlyEnabled,
    hourlyPrice: product.hourlySaleActive && product.effectiveHourlyPrice !== null ? product.effectiveHourlyPrice : product.hourlyPrice,
    originalHourlyPrice: product.hourlySaleActive ? product.hourlyPrice : null,
    hourlyDiscount: product.hourlyDiscount,
    hourlyLess: product.hourlyLess,
    hourlyLessHours: product.hourlyLessHours,
    hourlyLessMinHours: product.hourlyLessMinHours,
    commissionPerDay: product.commissionPerDay,
    hosted: product.hosted,
    listedDailyPrice: product.listedDailyPrice,
  }
  billing.value = 'day'
  productSearchInput.value = ''
  selectedAddons.value = {}
  complimentaryAddons.value = {}
  addonOffers.value = []
  try {
    const detail = await $fetch<EquipmentOption & { addons?: PublicAddonOffer[] }>(`/api/commissioner/products/${product.uuid}`, {
      headers: commissionerHeaders.value,
    })
    addonOffers.value = bookableAddonOffers(detail.addons ?? [])
    const next: Record<string, number> = {}
    const nextFree: Record<string, boolean> = {}
    for (const offer of addonOffers.value) {
      next[offer.uuid] = 0
      nextFree[offer.uuid] = false
    }
    selectedAddons.value = next
    complimentaryAddons.value = nextFree
  }
  catch {
    addonOffers.value = []
  }
}

async function refreshQuote() {
  if (!selectedProduct.value) {
    quote.value = null
    return
  }

  quoting.value = true
  quoteError.value = ''
  try {
    quote.value = await $fetch<CommissionerQuote>('/api/commissioner/rentals/quote', {
      method: 'POST',
      headers: commissionerHeaders.value,
      body: {
        productUuid: selectedProduct.value.uuid,
        startsOn: form.startsOn,
        endsOn: rentalWindow.value.endsOn || form.endsOn,
        pickupTime: form.pickupTime,
        quantity: form.quantity,
        ...(hourlyBooking.value ? { hours: form.hours } : {}),
        addons: addonSelections.value,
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

watch(
  () => [selectedProduct.value?.uuid, form.startsOn, form.endsOn, form.pickupTime, form.quantity, form.hours, billing.value, JSON.stringify(addonSelections.value)].join('|'),
  () => {
    refreshQuote()
  },
)

function requestErrorMessage(error: unknown, fallback: string) {
  const payload = typeof error === 'object' && error && 'data' in error
    ? (error as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

async function copyWaiverLink() {
  if (!created.value?.waiverUrl) {
    return
  }
  await navigator.clipboard.writeText(created.value.waiverUrl)
  toast.add({ title: 'Waiver link copied', color: 'success' })
}

async function onSubmit() {
  formError.value = ''
  const parsed = createCommissionerRentalSchema.safeParse({
    productUuid: selectedProduct.value?.uuid,
    startsOn: form.startsOn,
    endsOn: rentalWindow.value.endsOn || form.endsOn,
    pickupTime: form.pickupTime,
    quantity: form.quantity,
    hours: hourlyBooking.value ? form.hours : undefined,
    addons: addonSelections.value,
    notes: form.notes,
    customerUuid: clientMode.value === 'existing' ? selectedCustomer.value?.uuid : undefined,
    firstName: form.firstName,
    lastName: form.lastName,
    phone: form.phone,
    email: clientMode.value === 'new' ? form.email : undefined,
  })

  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    return
  }

  errors.value = {}
  pending.value = true
  try {
    const rental = await $fetch<{
      uuid: string
      code: string
      waiverUrl: string | null
      commissionAmount?: number
    }>('/api/commissioner/rentals', {
      method: 'POST',
      headers: commissionerHeaders.value,
      body: parsed.data,
    })
    const code = voucherCode.value.trim()
    if (code) {
      try {
        await $fetch(`/api/commissioner/rentals/${rental.uuid}/voucher`, {
          method: 'POST',
          headers: commissionerHeaders.value,
          body: { code },
        })
      }
      catch (error) {
        toast.add({
          title: requestErrorMessage(error, 'The booking was saved, but the voucher could not be applied. You can add it on the booking page.'),
          color: 'error',
        })
      }
    }
    created.value = {
      uuid: rental.uuid,
      code: rental.code,
      waiverUrl: rental.waiverUrl,
      commissionAmount: rental.commissionAmount || quote.value?.commissionAmount || 0,
    }
    toast.add({ title: 'Booking created', color: 'success' })
  }
  catch (error) {
    formError.value = requestErrorMessage(error, 'We could not create that booking.')
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="mx-auto w-full max-w-6xl space-y-6">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <NuxtLink
          to="/commissioner/bookings"
          class="inline-flex items-center text-sm text-stone-500 hover:text-stone-800 max-sm:min-h-11"
        >
          Bookings
        </NuxtLink>
        <h2 class="mt-2 text-2xl font-medium tracking-tight text-stone-900">
          New booking
        </h2>
        <p class="mt-1 max-w-xl text-sm leading-6 text-stone-600">
          Choose assigned equipment or equipment you requested from another commissioner, then set the dates. Name, email, and phone can wait. A waiver link is created for the client to finish and sign.
        </p>
      </div>
    </div>

    <AdminNotice
      v-if="unavailable"
      title="Bookings are not connected"
      description="Add live Supabase credentials to create a booking."
    />

    <section
      v-else-if="created"
      class="max-w-xl rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
    >
      <h3 class="text-lg font-medium text-stone-900">
        Waiver link
      </h3>
      <p class="mt-2 text-sm leading-6 text-stone-600">
        Send this link to the client. They can change the dates, fill any missing name, email, or phone, photograph their ID, then sign the waiver.
      </p>
      <p class="mt-2 text-sm text-stone-700">
        Your commission on this booking is {{ formatMoney(created.commissionAmount) }}.
      </p>
      <p
        v-if="created.waiverUrl"
        class="mt-4 break-all rounded-lg bg-stone-50 px-3 py-3 text-sm text-stone-800"
      >
        {{ created.waiverUrl }}
      </p>
      <div class="mt-4 flex flex-wrap gap-2">
        <UButton
          v-if="created.waiverUrl"
          type="button"
          @click="copyWaiverLink"
        >
          Copy link
        </UButton>
        <UButton
          :to="`/commissioner/bookings/${created.code}`"
          color="neutral"
          variant="outline"
        >
          Open booking
        </UButton>
      </div>
    </section>

    <form
      v-else
      class="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,36rem)_22rem]"
      method="post"
      @submit.prevent="onSubmit"
    >
      <div class="space-y-5">
        <AuthAlert
          v-if="formError"
          :description="formError"
        />

        <section class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div class="flex items-baseline justify-between gap-3">
            <h3 class="text-sm font-medium text-stone-900">
              Client
            </h3>
            <p class="text-xs text-stone-400">
              Step 1
            </p>
          </div>

          <p class="mt-3 text-sm text-stone-500">
            Optional. Leave these blank and the client fills them on the waiver link.
          </p>
          <div class="mt-4 grid grid-cols-2 gap-1 rounded-lg bg-stone-100 p-1">
            <button
              type="button"
              class="min-w-0 rounded-md px-2 py-2 text-sm leading-tight font-medium"
              :class="clientMode === 'existing' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'"
              @click="clientMode = 'existing'"
            >
              Existing client
            </button>
            <button
              type="button"
              class="min-w-0 rounded-md px-2 py-2 text-sm leading-tight font-medium"
              :class="clientMode === 'new' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'"
              @click="clientMode = 'new'"
            >
              New client
            </button>
          </div>

          <div
            v-if="clientMode === 'existing'"
            class="mt-4 space-y-3"
          >
            <div
              v-if="selectedCustomer"
              class="flex items-center justify-between gap-3 rounded-lg border border-lumen-200 bg-lumen-50 px-3 py-3"
            >
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-stone-900">
                  {{ selectedCustomer.firstName }} {{ selectedCustomer.lastName }}
                </p>
                <p class="truncate text-xs text-stone-600">
                  {{ selectedCustomer.email || selectedCustomer.phone || 'No email on file' }}
                </p>
              </div>
              <button
                type="button"
                class="shrink-0 text-xs font-medium text-lumen-800"
                @click="clearCustomer"
              >
                Change
              </button>
            </div>

            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Find a client</span>
              <input
                v-model="customerSearchInput"
                class="h-10 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-stone-400"
                placeholder="Search by name"
                :disabled="pending"
              >
            </label>
            <p
              v-if="customerSearchInput.trim() && customerSearchInput.trim() !== customerSearch"
              class="text-sm text-stone-500"
            >
              Searching…
            </p>
            <p
              v-else-if="customerSearch && !customersPending && !customers?.items?.length"
              class="text-sm text-stone-500"
            >
              No clients match that search.
            </p>
            <ul
              v-if="customerSearchInput.trim() && customerSearch && customers?.items?.length"
              class="max-h-52 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200"
            >
              <li
                v-for="customer in customers.items"
                :key="customer.uuid"
              >
                <button
                  type="button"
                  class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-stone-50"
                  :class="selectedCustomer?.uuid === customer.uuid ? 'bg-lumen-50' : ''"
                  @click="chooseCustomer(customer)"
                >
                  <span class="min-w-0 truncate font-medium text-stone-900">{{ customer.firstName }} {{ customer.lastName }}</span>
                  <span class="shrink-0 truncate text-xs text-stone-500">{{ customer.email || customer.phone || 'No email' }}</span>
                </button>
              </li>
            </ul>
          </div>

          <div class="mt-4 grid max-w-xl gap-4 sm:grid-cols-2">
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">First name</span>
              <UInput
                v-model="form.firstName"
                class="w-full"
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
                class="w-full"
                :disabled="pending"
              />
              <span
                v-if="errors.lastName"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.lastName }}</span>
            </label>
            <label
              v-if="clientMode === 'new'"
              class="block text-sm"
            >
              <span class="mb-1.5 block text-stone-700">Email</span>
              <UInput
                v-model="form.email"
                class="w-full"
                type="email"
                placeholder="client@email.com"
                :disabled="pending"
              />
              <span
                v-if="errors.email"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.email }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Phone number</span>
              <UInput
                v-model="form.phone"
                class="w-full"
                type="tel"
                placeholder="09…"
                :disabled="pending"
              />
            </label>
          </div>
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div class="flex items-baseline justify-between gap-3">
            <h3 class="text-sm font-medium text-stone-900">
              Equipment
            </h3>
            <p class="text-xs text-stone-400">
              Step 2
            </p>
          </div>
          <div
            v-if="selectedProduct"
            class="mt-4 flex items-center justify-between gap-3 rounded-lg border border-lumen-200 bg-lumen-50 px-3 py-3"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-stone-900">
                {{ selectedProduct.name }}
              </p>
              <p
                v-if="selectedProduct.hosted"
                class="text-xs text-stone-600"
              >
                Your storefront price {{ formatMoney(selectedProduct.listedDailyPrice || 0) }} per day.
              </p>
              <p
                v-else-if="selectedProduct.hourlyEnabled"
                class="text-xs text-stone-600"
              >
                This equipment can be booked by the hour.
              </p>
              <p
                v-else
                class="text-xs text-stone-600"
              >
                Commission {{ formatMoney(selectedProduct.commissionPerDay) }} per day for each unit.
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 text-xs font-medium text-lumen-800"
              @click="clearProduct"
            >
              Change
            </button>
          </div>
          <label class="mt-4 block text-sm">
            <span class="mb-1.5 block text-stone-700">Find equipment</span>
            <input
              v-model="productSearchInput"
              class="h-10 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-900 outline-none focus:border-stone-400"
              placeholder="Search by name"
              :disabled="pending"
            >
          </label>
          <p
            v-if="errors.productUuid"
            class="mt-2 text-xs text-red-700"
          >
            {{ errors.productUuid }}
          </p>
          <p
            v-if="productSearchInput.trim() && productSearchInput.trim() !== productSearch"
            class="mt-3 text-sm text-stone-500"
          >
            Searching…
          </p>
          <p
            v-else-if="productSearch && !products.length"
            class="mt-3 text-sm text-stone-500"
          >
            {{ equipment?.items?.length
              ? 'No equipment matches that search.'
              : 'No assigned or requested equipment is available to book.' }}
          </p>
          <ul
            v-if="productSearchInput.trim() && productSearch && products.length"
            class="mt-3 max-h-52 divide-y divide-stone-100 overflow-y-auto rounded-lg border border-stone-200"
          >
            <li
              v-for="product in products"
              :key="product.uuid"
            >
              <button
                type="button"
                class="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-left text-sm hover:bg-stone-50 max-sm:min-h-11"
                :class="selectedProduct?.uuid === product.uuid ? 'bg-lumen-50' : ''"
                @click="chooseProduct(product)"
              >
                <span class="min-w-0 flex-1 truncate font-medium text-stone-900">{{ product.name }}</span>
                <span class="shrink-0 text-xs text-stone-500 tabular-nums">
                  <span
                    v-if="!product.hosted && product.saleActive"
                    class="mr-1 line-through"
                  >{{ formatMoney(product.dailyPrice) }}</span>
                  {{ formatMoney(listedDailyPrice(product)) }}/day
                </span>
                <span
                  v-if="product.hourlyEnabled && product.hourlyPrice !== null"
                  class="shrink-0 text-xs text-stone-500 tabular-nums"
                >
                  <span
                    v-if="product.hourlySaleActive && product.effectiveHourlyPrice !== null"
                    class="mr-1 line-through"
                  >{{ formatMoney(product.hourlyPrice) }}</span>
                  {{ formatMoney(product.hourlySaleActive && product.effectiveHourlyPrice !== null ? product.effectiveHourlyPrice : product.hourlyPrice) }}/hour
                </span>
                <span
                  v-if="product.hourlyEnabled"
                  class="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600"
                >Hourly</span>
              </button>
            </li>
          </ul>
        </section>

        <section
          v-if="addonOffers.length"
          class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm"
        >
          <h3 class="text-sm font-medium text-stone-900">
            Add-ons
          </h3>
          <p class="mt-2 text-sm text-stone-600">
            Optional extras for this kit.
          </p>
          <AdminBookingAddonList
            v-model:selected="selectedAddons"
            v-model:complimentary="complimentaryAddons"
            :offers="addonOffers"
            :allow-complimentary="false"
            :disabled="pending"
          />
        </section>

        <section class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <div class="flex items-baseline justify-between gap-3">
            <h3 class="text-sm font-medium text-stone-900">
              Schedule
            </h3>
            <p class="text-xs text-stone-400">
              Step 3
            </p>
          </div>
          <p
            v-if="!selectedProduct"
            class="mt-3 text-sm text-stone-500"
          >
            Choose assigned equipment, or equipment you requested from another commissioner, then set the pickup and return.
          </p>
          <BillingUnitSwitch
            v-if="selectedProduct?.hourlyEnabled && !selectedProduct.hosted"
            v-model="billing"
            tone="admin"
            class="mt-4"
          />
          <p
            v-if="selectedProduct && (selectedProduct.hourlyEnabled || selectedProduct.hosted)"
            class="mt-3 min-h-6 text-sm font-medium text-stone-800"
          >
            <span
              v-if="activeRateLabel"
              class="inline-block tabular-nums"
            >
              <span
                v-if="hourlyBooking && selectedProduct?.originalHourlyPrice != null"
                class="mr-1 font-normal text-stone-400 line-through"
              >{{ formatMoney(selectedProduct.originalHourlyPrice) }}</span>
              <span
                v-else-if="!hourlyBooking && selectedProduct?.originalDailyPrice != null"
                class="mr-1 font-normal text-stone-400 line-through"
              >{{ formatMoney(selectedProduct.originalDailyPrice) }}</span>
              {{ activeRateLabel }}
            </span>
          </p>
          <div class="relative">
            <div
              v-if="hourlyBooking"
              class="mt-4 grid gap-4"
            >
              <BookingDateField
                v-model="form.startsOn"
                label="Pickup date"
                :availability="calendar"
                :quantity="form.quantity"
                :disabled="pending || !selectedProduct"
              />
              <BookingPickupTime
                v-model="form.pickupTime"
                :availability="calendar"
                :quantity="form.quantity"
                :starts-on="form.startsOn"
                :ends-on="rentalWindow.endsOn"
                :hours="form.hours"
                :disabled="pending || !selectedProduct"
              />
              <label class="block text-sm sm:col-span-2">
                <span class="mb-1.5 block text-stone-700">Hours</span>
                <UInput
                  v-model.number="form.hours"
                  class="w-full"
                  type="number"
                  inputmode="numeric"
                  size="lg"
                  :min="MIN_RENTAL_HOURS"
                  :max="MAX_RENTAL_HOURS"
                  step="1"
                  :disabled="pending"
                />
                <span class="mt-1 block text-xs leading-5 text-stone-500">
                  From 1 to 24 hours. The total is calculated from the hourly rate.
                  <template v-if="discountNote">
                    {{ discountNote }}
                  </template>
                </span>
              </label>
              <label class="block text-sm sm:col-span-2 sm:max-w-xs">
                <span class="mb-1.5 block text-stone-700">Quantity</span>
                <UInput
                  v-model.number="form.quantity"
                  class="w-full"
                  type="number"
                  min="1"
                  max="99"
                  :disabled="pending"
                />
              </label>
            </div>
            <div
              v-else
              class="mt-4 grid gap-4"
            >
              <BookingDateRange
                v-model:starts-on="form.startsOn"
                v-model:ends-on="form.endsOn"
                :availability="calendar"
                :quantity="form.quantity"
                :disabled="pending || !selectedProduct"
              >
                <template #between>
                  <BookingPickupTime
                    v-model="form.pickupTime"
                    :availability="calendar"
                    :quantity="form.quantity"
                    :starts-on="form.startsOn"
                    :ends-on="form.endsOn"
                    :disabled="pending || !selectedProduct"
                  />
                </template>
              </BookingDateRange>
              <label class="block text-sm">
                <span class="mb-1.5 block text-stone-700">Quantity</span>
                <UInput
                  v-model.number="form.quantity"
                  class="w-full"
                  type="number"
                  min="1"
                  max="99"
                  :disabled="pending"
                />
              </label>
            </div>
          </div>
          <p class="mt-4 rounded-lg bg-stone-50 px-3 py-2 text-sm leading-6 text-stone-700">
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

        <section class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <label class="block text-sm">
            <span class="mb-1.5 block font-medium text-stone-900">Notes</span>
            <UTextarea
              v-model="form.notes"
              class="w-full max-w-xl"
              :rows="3"
              placeholder="Pickup instructions or anything the shop should remember"
              :disabled="pending"
            />
          </label>
        </section>
      </div>

      <aside class="space-y-4 xl:sticky xl:top-6">
        <section class="rounded-xl border border-stone-200 bg-white p-5 shadow-sm">
          <h3 class="text-sm font-medium text-stone-900">
            Summary
          </h3>
          <dl
            v-if="quote"
            class="mt-4 space-y-3 text-sm"
          >
            <div class="flex justify-between gap-4">
              <dt class="text-stone-500">
                Equipment
              </dt>
              <dd class="max-w-[12rem] truncate text-right text-stone-800">
                {{ selectedProduct?.name }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-stone-500">
                <template v-if="quote.billingUnit === 'hour'">
                  {{ quote.hours }} hour{{ quote.hours === 1 ? '' : 's' }}
                </template>
                <template v-else>
                  {{ quote.days }} day{{ quote.days === 1 ? '' : 's' }}
                </template>
              </dt>
              <dd>{{ formatMoney(quote.rentAmount) }}</dd>
            </div>
            <div
              v-if="quote.lessAmount > 0"
              class="flex justify-between gap-4"
            >
              <dt class="text-stone-500">
                Less
              </dt>
              <dd>−{{ formatMoney(quote.lessAmount) }}</dd>
            </div>
            <div
              v-for="addon in groupAddonQuoteLines(quote.addons ?? [])"
              :key="addon.key"
              class="flex justify-between gap-4"
            >
              <dt class="text-stone-500">
                {{ addon.name }}
              </dt>
              <dd v-if="addon.lineTotal > 0">
                {{ formatMoney(addon.lineTotal) }}
              </dd>
              <dd
                v-else
                class="text-stone-400"
              >
                No charge
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-stone-500">
                Deposit
              </dt>
              <dd>{{ formatMoney(quote.depositAmount) }}</dd>
            </div>
            <div class="flex justify-between gap-4 border-t border-stone-100 pt-3 font-medium text-stone-900">
              <dt>Amount due</dt>
              <dd>{{ formatMoney(quote.totalAmount + quote.depositAmount) }}</dd>
            </div>
            <div class="flex justify-between gap-4 font-medium text-stone-900">
              <dt>Your commission</dt>
              <dd>
                <AdminCount :value="formatMoney(quote.commissionAmount)" />
              </dd>
            </div>
          </dl>
          <p
            v-else
            class="mt-4 text-sm leading-6 text-stone-500"
          >
            Choose equipment and dates to see the amount due.
          </p>
          <label class="mt-4 block">
            <span class="mb-1.5 block text-sm text-stone-700">Voucher code (optional)</span>
            <UInput
              v-model="voucherCode"
              class="w-full font-mono uppercase tracking-wide"
              icon="i-lucide-ticket"
              placeholder="JRY-XXXXXX"
              autocomplete="off"
              :disabled="pending"
            />
            <span class="mt-1.5 block text-xs text-stone-500">
              Applied after the booking is created. Use this client’s voucher, or your own personal voucher.
            </span>
          </label>
          <p
            v-if="quote"
            class="mt-4 text-sm"
            :class="quote.canFulfill ? 'text-lumen-800' : 'text-red-800'"
          >
            {{ quote.canFulfill
              ? `${quote.available} units are free for these dates.`
              : 'That quantity is not available for these dates.' }}
          </p>
          <div class="mt-5 flex flex-col gap-2">
            <UButton
              type="submit"
              block
              :loading="pending || quoting"
              :disabled="!quote?.canFulfill"
            >
              Create booking
            </UButton>
            <UButton
              to="/commissioner/bookings"
              block
              color="neutral"
              variant="ghost"
            >
              Cancel
            </UButton>
          </div>
        </section>
      </aside>
    </form>
  </div>
</template>
