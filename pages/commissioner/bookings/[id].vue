<script setup lang="ts">
import type { PublicRental } from '~/types/rental'
import { canAcceptCommissionerBooking, canConfirmCommissionerBooking, canReleaseCommissionerBooking, commissionerPayoutLabel } from '~/utils/commission'
import { formatBookingDateRange, formatBusinessDateTime } from '~/utils/datetime'
import { LATE_FEE_OUT_STATUSES } from '~/utils/late-fee'
import { canSendFeedback } from '~/utils/feedback'
import { canModifyAdminRental, canSendWaiverInvite } from '~/utils/waiver-invite'
import { amountDue, canMarkAdminRentalPaid, customerPaymentStatus, rentalSalesBreakdown, SHOP_PAYMENT_METHODS } from '~/utils/rental'
import { rentalBalanceUnpaid } from '~/utils/rental-balance'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

const route = useRoute()
const identifier = computed(() => String(route.params.id || ''))
const toast = useToast()
const { formatMoney } = useCurrency()
const pending = ref(false)
const cancelOpen = ref(false)
const cancelReason = ref('')
const paying = ref(false)
const confirming = ref(false)
const approving = ref(false)
const collecting = ref(false)
const requesting = ref('')
const { profile } = useAuth()
const paymentMethod = ref<(typeof SHOP_PAYMENT_METHODS)[number]>('cash')
const paymentType = ref<'full' | 'partial'>('full')
const partialAmount = ref('')
const receiptSignPad = ref<{ toDataUrl: () => string, hasSignature: () => boolean, clear: () => void } | null>(null)

useSiteMeta({
  title: 'Rental',
  path: `/commissioner/bookings/${identifier.value}`,
})

const [
  { data: rental, error, refresh },
  { data: devices, refresh: refreshDevices },
] = await Promise.all([
  useFetch<PublicRental>(() => `/api/commissioner/rentals/${identifier.value}`),
  useFetch<{
    hostedListing: boolean
    canAssign: boolean
    ready: boolean
    setupRequired: boolean
    message: string | null
    items: Array<{ uuid: string, assetCode: string, serialNumber: string | null, product: { name: string } }>
    history: Array<{ uuid: string, deviceUuid: string, assetCode: string, productName: string, assignedAt: string, releasedAt: string }>
    assignable: Array<{ uuid: string, assetCode: string, serialNumber: string | null, productName: string }>
    borrowed: Array<{ uuid: string, assetCode: string, product: { name: string }, commissioner: { name: string } }>
    peers: Array<{
      uuid: string
      assetCode: string
      availability: string
      canRequest: boolean
      borrowStatus: string | null
      product: { name: string }
      commissioner: { name: string }
    }>
  }>(() => `/api/commissioner/rentals/${identifier.value}/devices`),
])

const canRelease = computed(() => Boolean(rental.value && canReleaseCommissionerBooking(rental.value.status)))
const canApplyVoucher = computed(() =>
  ['draft', 'pending', 'awaiting_payment'].includes(rental.value?.status ?? ''),
)
const canEdit = computed(() => Boolean(rental.value && canModifyAdminRental(rental.value)))
const canInvite = computed(() => Boolean(rental.value && canSendWaiverInvite(rental.value)))
const showFeedback = computed(() => Boolean(rental.value && canSendFeedback(rental.value.status)))
const canAccept = computed(() => Boolean(rental.value && canAcceptCommissionerBooking(rental.value.status)))
const canConfirm = computed(() => Boolean(rental.value && canConfirmCommissionerBooking(rental.value)))
const canMarkPaid = computed(() => Boolean(rental.value && canMarkAdminRentalPaid(rental.value)))
const showLateFee = computed(() => {
  const fee = rental.value?.lateFee
  return Boolean(fee && (fee.status !== 'none' || fee.uuid || LATE_FEE_OUT_STATUSES.includes(rental.value!.status)))
})
const canCollectBalance = computed(() => Boolean(
  rental.value
  && rental.value.paymentBalance
  && rentalBalanceUnpaid(rental.value.paymentBalance) > 0
  && ['paid', 'approved', 'ready_for_pickup', 'active', 'overdue'].includes(rental.value.status),
))
const sales = computed(() => rental.value ? rentalSalesBreakdown(rental.value) : null)
const markPaidDue = computed(() => rental.value ? amountDue(rental.value) : 0)
const balanceDue = computed(() => rental.value?.paymentBalance ? rentalBalanceUnpaid(rental.value.paymentBalance) : 0)
const receivedByName = computed(() => [profile.value?.firstName, profile.value?.lastName].filter(Boolean).join(' ') || 'Commissioner')
const latestReceipt = computed(() => rental.value?.receipts?.[0] || null)
const equipmentLabel = computed(() => (rental.value?.items ?? [])
  .map(item => item.quantity > 1 ? `${item.product.name} × ${item.quantity}` : item.product.name)
  .join(', '))
