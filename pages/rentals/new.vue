<script setup lang="ts">
import type { CatalogProduct } from '~/types/catalog'
import type { CommissionerStorefront } from '~/types/commissioner-storefront'
import type { RentalQuote, PublicRental } from '~/types/rental'
import { fieldErrorSummary, fieldErrors } from '~/utils/auth-validation'
import { calendarDateInZone, formatBookingDateRange, formatBusinessDateTime } from '~/utils/datetime'
import { createRentalSchema } from '~/utils/rental-validation'
import { DEFAULT_PICKUP_TIME, MAX_RENTAL_HOURS, MIN_RENTAL_HOURS, defaultRentalReturnOn, formatRentalReturnLabel, resolveHourlyRentalWindow, resolveRentalWindow } from '~/utils/rental-window'
import { hourlyDiscountNote } from '~/utils/pricing'
import { productVisual, resolvedProductImage } from '~/utils/storefront'
import {
  COMMISSIONER_REFERRAL_QUERY,
  rememberCommissionerReferral,
  resolveCommissionerReferral,
} from '~/utils/commissioner-referral'
import { commissionerStorefrontItemPath, commissionerStorefrontPath } from '~/utils/commissioner-storefront'
import { addonGroupName, groupAddonOffers, groupAddonQuoteLines } from '~/utils/addon'

definePageMeta({
  layout: 'account',
  middleware: 'auth',
  key: route => route.fullPath,
})

const route = useRoute()
const { profile, authHeaders } = useAuth()
const { formatMoney } = useCurrency()
const toast = useToast()
const today = calendarDateInZone()

function queryText(value: unknown) {
  if (typeof value === 'string') {
    return value
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0]
  }
  return ''
}

function queryQuantity(value: unknown) {
  const parsed = Number.parseInt(queryText(value), 10)
  return Number.isFinite(parsed) ? Math.min(99, Math.max(1, parsed)) : 1
}

function queryHours(value: unknown) {
  const parsed = Number.parseInt(queryText(value), 10)
  return parsed >= MIN_RENTAL_HOURS && parsed <= MAX_RENTAL_HOURS ? parsed : null
}

function queryBilling(value: unknown): 'day' | 'hour' | null {
  const text = queryText(value)
  return text === 'hour' || text === 'day' ? text : null
}

const form = reactive({
  productSlug: '',
  startsOn: today,
  endsOn: defaultRentalReturnOn(today),
  pickupTime: DEFAULT_PICKUP_TIME,
  quantity: 1,
  hours: 1,
  firstName: '',
  lastName: '',
  phone: '',
  notes: '',
  commissionerUuid: undefined as string | undefined,
  host: '',
})
const billing = ref<'day' | 'hour'>('day')

function applyBookingQuery() {
  const startsOn = queryText(route.query.startsOn) || today
  const referralCommissionerUuid = resolveCommissionerReferral(route.query[COMMISSIONER_REFERRAL_QUERY])
  if (referralCommissionerUuid) {
    rememberCommissionerReferral(referralCommissionerUuid)
  }

  form.productSlug = queryText(route.query.product)
  form.startsOn = startsOn
  form.endsOn = queryText(route.query.endsOn) || defaultRentalReturnOn(startsOn)
  if (form.endsOn <= form.startsOn) {
    form.endsOn = defaultRentalReturnOn(form.startsOn)
  }
  form.pickupTime = queryText(route.query.pickupTime) || DEFAULT_PICKUP_TIME
  form.quantity = queryQuantity(route.query.quantity)
  form.hours = queryHours(route.query.hours) ?? 1
  form.commissionerUuid = referralCommissionerUuid || form.commissionerUuid
  form.host = queryText(route.query.host)
  const chosenBilling = queryBilling(route.query.billing)
  billing.value = chosenBilling === 'hour' || (chosenBilling !== 'day' && queryHours(route.query.hours) !== null)
    ? 'hour'
    : 'day'
}