const paidPayment = computed(() => rental.value?.payments.find((payment: PublicRental['payments'][number]) => payment.status === 'paid' && payment.kind === 'booking')
  ?? rental.value?.payments.find((payment: PublicRental['payments'][number]) => payment.status === 'paid')
  ?? null)
const hasPaidPayment = computed(() => Boolean(paidPayment.value))
const paidAmount = computed(() => paidPayment.value?.amount ?? 0)
const totalPaid = computed(() => Math.round((rental.value?.payments ?? [])
  .reduce((sum: number, payment: PublicRental['payments'][number]) => {
    if (payment.status === 'paid') {
      return sum + Number(payment.amount)
    }
    return payment.status === 'refunded' && payment.kind === 'refund' ? sum - Number(payment.amount) : sum
  }, 0) * 100) / 100)
const balanceToPay = computed(() => {
  if (!rental.value) {
    return 0
  }
  return rental.value.paymentBalance ? rentalBalanceUnpaid(rental.value.paymentBalance) : amountDue(rental.value)
})
const progress = computed(() => rental.value
  ? [
      { label: 'Waiver', done: Boolean(rental.value.waiver) },
      { label: 'ID', done: Boolean(rental.value.identity) },
      { label: 'Payment', done: hasPaidPayment.value || amountDue(rental.value) === 0 },
    ]
  : [])
const partialAmountValue = computed(() => {
  const amount = Number(partialAmount.value)
  return Number.isFinite(amount) ? amount : null
})
const selectedToAssign = ref<string[]>([])
const deviceAssigning = ref(false)
const devicesSectionEl = ref<HTMLElement | null>(null)
const devicesSectionInView = ref(false)
const assignableDevices = computed(() => {
  const own = devices.value?.hostedListing
    ? (devices.value.assignable ?? []).map(device => ({
        uuid: device.uuid,
        assetCode: device.assetCode,
        productName: device.productName,
        detail: '',
      }))
    : []
  const borrowed = devices.value?.canAssign
    ? (devices.value.borrowed ?? []).map(device => ({
        uuid: device.uuid,
        assetCode: device.assetCode,
        productName: device.product.name,
        detail: device.commissioner.name,
      }))
    : []
  return [...own, ...borrowed]
})
const showFixedAssignBar = computed(() =>
  assignableDevices.value.length > 0 && devicesSectionInView.value,
)

function deviceRecordPeriod(record: { assignedAt: string, releasedAt: string }) {
  const assigned = formatBusinessDateTime(record.assignedAt)
  const released = formatBusinessDateTime(record.releasedAt)
  return assigned === released
    ? `Recorded ${assigned}`
    : `On this booking ${assigned} to ${released}`
}

function toggleAssignSelection(uuid: string, checked: boolean) {
  if (checked) {
    if (!selectedToAssign.value.includes(uuid)) {
      selectedToAssign.value = [...selectedToAssign.value, uuid]
    }
    return
  }
  selectedToAssign.value = selectedToAssign.value.filter(item => item !== uuid)
}

function toggleAssignAll(checked: boolean) {
  selectedToAssign.value = checked ? assignableDevices.value.map(device => device.uuid) : []
}

watch(assignableDevices, (list) => {
  const allowed = new Set(list.map(device => device.uuid))
  selectedToAssign.value = selectedToAssign.value.filter(uuid => allowed.has(uuid))
})

let devicesSectionObserver: IntersectionObserver | null = null

watch(devicesSectionEl, (el) => {
  devicesSectionObserver?.disconnect()
  devicesSectionObserver = null
  if (!import.meta.client || !el) {
    devicesSectionInView.value = false
    return
  }
  if (typeof IntersectionObserver === 'undefined') {
    devicesSectionInView.value = true
    return
  }
  devicesSectionObserver = new IntersectionObserver(
    ([entry]) => {
      devicesSectionInView.value = Boolean(entry?.isIntersecting)
    },
    { root: null, threshold: 0.05 },
  )
  devicesSectionObserver.observe(el)
}, { flush: 'post' })

onBeforeUnmount(() => {
  devicesSectionObserver?.disconnect()
  devicesSectionObserver = null
})

function clientName(booking: PublicRental) {
  if (!booking.customer) {
    return 'Client'
  }
  return `${booking.customer.firstName} ${booking.customer.lastName}`.trim() || 'Client'
}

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