applyBookingQuery()
const showQuantity = computed(() => form.quantity > 1)
const errors = ref<Record<string, string>>({})
const formError = ref('')
const pending = ref(false)
const quoting = ref(false)
const quote = ref<RentalQuote | null>(null)
const selectedAddons = ref<Record<string, number>>({})

useSiteMeta({
  title: 'Request a rental',
  path: '/rentals/new',
})

watch(profile, (value) => {
  if (!value) {
    return
  }
  form.firstName = value.firstName
  form.lastName = value.lastName
  form.phone = value.phone ?? ''
}, { immediate: true })

watch(() => route.fullPath, () => {
  applyBookingQuery()
})

const { data: product, error: productError, refresh: refreshProduct } = await usePublicFetch<CatalogProduct>(
  () => `/api/products/${encodeURIComponent(form.productSlug || 'missing')}`,
  {
    immediate: Boolean(form.productSlug),
    watch: false,
  },
)

watch(() => form.productSlug, (slug) => {
  if (slug) {
    void refreshProduct()
  }
})

watch([product, () => form.host], async ([current, host]) => {
  if (!host || !current) {
    return
  }
  try {
    const storefront = await $fetch<CommissionerStorefront>(`/api/commissioners/storefront/${host}`)
    const listed = storefront.items.find(item => item.uuid === current.uuid || item.slug === current.slug)
    if (!listed || !product.value) {
      return
    }
    product.value = {
      ...product.value,
      dailyPrice: listed.dailyPrice,
      weeklyPrice: listed.weeklyPrice,
      monthlyPrice: listed.monthlyPrice,
      originalDailyPrice: null,
      originalWeeklyPrice: null,
      onSale: false,
      hourlyEnabled: false,
      hourlyPrice: null,
      longStayLess: listed.longStayLess,
      longStayMinDays: listed.longStayMinDays,
    }
  }
  catch {
    // The quote still sends host, and the server keeps the listed storefront price.
  }
}, { immediate: true })

const storefrontHome = computed(() => form.host ? commissionerStorefrontPath(form.host) : '/products')
const productDetailsPath = computed(() => form.host
  ? commissionerStorefrontItemPath(form.host, form.productSlug)
  : `/products/${form.productSlug}`)
const addonOffers = computed(() => product.value?.addons ?? [])
const addonGroups = computed(() => groupAddonOffers(addonOffers.value))
const addonSelections = computed(() => Object.entries(selectedAddons.value)
  .filter(([, quantity]) => quantity > 0)
  .map(([uuid, quantity]) => ({ uuid, quantity })))

watch(addonOffers, (offers) => {
  const next: Record<string, number> = {}
  for (const group of groupAddonOffers(offers)) {
    const checked = group.members.some(offer => (selectedAddons.value[offer.uuid] ?? 0) > 0)
    const canTake = checked && group.bookable && group.available > 0
    for (const offer of group.members) {
      next[offer.uuid] = canTake ? 1 : 0
    }
  }
  selectedAddons.value = next
}, { immediate: true })

function isAddonGroupChecked(members: Array<{ uuid: string }>) {
  return members.some(member => (selectedAddons.value[member.uuid] ?? 0) > 0)
}

function setAddonGroupChecked(members: Array<{ uuid: string }>, checked: boolean, available: number) {
  const next = { ...selectedAddons.value }
  for (const member of members) {
    next[member.uuid] = checked && available > 0 ? 1 : 0
  }
  selectedAddons.value = next
}

const unavailable = computed(() => productError.value?.statusCode === 503)
const productImage = ref('')
watch(product, (value) => {
  productImage.value = value
    ? resolvedProductImage(value.slug, value.category.slug, value.images[0]?.url)
    : ''
}, { immediate: true })