function apiErrorMessage(caught: unknown, fallback: string) {
  const payload = typeof caught === 'object' && caught && 'data' in caught
    ? (caught as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

async function cancelBooking() {
  if (!rental.value) {
    return
  }
  pending.value = true
  try {
    await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/cancel`, {
      method: 'POST',
      body: { reason: cancelReason.value },
    })
    toast.add({ title: 'Booking cancelled', color: 'success' })
    cancelOpen.value = false
    cancelReason.value = ''
    await refresh()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not cancel that booking.'), color: 'error' })
  }
  finally {
    pending.value = false
  }
}

async function requestBorrow(deviceUuid: string) {
  if (!rental.value) {
    return
  }
  requesting.value = deviceUuid
  try {
    await $fetch('/api/commissioner/device-borrows', {
      method: 'POST',
      body: { deviceUuid, rentalUuid: rental.value.uuid },
    })
    toast.add({ title: 'Borrow request sent', color: 'success' })
    await refreshDevices()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not send that borrow request.'), color: 'error' })
  }
  finally {
    requesting.value = ''
  }
}

async function assignSelectedDevices() {
  if (!rental.value || deviceAssigning.value || !selectedToAssign.value.length) {
    return
  }
  deviceAssigning.value = true
  try {
    for (const deviceUuid of selectedToAssign.value) {
      await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/devices`, {
        method: 'POST',
        body: { deviceUuid },
      })
    }
    selectedToAssign.value = []
    toast.add({ title: 'Device assigned', color: 'success' })
    await Promise.all([refresh(), refreshDevices()])
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not assign that device.'), color: 'error' })
    await refreshDevices()
  }
  finally {
    deviceAssigning.value = false
  }
}

async function acceptBooking() {
  if (!rental.value || confirming.value) {
    return
  }
  confirming.value = true
  try {
    await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/confirm`, { method: 'POST' })
    toast.add({ title: 'Booking accepted', color: 'success' })
    await refresh()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not accept that booking.'), color: 'error' })
  }
  finally {
    confirming.value = false
  }
}

async function confirmBooking() {
  if (!rental.value || approving.value) {
    return
  }
  approving.value = true
  try {
    await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/approve`, { method: 'POST' })
    toast.add({ title: 'Booking confirmed', color: 'success' })
    await refresh()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not confirm that booking.'), color: 'error' })
  }
  finally {
    approving.value = false
  }
}