function useImageFallback() {
  if (product.value) {
    productImage.value = productVisual(product.value.slug, product.value.category.slug)
  }
}
const hourlyBooking = computed(() => !form.host && billing.value === 'hour' && Boolean(product.value?.hourlyEnabled))
const discountNote = computed(() => hourlyBooking.value && product.value
  ? hourlyDiscountNote(product.value, formatMoney)
  : '')
const activeRateLabel = computed(() => {
  const current = product.value
  if (!current?.hourlyEnabled) {
    return ''
  }
  if (hourlyBooking.value) {
    return current.hourlyPrice ? `${formatMoney(current.hourlyPrice)} per hour` : ''
  }
  return current.dailyPrice ? `${formatMoney(current.dailyPrice)} per day` : ''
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

async function refreshQuote() {
  if (!form.productSlug || !form.startsOn || !form.endsOn) {
    return
  }

  quoting.value = true
  formError.value = ''
  try {
    quote.value = await $fetch<RentalQuote>('/api/rentals/quote', {
      method: 'POST',
      headers: authHeaders(),
      body: {
        productSlug: form.productSlug,
        startsOn: form.startsOn,
        endsOn: form.endsOn,
        pickupTime: form.pickupTime,
        quantity: form.quantity,
        addons: addonSelections.value,
        ...(form.host ? { host: form.host } : {}),
        ...(hourlyBooking.value ? { hours: form.hours } : {}),
      },
    })
  }
  catch (error) {
    quote.value = null
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not price those dates.'
  }
  finally {
    quoting.value = false
  }
}

watchDebounced(
  () => [form.startsOn, form.endsOn, form.pickupTime, form.quantity, form.hours, form.productSlug, form.host, product.value?.comingSoon, hourlyBooking.value, addonSelections.value],
  () => {
    if (product.value?.comingSoon) {
      quote.value = null
      return
    }
    void refreshQuote()
  },
  { debounce: 300, immediate: true },
)

async function onSubmit() {
  formError.value = ''
  errors.value = {}

  const commissionerUuid = resolveCommissionerReferral(form.commissionerUuid) || undefined
  const parsed = createRentalSchema.safeParse({
    ...form,
    endsOn: rentalWindow.value.endsOn || form.endsOn,
    hours: hourlyBooking.value ? form.hours : undefined,
    addons: addonSelections.value,
    commissionerUuid,
    host: form.host || undefined,
    status: 'draft',
  })

  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    formError.value = fieldErrorSummary(parsed.error)
    return
  }

  pending.value = true
  try {
    const rental = await $fetch<PublicRental>('/api/rentals', {
      method: 'POST',
      headers: authHeaders(),
      body: parsed.data,
    })
    toast.add({ title: 'Continue to the waiver', color: 'success' })
    await navigateTo(`/rentals/${rental.code}/waiver`)
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save those rental details.'
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <section class="mx-auto max-w-6xl px-3 py-6 sm:px-6 sm:py-10 lg:px-8">
    <div class="flex flex-col gap-6 border-b border-[#12201a]/8 pb-6 lg:flex-row lg:items-end lg:justify-between">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5b6b64]">
          Booking
        </p>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight text-[#12201a] sm:text-3xl">
          Request a rental
        </h1>
        <p class="mt-2 max-w-xl text-sm leading-6 text-[#5b6b64]">
          Choose your pickup and return, then confirm your details. You will sign the waiver and photograph a government ID before the request is sent to the shop.
        </p>
        <p
          v-if="form.host"
          class="mt-2 text-sm text-[#5b6b64]"
        >
          This booking is from this storefront.
          <NuxtLink
            :to="storefrontHome"
            class="underline underline-offset-2 hover:text-[#12201a]"
          >
            Back to the storefront
          </NuxtLink>
        </p>
      </div>
      <BookingSteps
        :current="0"
        class="lg:shrink-0"
      />
    </div>

    <CatalogNotice
      v-if="unavailable"
      class="mt-8"
      title="Catalog is not connected"
      description="Add live Supabase credentials to submit a rental request."
    />

    <CatalogNotice
      v-else-if="!form.productSlug"
      class="mt-8"
      title="Choose equipment first"
      description="Open a product and continue from the date check."
    >
      <UButton :to="storefrontHome">
        Browse equipment
      </UButton>
    </CatalogNotice>

    <CatalogNotice
      v-else-if="product?.comingSoon"
      class="mt-8"
      title="Available soon"
      description="This kit is not open for booking yet. Check back when it is listed as available."
    >
      <UButton
        :to="productDetailsPath"
        color="neutral"
        variant="outline"
      >
        View kit
      </UButton>
    </CatalogNotice>

    <form
      v-else
      class="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start"
      method="post"
      @submit.prevent="onSubmit"
    >
      <div class="min-w-0 space-y-6">
        <AuthAlert
          v-if="formError"
          :description="formError"
        />

        <section class="storefront-card rounded-2xl p-5 sm:p-6">
          <div class="flex items-start gap-3">
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#12201a] text-xs font-semibold text-white">1</span>
            <div class="min-w-0">
              <h2 class="font-semibold text-[#12201a]">
                Pickup and return
              </h2>
              <p
                v-if="hourlyBooking"
                class="mt-0.5 text-sm text-[#5b6b64]"
              >
                Choose the pickup and how many hours. Return is that many hours later.
              </p>
            </div>
          </div>
          <p
            v-if="product?.hourlyEnabled && !form.host"
            class="mt-5 min-h-6 text-sm font-medium text-[#12201a]"
          >
            <Transition
              name="billing-fade"
              mode="out-in"
            >
              <span
                v-if="activeRateLabel"
                :key="billing"
                class="inline-block tabular-nums"
              >
                <span
                  v-if="hourlyBooking && product?.onHourlySale && product.originalHourlyPrice != null"
                  class="mr-1 font-normal text-stone-400 line-through"
                >{{ formatMoney(product.originalHourlyPrice) }}</span>
                <span
                  v-else-if="!hourlyBooking && product?.onSale && product.originalDailyPrice != null"
                  class="mr-1 font-normal text-stone-400 line-through"
                >{{ formatMoney(product.originalDailyPrice) }}</span>
                {{ activeRateLabel }}
              </span>
            </Transition>
          </p>
          <div class="relative">
            <Transition name="billing-swap">
              <div
                v-if="hourlyBooking"
                key="hour"
                class="mt-5 grid gap-4"
              >
                <BookingDateField
                  v-model="form.startsOn"
                  label="Pickup date"
                  :product-slug="form.productSlug || undefined"
                  :quantity="form.quantity"
                  :disabled="pending"
                  login-availability
                />
                <BookingPickupTime
                  v-model="form.pickupTime"
                  :product-slug="form.productSlug || undefined"
                  :starts-on="form.startsOn"
                  :ends-on="rentalWindow.endsOn"
                  :hours="form.hours"
                  :disabled="pending"
                />
                <label class="block text-sm">
                  <span class="mb-1.5 block text-xs font-medium text-[#5b6b64]">Hours</span>
                  <UInput
                    v-model.number="form.hours"
                    type="number"
                    inputmode="numeric"
                    :min="MIN_RENTAL_HOURS"
                    :max="MAX_RENTAL_HOURS"
                    step="1"
                    size="lg"
                    class="w-full"
                    :disabled="pending"
                  />
                  <span
                    v-if="errors.hours"
                    class="mt-1 block text-xs text-red-700"
                  >{{ errors.hours }}</span>
                  <span
                    v-if="discountNote || product?.hourlyLateFee"
                    class="mt-1 block text-xs leading-5 text-[#5b6b64]"
                  >
                    <template v-if="discountNote">{{ discountNote }} </template>
                    <template v-if="product?.hourlyLateFee">A late return is {{ formatMoney(product.hourlyLateFee) }} for each hour.</template>
                  </span>
                </label>
              </div>
              <div
                v-else
                key="day"
                class="mt-5 grid gap-4"
              >
                <BookingDateRange
                  v-model:starts-on="form.startsOn"
                  v-model:ends-on="form.endsOn"
                  :product-slug="form.productSlug || undefined"
                  :quantity="form.quantity"
                  :host="form.host || undefined"
                  :disabled="pending"
                  login-availability
                >
                  <template #between>
                    <BookingPickupTime
                      v-model="form.pickupTime"
                      :product-slug="form.productSlug || undefined"
                      :host="form.host || undefined"
                      :starts-on="form.startsOn"
                      :ends-on="form.endsOn"
                      :disabled="pending"
                    />
                  </template>
                </BookingDateRange>
              </div>
            </Transition>
          </div>
          <p
            v-if="errors.startsOn || errors.endsOn || errors.pickupTime"
            class="mt-3 text-xs text-red-700"
          >
            {{ [errors.startsOn, errors.endsOn, errors.pickupTime].filter(Boolean).join(' ') }}
          </p>
          <div class="mt-4 flex items-start gap-2 rounded-xl bg-[#f4f6f5] px-3.5 py-2.5 text-sm leading-6 text-[#12201a]">
            <UIcon
              name="i-lucide-clock"
              class="size-4 shrink-0 text-[#5b6b64]"
            />
            <span v-if="hourlyBooking">Return {{ formatBusinessDateTime(rentalWindow.returnAt) }}</span>
            <span v-else>Return {{ formatRentalReturnLabel(rentalWindow.endsOn, rentalWindow.pickupTime) }}</span>
          </div>
          <div
            v-if="showQuantity"
            class="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#12201a]/10 px-3.5 py-2.5 text-sm"
          >
            <span class="text-[#12201a]">Units</span>
            <UInputNumber
              v-model="form.quantity"
              :min="1"
              :max="99"
              :disabled="pending"
              size="sm"
              class="w-28"
            />
          </div>
        </section>

        <section
          v-if="addonOffers.length"
          class="storefront-card rounded-2xl p-5 sm:p-6"
        >
          <div class="flex items-start gap-3">
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#12201a] text-xs font-semibold text-white">2</span>
            <div class="min-w-0">
              <h2 class="font-semibold text-[#12201a]">
                Add-ons
              </h2>
              <p class="mt-0.5 text-sm text-[#5b6b64]">
                Optional extras for this kit. Items that are out stay off until they are back.
              </p>
            </div>
          </div>
          <ul class="mt-5 space-y-2">
            <li
              v-for="group in addonGroups"
              :key="group.key"
            >
              <label
                class="flex cursor-pointer items-start gap-3 rounded-xl border border-[#12201a]/10 px-3.5 py-3 text-sm"
                :class="(!group.bookable || group.available < 1) ? 'cursor-not-allowed opacity-60' : ''"
              >
                <input
                  type="checkbox"
                  class="mt-1"
                  :checked="isAddonGroupChecked(group.members)"
                  :disabled="pending || !group.bookable || group.available < 1"
                  @change="setAddonGroupChecked(group.members, ($event.target as HTMLInputElement).checked, group.available)"
                >
                <span class="flex min-w-0 items-start gap-2">
                  <span class="flex shrink-0 -space-x-2">
                    <AddonImageThumb
                      v-for="member in group.members"
                      :key="member.uuid"
                      :name="member.name"
                      :image-url="member.imageUrl"
                    />
                  </span>
                  <span class="min-w-0">
                    <span class="block font-medium text-[#12201a]">
                      {{ addonGroupName(group.members) }}
                    </span>
                    <span
                      v-if="group.unitPrice > 0 || !group.bookable || group.available < 1"
                      class="mt-0.5 block text-[#5b6b64]"
                    >
                      <template v-if="group.unitPrice > 0">
                        {{ formatMoney(group.unitPrice) }}
                      </template>
                      <template v-if="!group.bookable || group.available < 1">
                        <template v-if="group.unitPrice > 0">
                          ·
                        </template>
                        Not available
                      </template>
                    </span>
                    <span
                      v-for="member in group.members.filter(item => item.description)"
                      :key="`${member.uuid}-description`"
                      class="mt-1 block text-xs leading-5 text-[#5b6b64]"
                    >
                      {{ member.description }}
                    </span>
                  </span>
                </span>
              </label>
            </li>
          </ul>
        </section>

        <section class="storefront-card rounded-2xl p-5 sm:p-6">
          <div class="flex items-start gap-3">
            <span class="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#12201a] text-xs font-semibold text-white">{{ addonOffers.length ? 3 : 2 }}</span>
            <div class="min-w-0">
              <h2 class="font-semibold text-[#12201a]">
                Your details
              </h2>
              <p class="mt-0.5 text-sm text-[#5b6b64]">
                The shop uses these to confirm your booking and arrange pickup.
              </p>
            </div>
          </div>
          <div class="mt-5 grid gap-4 sm:grid-cols-2">
            <label class="block text-sm">
              <span class="mb-1.5 block text-xs font-medium text-[#5b6b64]">First name</span>
              <UInput
                v-model="form.firstName"
                size="lg"
                class="w-full"
                autocomplete="given-name"
                :disabled="pending"
              />
              <span
                v-if="errors.firstName"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.firstName }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-xs font-medium text-[#5b6b64]">Last name</span>
              <UInput
                v-model="form.lastName"
                size="lg"
                class="w-full"
                autocomplete="family-name"
                :disabled="pending"
              />
              <span
                v-if="errors.lastName"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.lastName }}</span>
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-xs font-medium text-[#5b6b64]">Mobile number</span>
              <UInput
                v-model="form.phone"
                size="lg"
                class="w-full"
                type="tel"
                autocomplete="tel"
                placeholder="09XX XXX XXXX"
                :disabled="pending"
              />
              <span
                v-if="errors.phone"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.phone }}</span>
            </label>
            <label class="block text-sm sm:col-span-2">
              <span class="mb-1.5 block text-xs font-medium text-[#5b6b64]">Notes for the shop <span class="font-normal">(optional)</span></span>
              <UTextarea
                v-model="form.notes"
                class="w-full"
                :rows="3"
                placeholder="Where you will use it, pickup questions, or anything we should know"
                :disabled="pending"
              />
            </label>
          </div>
        </section>
      </div>

      <aside class="storefront-card overflow-hidden rounded-2xl lg:sticky lg:top-24">
        <div class="flex items-center gap-4 border-b border-[#12201a]/8 p-5">
          <div class="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#f4f6f5]">
            <img
              v-if="productImage"
              :src="productImage"
              :alt="product?.name || ''"
              class="h-full w-full object-contain p-1.5"
              @error="useImageFallback"
            >
          </div>
          <div class="min-w-0">
            <p class="text-xs text-[#5b6b64]">
              {{ product?.category.name || 'Equipment' }}
            </p>
            <p class="mt-0.5 font-semibold leading-snug text-[#12201a]">
              {{ product?.name || form.productSlug }}
            </p>
            <NuxtLink
              :to="productDetailsPath"
              class="mt-1 inline-block text-xs text-[#5b6b64] underline-offset-2 hover:text-[#12201a] hover:underline"
            >
              View details
            </NuxtLink>
          </div>
        </div>

        <div class="space-y-4 p-5">
          <dl class="space-y-2 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-[#5b6b64]">
                Dates
              </dt>
              <dd class="text-right text-[#12201a]">
                {{ formatBookingDateRange(rentalWindow.startsOn, rentalWindow.endsOn) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-[#5b6b64]">
                Pickup
              </dt>
              <dd class="text-right text-[#12201a]">
                {{ formatBusinessDateTime(rentalWindow.pickupAt) }}
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-[#5b6b64]">
                Return
              </dt>
              <dd class="text-right text-[#12201a]">
                {{ formatBusinessDateTime(rentalWindow.returnAt) }}
              </dd>
            </div>
          </dl>

          <div
            v-if="quoting && !quote"
            class="space-y-2"
            role="status"
            aria-busy="true"
          >
            <USkeleton class="h-4 w-full" />
            <USkeleton class="h-4 w-3/4" />
            <USkeleton class="h-6 w-full" />
          </div>

          <template v-else-if="quote">
            <dl class="space-y-2 border-t border-dashed border-[#12201a]/12 pt-4 text-sm">
              <div class="flex justify-between gap-4">
                <dt class="text-[#5b6b64]">
                  Rent ·
                  <template v-if="quote.billingUnit === 'hour'">
                    {{ quote.hours }} hour{{ quote.hours === 1 ? '' : 's' }}
                    <template v-if="quote.hourlyPrice != null">
                      × {{ formatMoney(quote.hourlyPrice) }}
                    </template>
                  </template>
                  <template v-else>
                    {{ quote.days }} day{{ quote.days === 1 ? '' : 's' }}
                    × {{ formatMoney(quote.dailyPrice) }}
                  </template>
                  <template v-if="quote.quantity > 1">
                    × {{ quote.quantity }} units
                  </template>
                </dt>
                <dd class="tabular-nums text-[#12201a]">
                  {{ formatMoney(quote.rentAmount) }}
                </dd>
              </div>
              <div
                v-if="quote.lessAmount > 0"
                class="flex justify-between gap-4"
              >
                <dt class="text-[#5b6b64]">
                  Less
                </dt>
                <dd class="tabular-nums text-emerald-700">
                  −{{ formatMoney(quote.lessAmount) }}
                </dd>
              </div>
              <div
                v-for="addon in groupAddonQuoteLines(quote.addons ?? [])"
                :key="addon.key"
                class="flex justify-between gap-4"
              >
                <dt class="text-[#5b6b64]">
                  {{ addon.name }}
                </dt>
                <dd
                  v-if="addon.lineTotal > 0"
                  class="tabular-nums text-[#12201a]"
                >
                  {{ formatMoney(addon.lineTotal) }}
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-[#5b6b64]">
                  Refundable deposit
                </dt>
                <dd class="tabular-nums text-[#12201a]">
                  {{ formatMoney(quote.depositAmount) }}
                </dd>
              </div>
            </dl>
            <div class="flex items-end justify-between gap-4 border-t border-[#12201a]/8 pt-4">
              <span class="text-sm font-medium text-[#12201a]">Amount due</span>
              <span class="text-2xl font-semibold tabular-nums text-[#12201a]">
                {{ formatMoney(quote.totalAmount + quote.depositAmount) }}
              </span>
            </div>
            <p
              class="flex items-center gap-2 rounded-xl px-3 py-2 text-sm"
              :class="quote.canFulfill ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'"
            >
              <UIcon
                :name="quote.canFulfill ? 'i-lucide-circle-check' : 'i-lucide-circle-alert'"
                class="size-4 shrink-0"
              />
              {{ quote.canFulfill ? 'Available for these dates' : 'Not available for these dates. Try other dates.' }}
            </p>
          </template>

          <p
            v-else
            class="rounded-xl bg-[#f4f6f5] px-3 py-2 text-sm text-[#5b6b64]"
          >
            Choose your dates to see the price.
          </p>

          <UButton
            type="submit"
            size="lg"
            block
            class="rounded-full"
            :loading="pending || quoting"
            :disabled="!quote?.canFulfill"
          >
            Continue to waiver
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4"
            />
          </UButton>
          <p class="text-center text-xs leading-5 text-[#5b6b64]">
            You will not pay yet. The shop confirms your request after the waiver and ID are done.
          </p>
        </div>
      </aside>
    </form>
  </section>
</template>