async function collectBalance() {
  if (!rental.value || collecting.value) {
    return
  }
  if (!receiptSignPad.value?.hasSignature()) {
    toast.add({ title: 'Sign the receipt before recording payment.', color: 'error' })
    return
  }
  collecting.value = true
  try {
    await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/balance/paid`, {
      method: 'POST',
      body: {
        paymentMethod: paymentMethod.value,
        receivedBySignature: receiptSignPad.value.toDataUrl(),
      },
    })
    toast.add({ title: 'Balance recorded', color: 'success' })
    receiptSignPad.value.clear()
    await refresh()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not record that balance.'), color: 'error' })
  }
  finally {
    collecting.value = false
  }
}

async function markPaid() {
  if (!rental.value || paying.value) {
    return
  }
  if (!receiptSignPad.value?.hasSignature()) {
    toast.add({ title: 'Sign the receipt before recording payment.', color: 'error' })
    return
  }
  const partial = paymentType.value === 'partial'
  const amount = partialAmountValue.value
  if (partial && (amount === null || amount <= 0 || amount >= markPaidDue.value)) {
    toast.add({ title: 'Enter a partial amount less than the full amount due.', color: 'error' })
    return
  }

  paying.value = true
  try {
    await $fetch(`/api/commissioner/rentals/${rental.value.uuid}/paid`, {
      method: 'POST',
      body: {
        paymentMethod: paymentMethod.value,
        paymentType: paymentType.value,
        receivedBySignature: receiptSignPad.value.toDataUrl(),
        ...(partial && amount !== null ? { amount } : {}),
      },
    })
    toast.add({ title: 'Payment recorded', color: 'success' })
    receiptSignPad.value.clear()
    await refresh()
  }
  catch (cause) {
    toast.add({ title: apiErrorMessage(cause, 'We could not record that payment.'), color: 'error' })
  }
  finally {
    paying.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <UButton
      to="/commissioner/rentals"
      color="neutral"
      variant="ghost"
      class="-ml-2"
    >
      Back to rentals
    </UButton>

    <AdminNotice
      v-if="error"
      title="Rental not found"
      description="This rental is not on your account."
    />

    <template v-else-if="rental">
      <section class="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-medium uppercase tracking-wider text-stone-500">Rental request</span>
              <span class="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs font-medium text-stone-700">{{ rental.code }}</span>
              <StatusBadge :status="rental.status" />
            </div>
            <h1 class="mt-2 text-2xl font-semibold tracking-tight break-words text-stone-900">
              {{ equipmentLabel || 'Rental request' }}
            </h1>
            <p class="mt-1 text-sm text-stone-600">
              {{ clientName(rental) }} · {{ formatBookingDateRange(rental.startsOn, rental.endsOn) }}
              <template v-if="sales">
                · {{ sales.days }} day{{ sales.days === 1 ? '' : 's' }}
              </template>
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 lg:justify-end">
            <UButton
              to="#assigned-devices"
              color="neutral"
              :variant="devices?.items.length ? 'soft' : 'outline'"
              icon="i-lucide-qr-code"
            >
              {{ devices?.items.length
                ? `${devices.items.length} device${devices.items.length === 1 ? '' : 's'}`
                : 'Devices' }}
            </UButton>
            <UButton
              v-if="canEdit"
              :to="`/commissioner/bookings/${rental.code}/edit`"
              color="neutral"
              variant="outline"
              icon="i-lucide-pencil"
            >
              Edit booking
            </UButton>
            <UButton
              v-if="latestReceipt"
              :to="`/receipts/${latestReceipt.receiptNumber}`"
              color="neutral"
              variant="ghost"
              icon="i-lucide-receipt"
            >
              Receipt
            </UButton>
            <UButton
              v-if="canAccept"
              icon="i-lucide-check"
              :loading="confirming"
              @click="acceptBooking"
            >
              Accept booking
            </UButton>
            <UButton
              v-if="canConfirm"
              icon="i-lucide-badge-check"
              :loading="approving"
              @click="confirmBooking"
            >
              Confirm booking
            </UButton>
          </div>
        </div>

        <dl class="mt-5 grid gap-4 border-t border-stone-100 pt-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <div class="flex items-start gap-3">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
              <UIcon
                name="i-lucide-calendar-arrow-up"
                class="size-4"
              />
            </span>
            <div class="min-w-0">
              <dt class="text-xs text-stone-500">
                Pickup
              </dt>
              <dd class="mt-0.5 font-medium text-stone-900">
                {{ formatBusinessDateTime(rental.pickupAt) }}
              </dd>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
              <UIcon
                name="i-lucide-calendar-arrow-down"
                class="size-4"
              />
            </span>
            <div class="min-w-0">
              <dt class="text-xs text-stone-500">
                Return
              </dt>
              <dd class="mt-0.5 font-medium text-stone-900">
                {{ formatBusinessDateTime(rental.returnAt) }}
              </dd>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
              <UIcon
                name="i-lucide-wallet"
                class="size-4"
              />
            </span>
            <div class="min-w-0">
              <dt class="text-xs text-stone-500">
                {{ hasPaidPayment ? 'Actual sale' : 'Balance to pay' }}
              </dt>
              <dd class="mt-0.5 font-medium tabular-nums text-stone-900">
                {{ formatMoney(hasPaidPayment && sales ? sales.shopKeeps : balanceToPay) }}
              </dd>
              <dd class="mt-0.5 text-xs tabular-nums text-stone-500">
                <template v-if="totalPaid > 0">
                  {{ formatMoney(totalPaid) }} paid
                  <template v-if="balanceToPay > 0">
                    · {{ formatMoney(balanceToPay) }} left to pay
                  </template>
                </template>
                <template v-else>
                  {{ formatMoney(amountDue(rental)) }} total · not paid yet
                </template>
              </dd>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-600">
              <UIcon
                name="i-lucide-list-checks"
                class="size-4"
              />
            </span>
            <div class="min-w-0">
              <dt class="text-xs text-stone-500">
                Progress
              </dt>
              <dd class="mt-1 flex flex-wrap gap-1.5">
                <span
                  v-for="step in progress"
                  :key="step.label"
                  class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                  :class="step.done ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-100 text-stone-500'"
                >
                  <UIcon
                    :name="step.done ? 'i-lucide-check' : 'i-lucide-circle-dashed'"
                    class="size-3"
                  />
                  {{ step.label }}
                </span>
              </dd>
            </div>
          </div>
        </dl>
      </section>

      <div class="flex flex-col gap-6 xl:grid xl:grid-cols-2 xl:items-start">
        <div class="contents min-w-0 xl:flex xl:flex-col xl:gap-6">
          <section class="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
            <h2 class="flex items-center gap-2 font-medium text-stone-900">
              <UIcon
                name="i-lucide-user"
                class="size-4 text-stone-500"
              />
              Customer
            </h2>
            <div class="mt-4 flex items-start gap-3">
              <AccountAvatar
                :uuid="rental.customer?.uuid"
                :email="clientEmail(rental) || undefined"
                :first-name="rental.customer?.firstName"
                :last-name="rental.customer?.lastName"
                :name="clientName(rental)"
                size="md"
              />
              <div class="min-w-0 space-y-1">
                <p class="font-medium text-stone-900">
                  {{ clientName(rental) }}
                  <VerifiedBadge :uuid="rental.customer?.uuid" />
                </p>
                <p class="flex items-center gap-1.5 break-all text-stone-600">
                  <UIcon
                    name="i-lucide-mail"
                    class="size-3.5 shrink-0 text-stone-400"
                  />
                  {{ clientEmail(rental) || 'No account email' }}
                </p>
                <p
                  v-if="rental.customer?.phone"
                  class="flex items-center gap-1.5 text-stone-600"
                >
                  <UIcon
                    name="i-lucide-phone"
                    class="size-3.5 shrink-0 text-stone-400"
                  />
                  {{ rental.customer.phone }}
                </p>
              </div>
            </div>
            <p
              v-if="rental.notes"
              class="mt-3 text-stone-600"
            >
              {{ rental.notes }}
            </p>
          </section>

          <AdminRentalLateFee
            v-if="showLateFee"
            :rental="rental"
            readonly
          />

          <section
            id="assigned-devices"
            ref="devicesSectionEl"
            class="rounded-2xl border border-stone-200 bg-white p-4 text-sm sm:p-5"
            :class="showFixedAssignBar ? 'pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:pb-5' : ''"
          >
            <div class="flex items-center justify-between gap-2">
              <h2 class="flex min-w-0 items-center gap-2 text-base font-semibold text-stone-900 sm:text-sm sm:font-medium">
                <UIcon
                  name="i-lucide-qr-code"
                  class="size-4 shrink-0 text-stone-500"
                />
                <span class="truncate">Assigned devices</span>
              </h2>
              <UButton
                to="/commissioner/equipment"
                color="neutral"
                variant="ghost"
                size="xs"
                icon="i-lucide-external-link"
                class="shrink-0"
              >
                Devices
              </UButton>
            </div>
            <p
              v-if="devices?.setupRequired"
              class="mt-3 text-sm text-amber-800"
            >
              {{ devices.message }}
            </p>
            <div
              v-else-if="devices?.items.length"
              class="mt-3 space-y-3"
            >
              <ul class="space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-stone-100 sm:divide-y sm:divide-stone-100">
                <li
                  v-for="device in devices.items"
                  :key="device.uuid"
                  class="rounded-xl border border-stone-100 px-3 py-3 sm:rounded-none sm:border-0 sm:px-3 sm:py-2.5"
                >
                  <span class="block truncate text-sm font-semibold text-stone-900 sm:font-medium">
                    {{ device.assetCode }}
                  </span>
                  <span class="mt-0.5 block truncate text-xs text-stone-500">
                    {{ device.product.name }}
                  </span>
                  <span class="mt-0.5 block truncate font-mono text-[11px] tracking-wide text-stone-500 sm:mt-0 sm:inline sm:font-sans sm:text-xs sm:tracking-normal">
                    <span class="hidden sm:inline"> · </span>{{ device.assetCode }}
                  </span>
                </li>
              </ul>
              <p class="text-xs leading-5 text-stone-500">
                Once the rental days are over the unit is free for the next booking, and it stays listed here as a record.
              </p>
            </div>
            <p
              v-else
              class="mt-3 text-stone-600"
            >
              {{ devices?.history.length
                ? 'No device is held by this booking right now.'
                : assignableDevices.length
                  ? 'No devices on this booking yet. Select one or more free units below.'
                  : 'No devices on this booking yet.' }}
            </p>

            <div
              v-if="devices?.history.length"
              class="mt-4 border-t border-stone-100 pt-4"
            >
              <p class="text-base font-semibold text-stone-900 sm:text-sm sm:font-medium sm:text-stone-800">
                Device record
              </p>
              <p class="mt-0.5 text-xs leading-5 text-stone-500">
                Devices used on this booking. They are released, so they can be assigned to other bookings.
              </p>
              <ul class="mt-2 space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-stone-100 sm:divide-y sm:divide-stone-100">
                <li
                  v-for="record in devices.history"
                  :key="record.uuid"
                  class="flex items-start justify-between gap-3 rounded-xl border border-stone-100 px-3 py-3 sm:rounded-none sm:border-0 sm:py-2.5"
                >
                  <span class="min-w-0">
                    <span class="block break-words text-sm font-semibold text-stone-900 sm:font-medium">
                      {{ record.assetCode }}
                    </span>
                    <span class="mt-0.5 block break-words text-xs text-stone-500">
                      {{ record.productName }} · {{ record.assetCode }}
                    </span>
                    <span class="mt-0.5 block text-xs text-stone-500">
                      {{ deviceRecordPeriod(record) }}
                    </span>
                  </span>
                  <span class="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                    Released
                  </span>
                </li>
              </ul>
            </div>

            <div class="mt-4 space-y-3 border-t border-stone-100 pt-4">
              <p
                v-if="!devices?.hostedListing"
                class="text-sm text-stone-600"
              >
                The shop assigns shop devices for this rental. After another commissioner approves a borrow, assign that device here for the customer who booked.
              </p>
              <div
                v-if="assignableDevices.length"
                class="space-y-3"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="text-base font-semibold text-stone-900 sm:text-sm sm:font-medium sm:text-stone-800">
                    Add devices
                  </p>
                  <label class="inline-flex items-center gap-2 text-xs text-stone-600">
                    <input
                      type="checkbox"
                      class="size-4 rounded border-stone-300"
                      :checked="selectedToAssign.length > 0 && selectedToAssign.length === assignableDevices.length"
                      :disabled="deviceAssigning"
                      @change="toggleAssignAll(($event.target as HTMLInputElement).checked)"
                    >
                    Select all free
                  </label>
                </div>
                <ul class="max-h-[min(50vh,20rem)] space-y-1 overflow-y-auto overscroll-contain rounded-xl border border-stone-100 p-1.5 sm:max-h-56 sm:p-2">
                  <li
                    v-for="device in assignableDevices"
                    :key="device.uuid"
                  >
                    <label class="flex cursor-pointer items-start gap-3 rounded-xl px-2.5 py-2.5 hover:bg-stone-50 sm:rounded-lg sm:px-2 sm:py-2">
                      <input
                        type="checkbox"
                        class="mt-1 size-4 shrink-0 rounded border-stone-300"
                        :checked="selectedToAssign.includes(device.uuid)"
                        :disabled="deviceAssigning"
                        @change="toggleAssignSelection(device.uuid, ($event.target as HTMLInputElement).checked)"
                      >
                      <span class="min-w-0 flex-1">
                        <span class="block break-words text-sm font-semibold text-stone-900 sm:font-medium">
                          {{ device.assetCode }}
                        </span>
                        <span class="mt-0.5 block break-words text-xs text-stone-500">
                          {{ device.productName }}
                          <template v-if="device.detail">
                            · {{ device.detail }}
                          </template>
                        </span>
                        <span class="mt-0.5 block break-words font-mono text-[11px] tracking-wide text-stone-500 sm:mt-0 sm:inline sm:font-sans sm:text-xs sm:tracking-normal">
                          <span class="hidden sm:inline"> · </span>{{ device.assetCode }}
                        </span>
                      </span>
                    </label>
                  </li>
                </ul>
                <div class="hidden sm:block">
                  <UButton
                    icon="i-lucide-plus"
                    class="w-auto justify-center"
                    :loading="deviceAssigning"
                    :disabled="!selectedToAssign.length"
                    @click="assignSelectedDevices"
                  >
                    Assign selected ({{ selectedToAssign.length }})
                  </UButton>
                </div>
              </div>
              <p
                v-else-if="devices?.hostedListing && !devices.setupRequired"
                class="text-sm text-stone-600"
              >
                No free registered units for this booking. Assign a device from Equipment, or request to borrow a matching device.
              </p>
            </div>

            <div
              v-if="devices?.canAssign && devices.peers?.length"
              class="mt-4 space-y-3 border-t border-stone-100 pt-4"
            >
              <p class="text-base font-semibold text-stone-900 sm:text-sm sm:font-medium sm:text-stone-800">
                Other commissioners’ devices
              </p>
              <p class="text-sm text-stone-600">
                Request to borrow a matching device. The owner approves before you can assign it.
              </p>
              <ul class="space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-stone-100 sm:divide-y sm:divide-stone-100">
                <li
                  v-for="device in devices.peers"
                  :key="device.uuid"
                  class="flex items-center justify-between gap-3 rounded-xl border border-stone-100 px-3 py-3 sm:rounded-none sm:border-0 sm:px-3 sm:py-2.5"
                >
                  <span class="min-w-0">
                    <span class="block truncate text-sm font-semibold text-stone-900 sm:font-medium">
                      {{ device.assetCode }}
                    </span>
                    <span class="mt-0.5 block truncate text-xs text-stone-500">
                      {{ device.product.name }} · {{ device.commissioner.name }} · {{ device.availability }}
                      <span v-if="device.borrowStatus"> · {{ device.borrowStatus }}</span>
                    </span>
                  </span>
                  <UButton
                    v-if="device.canRequest"
                    size="xs"
                    class="shrink-0"
                    :loading="requesting === device.uuid"
                    @click="requestBorrow(device.uuid)"
                  >
                    Request to borrow
                  </UButton>
                </li>
              </ul>
            </div>
          </section>

          <AdminRentalExtensions
            :rental="rental"
            api-base="/api/commissioner/rentals"
            :can-manage="false"
            @extended="refresh()"
          />

          <AdminRentalFeedback
            v-if="showFeedback"
            class="order-last xl:order-none"
            :rental="rental"
            api-base="/api/commissioner/rentals"
          />
        </div>

        <div class="contents min-w-0 xl:flex xl:flex-col xl:gap-6">
          <section
            id="waiver"
            class="min-w-0 scroll-mt-24 rounded-2xl border border-stone-200 bg-white p-5 text-sm"
          >
            <div class="flex items-center justify-between gap-3">
              <h2 class="flex items-center gap-2 font-medium text-stone-900">
                <UIcon
                  name="i-lucide-file-signature"
                  class="size-4 text-stone-500"
                />
                Rental agreement
              </h2>
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                :class="rental.waiver ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'"
              >
                <UIcon
                  :name="rental.waiver ? 'i-lucide-check' : 'i-lucide-clock'"
                  class="size-3"
                />
                {{ rental.waiver ? 'Signed' : 'Not signed' }}
              </span>
            </div>
            <dl
              v-if="rental.waiver"
              class="mt-3 grid gap-3 sm:grid-cols-2"
            >
              <div>
                <dt class="text-stone-500">
                  Agreement
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  {{ rental.waiver.version.version }}
                </dd>
              </div>
              <div>
                <dt class="text-stone-500">
                  Status
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  Accepted
                </dd>
              </div>
              <div>
                <dt class="text-stone-500">
                  From
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  {{ formatBusinessDateTime(rental.pickupAt) }}
                </dd>
              </div>
              <div>
                <dt class="text-stone-500">
                  To
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  {{ formatBusinessDateTime(rental.returnAt) }}
                </dd>
              </div>
              <div>
                <dt class="text-stone-500">
                  Accepted by
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  {{ rental.waiver.signerName }}
                </dd>
              </div>
              <div>
                <dt class="text-stone-500">
                  Accepted
                </dt>
                <dd class="mt-0.5 text-stone-800">
                  {{ formatBusinessDateTime(rental.waiver.acceptedAt) }}
                </dd>
              </div>
            </dl>
            <div
              v-else
              class="mt-2"
            >
              <p class="text-stone-600">
                No waiver has been accepted on this rental yet.
              </p>
              <AdminWaiverLink
                v-if="canInvite"
                class="mt-4"
                plain
                api-base="/api/commissioner/rentals"
                :rental-uuid="rental.uuid"
                :can-invite="canInvite"
                :waiver="rental.waiver"
              />
            </div>
          </section>

          <section class="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
            <div class="flex items-center justify-between gap-3">
              <h2 class="flex items-center gap-2 font-medium text-stone-900">
                <UIcon
                  name="i-lucide-id-card"
                  class="size-4 text-stone-500"
                />
                Identity documents
              </h2>
              <span
                class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
                :class="rental.identity ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'"
              >
                <UIcon
                  :name="rental.identity ? 'i-lucide-check' : 'i-lucide-clock'"
                  class="size-3"
                />
                {{ rental.identity ? 'Submitted' : 'Missing' }}
              </span>
            </div>
            <p class="mt-2 text-stone-600">
              {{ rental.identity ? 'Submitted for this rental. Identification photos are reviewed by the shop.' : 'Identification photos are reviewed by the shop.' }}
            </p>
          </section>

          <section
            v-if="(rental.walletAmount ?? 0) > 0"
            class="rounded-2xl border border-stone-200 bg-white p-5"
          >
            <h3 class="flex items-center gap-2 text-sm font-medium text-stone-900">
              <UIcon
                name="i-lucide-wallet"
                class="size-4 text-stone-500"
              />
              Wallet amount
            </h3>
            <p class="mt-2 text-sm tabular-nums text-stone-800">
              {{ formatMoney(rental.walletAmount ?? 0) }} applied from the customer wallet
            </p>
          </section>

          <RentalVoucherForm
            v-if="canApplyVoucher"
            class="!rounded-2xl !border-stone-200 !bg-white !shadow-none"
            api-base="/api/commissioner/rentals"
            :rental-uuid="rental.uuid"
            :voucher="rental.voucher"
            :wallet-applied="(rental.walletAmount ?? 0) > 0"
            :editable="true"
            @applied="refresh()"
          />

          <section class="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
            <h2 class="flex items-center gap-2 font-medium text-stone-900">
              <UIcon
                name="i-lucide-wallet"
                class="size-4 text-stone-500"
              />
              Payment
            </h2>
            <p class="mt-3 text-lg font-medium text-stone-900">
              {{ customerPaymentStatus(rental).label }}
            </p>
            <p class="mt-1 text-stone-500">
              {{ commissionerPayoutLabel(rental.commissionStatus, rental.status) }}
            </p>
          </section>

          <section
            v-if="sales"
            class="rounded-2xl border border-stone-200 bg-white p-5"
          >
            <h2 class="flex items-center gap-2 text-sm font-medium text-stone-900">
              <UIcon
                name="i-lucide-package"
                class="size-4 text-stone-500"
              />
              Equipment
            </h2>
            <ul class="mt-3 space-y-2 text-sm text-stone-700">
              <li
                v-for="item in rental.items"
                :key="item.uuid"
              >
                {{ item.quantity > 1 ? `${item.product.name} × ${item.quantity}` : item.product.name }}
              </li>
            </ul>
            <div class="mt-3 rounded-xl bg-[#12201a] p-4 text-white sm:p-5">
              <div class="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p class="text-xs font-medium uppercase tracking-wider text-white/60">
                    Actual sale
                  </p>
                  <p class="mt-1 text-3xl font-semibold tabular-nums">
                    <AdminCount :value="formatMoney(sales.shopKeeps)" />
                  </p>
                </div>
                <p class="text-xs text-white/60">
                  {{ sales?.usesCommissionerPrice ? 'Shop share at the commissioner price' : rental.hostedListing ? 'Shop share after your storefront price' : 'Shop share after commission' }}
                </p>
              </div>
              <dl class="mt-4 grid gap-2 border-t border-white/10 pt-3 text-xs sm:grid-cols-4">
                <div>
                  <dt class="text-white/60">
                    Rent before discounts
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    <AdminCount :value="formatMoney(sales.grossRent)" />
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    Discounts
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    <AdminCount :value="`−${formatMoney(sales.discounts)}`" />
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    {{ rental.hostedListing ? 'Your storefront share' : 'Your commission' }}
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    <AdminCount :value="formatMoney(sales.commission)" />
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    Deposit (not a sale)
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums text-white/70">
                    <AdminCount :value="`${formatMoney(rental.depositAmount)} excluded`" />
                  </dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      </div>

      <section
        v-if="canMarkPaid"
        class="space-y-3 rounded-2xl border border-stone-200 bg-white p-5"
      >
        <h2 class="text-sm font-medium text-stone-900">
          Record payment
        </h2>
        <p class="text-sm text-stone-600">
          Record payment after the waiver is signed and identification is submitted. Amount due: {{ formatMoney(markPaidDue) }}. Sign as {{ receivedByName }}. The receipt prints your name as Received by.
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <label class="block text-sm">
            <span class="mb-1 block text-xs font-medium text-stone-600">Method</span>
            <select
              v-model="paymentMethod"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm capitalize"
            >
              <option
                v-for="method in SHOP_PAYMENT_METHODS"
                :key="method"
                :value="method"
              >
                {{ method }}
              </option>
            </select>
          </label>
          <label class="block text-sm">
            <span class="mb-1 block text-xs font-medium text-stone-600">Type</span>
            <select
              v-model="paymentType"
              class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
            >
              <option value="full">
                Full
              </option>
              <option value="partial">
                Partial
              </option>
            </select>
          </label>
        </div>
        <label
          v-if="paymentType === 'partial'"
          class="block text-sm"
        >
          <span class="mb-1 block text-xs font-medium text-stone-600">Amount paid now</span>
          <input
            v-model="partialAmount"
            type="number"
            min="1"
            class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
          >
        </label>
        <SignaturePad ref="receiptSignPad" />
        <UButton
          class="w-full justify-center sm:w-auto"
          :loading="paying"
          @click="markPaid"
        >
          Record payment
        </UButton>
      </section>

      <section
        v-if="canCollectBalance"
        class="space-y-3 rounded-2xl border border-stone-200 bg-white p-5"
      >
        <h2 class="text-sm font-medium text-stone-900">
          Collect balance
        </h2>
        <p class="text-sm text-stone-600">
          Remaining balance: {{ formatMoney(balanceDue) }}. Sign as {{ receivedByName }}. The receipt prints your name as Received by.
        </p>
        <label class="block text-sm">
          <span class="mb-1 block text-xs font-medium text-stone-600">Method</span>
          <select
            v-model="paymentMethod"
            class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm capitalize"
          >
            <option
              v-for="method in SHOP_PAYMENT_METHODS"
              :key="method"
              :value="method"
            >
              {{ method }}
            </option>
          </select>
        </label>
        <SignaturePad ref="receiptSignPad" />
        <UButton
          class="w-full justify-center sm:w-auto"
          :loading="collecting"
          @click="collectBalance"
        >
          Record balance
        </UButton>
      </section>

      <section
        v-if="canRelease"
        class="rounded-xl border border-amber-200 bg-amber-50 p-5"
      >
        <h3 class="text-sm font-medium text-amber-900">
          Cancel booking
        </h3>
        <p class="mt-1 text-sm text-amber-900">
          Releases the dates and keeps this booking on record.
          <template v-if="hasPaidPayment">
            The {{ formatMoney(paidAmount) }} already paid, including the deposit and down payment, is not refunded and stays in sales.
          </template>
        </p>
        <UButton
          v-if="!cancelOpen"
          class="mt-4"
          color="warning"
          variant="outline"
          @click="cancelOpen = true"
        >
          Cancel booking
        </UButton>
        <div
          v-else
          class="mt-4 space-y-3"
        >
          <label class="block text-sm">
            <span class="mb-1.5 block text-amber-900">Reason (optional)</span>
            <UTextarea
              v-model="cancelReason"
              :rows="2"
              class="w-full"
              :disabled="pending"
            />
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <UButton
              color="warning"
              class="w-full justify-center sm:w-auto"
              :loading="pending"
              @click="cancelBooking"
            >
              Confirm cancel
            </UButton>
            <UButton
              color="neutral"
              variant="ghost"
              class="w-full justify-center sm:w-auto"
              :disabled="pending"
              @click="cancelOpen = false"
            >
              Keep booking
            </UButton>
          </div>
        </div>
      </section>
    </template>

    <Teleport to="body">
      <div
        v-if="showFixedAssignBar"
        class="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur sm:hidden"
      >
        <UButton
          icon="i-lucide-plus"
          size="lg"
          class="w-full justify-center rounded-xl"
          :loading="deviceAssigning"
          :disabled="!selectedToAssign.length"
          @click="assignSelectedDevices"
        >
          Assign selected ({{ selectedToAssign.length }})
        </UButton>
      </div>
    </Teleport>
  </div>
</template>
