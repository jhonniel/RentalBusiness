<script setup lang="ts">
import type { AdminRentalIdentityDetails, PublicRental } from '~/types/rental'
import type { AdminSystemUser } from '~/types/notification'
import type { PublicRegisteredDevice, PublicRentalDeviceRecord } from '~/types/registered-device'
import RentalSaleBadge from '~/components/RentalSaleBadge.vue'
import { formatBookingDate, formatBookingDateRange, formatBusinessDateTime } from '~/utils/datetime'
import { RECEIPT_RECEIVED_BY } from '~/utils/constants'
import { adminRentalBadgeStatus, amountDue, canCancelAdminRental, canCompleteAdminRental, canForceCompleteAdminRental, canMarkAdminRentalPaid, rentalSalesBreakdown, SHOP_PAYMENT_METHODS } from '~/utils/rental'
import { rentalBalanceUnpaid } from '~/utils/rental-balance'
import { canSendFeedback } from '~/utils/feedback'
import { LATE_FEE_OUT_STATUSES } from '~/utils/late-fee'
import { renderWaiverBody } from '~/utils/waiver'
import { personDisplayName } from '~/utils/person'
import { canAssignAdminCommissioner, canModifyAdminRental, canOpenAdminContinue, canResetAdminWaiver, canSendWaiverInvite } from '~/utils/waiver-invite'
import { modalContentFit, MODAL_FOOTER_SAFE } from '~/utils/modal-ui'
import { groupRentalAddonItems } from '~/utils/addon'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

const route = useRoute()
const toast = useToast()
const { formatMoney } = useCurrency()
const identifier = computed(() => String(route.params.id))
const approving = ref(false)
const confirming = ref(false)
const paying = ref(false)
const completing = ref(false)
const forceCompleteOpen = ref(false)
const paymentMethod = ref<(typeof SHOP_PAYMENT_METHODS)[number]>('cash')
const paymentType = ref<'full' | 'partial'>('full')
const partialAmount = ref('')
const receiptSignOpen = ref(false)
const receiptSignError = ref('')
const receiptSignPad = ref<{ toDataUrl: () => string, hasSignature: () => boolean, clear: () => void } | null>(null)
const receiptSignFullscreen = useMediaQuery('(max-width: 639px)')
const deleteOpen = ref(false)
const deletePending = ref(false)
const cancelOpen = ref(false)
const cancelling = ref(false)
const cancelReason = ref('')
const identityDetailsOpen = ref(false)
const identityDetailsPending = ref(false)
const identityDetailsError = ref('')
const identityDetails = ref<AdminRentalIdentityDetails | null>(null)

const [
  { data: rental, error, refresh },
  { data: commissioners },
  {
    data: rentalDevices,
    error: rentalDevicesError,
    refresh: refreshDevices,
  },
] = await Promise.all([
  useFetch<PublicRental>(
    () => `/api/admin/rentals/${identifier.value}`,
  ),
  useFetch<AdminSystemUser[]>('/api/admin/commissioners'),
  useFetch<{
    items: PublicRegisteredDevice[]
    history?: PublicRentalDeviceRecord[]
    ready: boolean
    /** False until the removed-mark SQL is applied: removed devices then still show on the record. */
    removeReady?: boolean
  }>(() => `/api/admin/rentals/${identifier.value}/devices`),
])
const addonGroups = computed(() => groupRentalAddonItems(rental.value?.addons ?? []))

/** Devices that were on this booking and are released now. Kept as a record. */
const deviceRecords = computed(() => rentalDevices.value?.history ?? [])

function deviceRecordPeriod(record: PublicRentalDeviceRecord) {
  const assigned = formatBusinessDateTime(record.assignedAt)
  const released = formatBusinessDateTime(record.releasedAt)
  // Added to a booking that was already over: recorded and released in the same moment.
  return assigned === released
    ? `Recorded ${assigned}`
    : `On this booking ${assigned} to ${released}`
}

const rentalProductUuids = computed(() =>
  [...new Set((rental.value?.items || []).map(item => item.product.uuid))],
)
const rentalProductNames = computed(() =>
  [...new Set((rental.value?.items || []).map(item => item.product.name))],
)

const deviceFetch = useRequestFetch()

/** Free registered units for every product on this booking (not only the first catalog page). */
const {
  data: assignableCatalog,
  refresh: refreshAssignableCatalog,
} = await useAsyncData(
  () => `rental-assignable-devices-${identifier.value}`,
  async () => {
    const uuids = rentalProductUuids.value
    if (!uuids.length) {
      return { items: [] as PublicRegisteredDevice[], ready: true }
    }
    const pages = await Promise.all(uuids.map(productUuid =>
      deviceFetch<{ items: PublicRegisteredDevice[], ready: boolean }>('/api/admin/devices', {
        query: { productUuid, page: 1, pageSize: 50 },
      }),
    ))
    if (pages.some(page => page.ready === false)) {
      return { items: [] as PublicRegisteredDevice[], ready: false }
    }
    const byUuid = new Map<string, PublicRegisteredDevice>()
    for (const page of pages) {
      for (const device of page.items) {
        byUuid.set(device.uuid, device)
      }
    }
    return { items: [...byUuid.values()], ready: true }
  },
  { watch: [rentalProductUuids] },
)

const commissionerUuid = ref(rental.value?.commissioner?.uuid || '')
const assigning = ref(false)
const assignError = ref('')
const selectedToAssign = ref<string[]>([])
const selectedToRemove = ref<string[]>([])
const deviceAssigning = ref(false)
const deviceReleasing = ref(false)
const deviceReleasingUuid = ref<string | null>(null)
const deviceRemoveConfirmOpen = ref(false)
const deviceRemoveConfirmUuids = ref<string[]>([])
const deviceRemoveConfirmTitle = computed(() => {
  const count = deviceRemoveConfirmUuids.value.length
  if (count <= 1) {
    return 'Remove this device?'
  }
  return `Remove ${count} devices?`
})
const deviceRemoveConfirmDescription = computed(() => {
  const count = deviceRemoveConfirmUuids.value.length
  if (rentalDevices.value?.removeReady) {
    return count <= 1
      ? 'This device will be taken off this booking and will no longer be listed here. You can add it again later.'
      : 'These devices will be taken off this booking and will no longer be listed here. You can add them again later.'
  }
  if (count <= 1) {
    return 'This device will be unassigned from the booking. Usage history stays on file.'
  }
  return 'These devices will be unassigned from the booking. Usage history stays on file.'
})

// Taking a released device off this booking's record (wrong unit, or it was never used here).
const recordRemoveTarget = ref<PublicRentalDeviceRecord | null>(null)
const recordRemoveOpen = computed({
  get: () => Boolean(recordRemoveTarget.value),
  set: (open) => {
    if (!open) {
      recordRemoveTarget.value = null
    }
  },
})
const recordRemoving = ref(false)

async function removeDeviceRecord() {
  const record = recordRemoveTarget.value
  if (!record || recordRemoving.value) {
    return
  }
  recordRemoving.value = true
  try {
    await $fetch(`/api/admin/rentals/${identifier.value}/devices/remove`, {
      method: 'POST',
      body: { deviceUuid: record.deviceUuid },
    })
    recordRemoveTarget.value = null
    toast.add({ title: 'Removed from this booking', color: 'success' })
    await refreshRentalDevices()
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    toast.add({ title: payload?.message || 'Could not remove that device', color: 'error' })
  }
  finally {
    recordRemoving.value = false
  }
}

const assignableDevices = computed(() => {
  const assigned = new Set((rentalDevices.value?.items || []).map(item => item.uuid))
  return (assignableCatalog.value?.items || []).filter(device =>
    !assigned.has(device.uuid) && !device.assignment,
  )
})

const devicesSectionEl = ref<HTMLElement | null>(null)
const devicesSectionInView = ref(false)

watch(assignableDevices, (list) => {
  // Skip empty refreshes so a selected device is not wiped mid-load.
  if (!list.length && (assignableCatalog.value?.items?.length || 0) > 0) {
    return
  }
  const allowed = new Set(list.map(device => device.uuid))
  selectedToAssign.value = selectedToAssign.value.filter(uuid => allowed.has(uuid))
})

const showFixedAssignBar = computed(() =>
  assignableDevices.value.length > 0 && devicesSectionInView.value,
)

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

watch(() => rentalDevices.value?.items, (list) => {
  const allowed = new Set((list || []).map(device => device.uuid))
  selectedToRemove.value = selectedToRemove.value.filter(uuid => allowed.has(uuid))
})

function toggleAssignSelection(uuid: string, checked: boolean) {
  if (checked) {
    if (!selectedToAssign.value.includes(uuid)) {
      selectedToAssign.value = [...selectedToAssign.value, uuid]
    }
    return
  }
  selectedToAssign.value = selectedToAssign.value.filter(item => item !== uuid)
}

function toggleRemoveSelection(uuid: string, checked: boolean) {
  if (checked) {
    if (!selectedToRemove.value.includes(uuid)) {
      selectedToRemove.value = [...selectedToRemove.value, uuid]
    }
    return
  }
  selectedToRemove.value = selectedToRemove.value.filter(item => item !== uuid)
}

function toggleAssignAll(checked: boolean) {
  selectedToAssign.value = checked ? assignableDevices.value.map(device => device.uuid) : []
}

function toggleRemoveAll(checked: boolean) {
  selectedToRemove.value = checked
    ? (rentalDevices.value?.items || []).map(device => device.uuid)
    : []
}

async function refreshRentalDevices() {
  await Promise.all([refreshDevices(), refreshAssignableCatalog(), refresh()])
}

function clearIdentityDetails() {
  identityDetailsOpen.value = false
  identityDetailsError.value = ''
  identityDetails.value = null
}

async function onIdentityUploaded() {
  clearIdentityDetails()
  await refresh()
}

async function toggleIdentityDetails() {
  if (!rental.value) {
    return
  }
  if (identityDetailsOpen.value) {
    identityDetailsOpen.value = false
    return
  }

  identityDetailsPending.value = true
  identityDetailsError.value = ''
  try {
    identityDetails.value = await $fetch<AdminRentalIdentityDetails>(
      `/api/admin/rentals/${rental.value.uuid}/identity/details`,
    )
    identityDetailsOpen.value = true
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    identityDetailsError.value = payload?.message || 'We could not read those ID details.'
  }
  finally {
    identityDetailsPending.value = false
  }
}

async function assignRentalDevices() {
  if (!selectedToAssign.value.length || !rental.value) {
    return
  }
  deviceAssigning.value = true
  const rentalCode = rental.value.code
  const uuids = [...selectedToAssign.value]
  let done = 0
  let failed = ''
  try {
    for (const uuid of uuids) {
      try {
        await $fetch(`/api/admin/devices/${uuid}/assign`, {
          method: 'POST',
          body: { rentalCode },
        })
        done += 1
      }
      catch (err) {
        const payload = typeof err === 'object' && err && 'data' in err
          ? (err as { data?: { message?: string } }).data
          : null
        failed = payload?.message || 'Could not assign a device.'
        break
      }
    }
    selectedToAssign.value = []
    await refreshRentalDevices()
    if (done && !failed) {
      toast.add({
        title: done === 1 ? 'Device assigned' : `${done} devices assigned`,
        color: 'success',
      })
    }
    else if (done && failed) {
      toast.add({ title: `${done} assigned, then stopped: ${failed}`, color: 'warning' })
    }
    else {
      toast.add({ title: failed || 'Could not assign devices', color: 'error' })
    }
  }
  finally {
    deviceAssigning.value = false
  }
}

function askReleaseRentalDevice(deviceUuid: string) {
  deviceRemoveConfirmUuids.value = [deviceUuid]
  deviceRemoveConfirmOpen.value = true
}

function askReleaseSelectedRentalDevices() {
  if (!selectedToRemove.value.length) {
    return
  }
  deviceRemoveConfirmUuids.value = [...selectedToRemove.value]
  deviceRemoveConfirmOpen.value = true
}

async function releaseRentalDevice(deviceUuid: string) {
  deviceReleasingUuid.value = deviceUuid
  try {
    await $fetch(`/api/admin/devices/${deviceUuid}/release`, { method: 'POST' })
    selectedToRemove.value = selectedToRemove.value.filter(uuid => uuid !== deviceUuid)
    toast.add({ title: 'Device removed', color: 'success' })
    await refreshRentalDevices()
  }
  catch (err) {
    const payload = typeof err === 'object' && err && 'data' in err
      ? (err as { data?: { message?: string } }).data
      : null
    toast.add({ title: payload?.message || 'Could not remove device', color: 'error' })
  }
  finally {
    deviceReleasingUuid.value = null
  }
}

async function releaseSelectedRentalDevices(uuids: string[]) {
  if (!uuids.length) {
    return
  }
  deviceReleasing.value = true
  let done = 0
  let failed = ''
  try {
    for (const uuid of uuids) {
      try {
        await $fetch(`/api/admin/devices/${uuid}/release`, { method: 'POST' })
        done += 1
      }
      catch (err) {
        const payload = typeof err === 'object' && err && 'data' in err
          ? (err as { data?: { message?: string } }).data
          : null
        failed = payload?.message || 'Could not remove a device.'
        break
      }
    }
    selectedToRemove.value = []
    await refreshRentalDevices()
    if (done && !failed) {
      toast.add({
        title: done === 1 ? 'Device removed' : `${done} devices removed`,
        color: 'success',
      })
    }
    else if (done && failed) {
      toast.add({ title: `${done} removed, then stopped: ${failed}`, color: 'warning' })
    }
    else {
      toast.add({ title: failed || 'Could not remove devices', color: 'error' })
    }
  }
  finally {
    deviceReleasing.value = false
  }
}

async function confirmDeviceRemove() {
  const uuids = [...deviceRemoveConfirmUuids.value]
  if (!uuids.length) {
    deviceRemoveConfirmOpen.value = false
    return
  }
  if (uuids.length === 1) {
    await releaseRentalDevice(uuids[0]!)
  }
  else {
    await releaseSelectedRentalDevices(uuids)
  }
  deviceRemoveConfirmOpen.value = false
  deviceRemoveConfirmUuids.value = []
}

const waiverSnapshot = computed(() => {
  if (!rental.value?.waiver) {
    return ''
  }

  return renderWaiverBody(rental.value.waiver.version.body, rental.value.items)
})

if (error.value?.statusCode === 404) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Rental not found',
  })
}

useSiteMeta({
  title: rental.value ? `Rental ${rental.value.code}` : 'Rental',
  path: `/admin/rentals/${identifier.value}`,
})

const canConfirm = computed(() => rental.value?.status === 'pending')
const canApplyVoucher = computed(() =>
  ['draft', 'pending', 'awaiting_payment'].includes(rental.value?.status ?? ''),
)
const canModify = computed(() => rental.value ? canModifyAdminRental(rental.value) : false)
const canAssignCommissioner = computed(() => rental.value ? canAssignAdminCommissioner(rental.value) : false)
const listedCommissioner = computed(() => {
  const uuid = rental.value?.commissioner?.uuid
  return Boolean(uuid && commissioners.value?.some(person => person.uuid === uuid))
})

watch(rental, (value) => {
  if (assigning.value) {
    return
  }
  commissionerUuid.value = value?.commissioner?.uuid || ''
})

async function assignCommissioner() {
  if (!rental.value) {
    return
  }

  assigning.value = true
  assignError.value = ''
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/commissioner`, {
      method: 'PATCH',
      body: { commissionerUuid: commissionerUuid.value },
    })
    toast.add({
      title: commissionerUuid.value ? 'Commissioner assigned' : 'Commissioner removed',
      color: 'success',
    })
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    assignError.value = payload?.message || 'We could not assign that commissioner.'
  }
  finally {
    assigning.value = false
  }
}
const canInvite = computed(() => rental.value ? canSendWaiverInvite(rental.value) : false)
const canOpenContinue = computed(() => rental.value ? canOpenAdminContinue(rental.value) : false)
const canResetWaiver = computed(() => rental.value ? canResetAdminWaiver(rental.value) : false)
const resetOpen = ref(false)
const resetting = ref(false)
const canMarkPaid = computed(() => rental.value ? canMarkAdminRentalPaid(rental.value) : false)
const canFinish = computed(() => rental.value ? canCompleteAdminRental(rental.value) : false)
const canForceFinish = computed(() => rental.value ? canForceCompleteAdminRental(rental.value) : false)
const canCancel = computed(() => rental.value ? canCancelAdminRental(rental.value) : false)
const showLateFee = computed(() => {
  const fee = rental.value?.lateFee
  return Boolean(fee && (fee.status !== 'none' || fee.uuid || LATE_FEE_OUT_STATUSES.includes(rental.value!.status)))
})
const showFeedback = computed(() => Boolean(rental.value && canSendFeedback(rental.value.status)))
const sales = computed(() => rental.value ? rentalSalesBreakdown(rental.value) : null)
const commissionStatusLabel = computed(() => {
  if (rental.value?.commissionStatus === 'collected') {
    return 'collected'
  }
  if (rental.value?.commissionStatus === 'unclaimed') {
    return 'recorded, unclaimed'
  }
  return 'recorded when the booking is approved'
})
const paidPayment = computed(() => rental.value?.payments.find(payment => payment.status === 'paid' && payment.kind === 'booking')
  ?? rental.value?.payments.find(payment => payment.status === 'paid')
  ?? null)
const hasPaidPayment = computed(() => Boolean(paidPayment.value))
const paidAmount = computed(() => paidPayment.value?.amount ?? 0)
const totalPaid = computed(() => Math.round((rental.value?.payments ?? [])
  .reduce((sum, payment) => {
    if (payment.status === 'paid') {
      return sum + Number(payment.amount)
    }
    return payment.status === 'refunded' && payment.kind === 'refund' ? sum - Number(payment.amount) : sum
  }, 0) * 100) / 100)
const customerName = computed(() => rental.value?.customer
  ? `${rental.value.customer.firstName} ${rental.value.customer.lastName}`.trim()
  : 'Unknown customer')
const equipmentLabel = computed(() => (rental.value?.items ?? [])
  .map(item => item.quantity > 1 ? `${item.product.name} × ${item.quantity}` : item.product.name)
  .join(', '))
const progress = computed(() => rental.value
  ? [
      { label: 'Waiver', done: Boolean(rental.value.waiver) },
      { label: 'ID', done: Boolean(rental.value.identity) },
      { label: 'Payment', done: hasPaidPayment.value || amountDue(rental.value) === 0 },
    ]
  : [])
const sendWaiver = computed(() => route.hash === '#waiver')

onMounted(() => {
  if (sendWaiver.value) {
    document.getElementById('waiver')?.scrollIntoView({ block: 'start' })
  }
})
const canApprove = computed(() =>
  rental.value?.status === 'paid'
  || Boolean(
    rental.value
    && amountDue(rental.value) === 0
    && (rental.value.voucher || (rental.value.walletAmount ?? 0) > 0)
    && rental.value.status === 'awaiting_payment',
  ),
)

async function resetWaiver() {
  if (!rental.value) {
    return
  }

  resetting.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/waiver`, { method: 'DELETE' })
    toast.add({ title: 'Waiver set to unsigned', color: 'success' })
    resetOpen.value = false
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not change that waiver status.',
      color: 'error',
    })
  }
  finally {
    resetting.value = false
  }
}

async function confirmBooking() {
  if (!rental.value) {
    return
  }

  confirming.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/confirm`, { method: 'POST' })
    toast.add({ title: 'Booking confirmed', color: 'success' })
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not confirm that booking.',
      color: 'error',
    })
  }
  finally {
    confirming.value = false
  }
}

async function finishRental(options: { force?: boolean } = {}) {
  if (!rental.value) {
    return
  }

  completing.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/complete`, {
      method: 'POST',
      body: options.force ? { force: true } : {},
    })
    toast.add({
      title: options.force
        ? 'Rental finished early'
        : 'Rental finished and deposit removed from sales',
      color: 'success',
    })
    forceCompleteOpen.value = false
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not finish that rental.',
      color: 'error',
    })
  }
  finally {
    completing.value = false
  }
}

/** Payment Receive collects Total (rent + deposit). */
const markPaidDue = computed(() => rental.value ? amountDue(rental.value) : 0)
const markPaidTotal = computed(() => rental.value ? amountDue(rental.value) : 0)
const balanceToPay = computed(() => {
  if (!rental.value) {
    return 0
  }
  const extensionDue = Math.max(0, rental.value.pendingExtensionAmount ?? 0)
  const balanceDue = rentalBalanceUnpaid(rental.value.paymentBalance)
  if (balanceDue > 0 || extensionDue > 0) {
    return Math.round((balanceDue + extensionDue) * 100) / 100
  }
  if (hasPaidPayment.value) {
    return 0
  }
  return markPaidDue.value
})
const partialAmountValue = computed(() => {
  // type=number v-model can be a number; always coerce before trim.
  const raw = String(partialAmount.value ?? '').trim().replace(/,/g, '')
  if (!raw) {
    return null
  }
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
})

function openReceiptSign() {
  if (!rental.value || paying.value) {
    return
  }

  const partial = paymentType.value === 'partial'
  const amount = partialAmountValue.value
  if (partial) {
    if (amount === null || amount <= 0) {
      toast.add({ title: 'Enter how much the customer paid.', color: 'error' })
      return
    }
    if (amount >= markPaidDue.value) {
      toast.add({ title: 'For a partial payment, enter less than the full amount due.', color: 'error' })
      return
    }
  }

  receiptSignError.value = ''
  receiptSignPad.value?.clear()
  receiptSignOpen.value = true
}

async function markPaid() {
  if (!rental.value || paying.value) {
    return
  }

  if (!receiptSignPad.value?.hasSignature()) {
    receiptSignError.value = 'Sign above Received by before recording payment.'
    return
  }

  const partial = paymentType.value === 'partial'
  const amount = partialAmountValue.value
  const receivedBySignature = receiptSignPad.value.toDataUrl()

  paying.value = true
  receiptSignError.value = ''
  try {
    const updated = await $fetch<PublicRental>(`/api/admin/rentals/${rental.value.uuid}/paid`, {
      method: 'POST',
      body: {
        paymentMethod: paymentMethod.value,
        paymentType: paymentType.value,
        receivedBySignature,
        ...(partial && amount !== null ? { amount } : {}),
      },
    })
    const balanceLeft = rentalBalanceUnpaid(updated.paymentBalance)
    const customerEmail = updated.customer?.email?.trim() || ''
    const walkInEmail = !customerEmail
      || (customerEmail.toLowerCase().startsWith('booking.') && customerEmail.toLowerCase().endsWith('@guests.jryrentals.online'))
    toast.add({
      title: balanceLeft > 0 ? 'Partial payment recorded' : 'Payment recorded as a sale',
      description: balanceLeft > 0
        ? `${formatMoney(balanceLeft)} stays as Balance unpaid.`
        : walkInEmail
          ? 'Receipt was issued. No customer email on file, so nothing was emailed.'
          : undefined,
      color: 'success',
    })
    paymentType.value = 'full'
    partialAmount.value = ''
    receiptSignOpen.value = false
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    receiptSignError.value = payload?.message || 'We could not record that payment.'
    toast.add({
      title: payload?.message || 'We could not record that payment.',
      color: 'error',
    })
  }
  finally {
    paying.value = false
  }
}

async function approve() {
  if (!rental.value) {
    return
  }

  approving.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/approve`, { method: 'POST' })
    toast.add({ title: 'Rental approved', color: 'success' })
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not approve that rental.',
      color: 'error',
    })
  }
  finally {
    approving.value = false
  }
}

async function cancelBooking() {
  if (!rental.value) {
    return
  }

  cancelling.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}/cancel`, {
      method: 'POST',
      body: { reason: cancelReason.value },
    })
    toast.add({ title: 'Booking cancelled', color: 'success' })
    cancelOpen.value = false
    cancelReason.value = ''
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not cancel that booking.',
      color: 'error',
    })
  }
  finally {
    cancelling.value = false
  }
}

async function removeRental() {
  if (!rental.value) {
    return
  }

  deletePending.value = true
  try {
    await $fetch(`/api/admin/rentals/${rental.value.uuid}`, { method: 'DELETE' })
    toast.add({ title: 'Rental deleted', color: 'success' })
    await navigateTo('/admin/rentals')
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not delete that rental.',
      color: 'error',
    })
  }
  finally {
    deletePending.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <UButton
      to="/admin/rentals"
      color="neutral"
      variant="ghost"
      class="-ml-2"
    >
      Back to rentals
    </UButton>

    <AdminNotice
      v-if="error?.statusCode === 503"
      title="Rentals are not connected"
      description="Add live Supabase credentials to manage this request."
    />

    <template v-else-if="rental">
      <section class="rounded-2xl border border-stone-200 bg-white p-5 sm:p-6">
        <div class="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-xs font-medium uppercase tracking-wider text-stone-500">Rental request</span>
              <span class="rounded-md bg-stone-100 px-2 py-0.5 font-mono text-xs font-medium text-stone-700">{{ rental.code }}</span>
              <StatusBadge
                :status="adminRentalBadgeStatus(rental)"
                :color="adminRentalBadgeStatus(rental) === 'active' ? 'info' : undefined"
              />
            </div>
            <h2 class="mt-2 text-2xl font-semibold tracking-tight break-words text-stone-900">
              {{ equipmentLabel || 'Rental request' }}
            </h2>
            <p class="mt-1 text-sm text-stone-600">
              {{ customerName }} · {{ formatBookingDateRange(rental.startsOn, rental.endsOn) }}<template v-if="sales">
                · {{ sales.days }} day{{ sales.days === 1 ? '' : 's' }}
              </template>
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 lg:justify-end">
            <UButton
              to="#assigned-devices"
              color="neutral"
              :variant="(rental.assignedDeviceCount || rentalDevices?.items?.length) ? 'soft' : 'outline'"
              icon="i-lucide-qr-code"
            >
              {{ (rentalDevices?.items?.length || rental.assignedDeviceCount || 0) > 0
                ? `${rentalDevices?.items?.length || rental.assignedDeviceCount} device${(rentalDevices?.items?.length || rental.assignedDeviceCount) === 1 ? '' : 's'}`
                : 'Devices' }}
            </UButton>
            <UButton
              v-if="rental.receipts[0]"
              :to="`/receipts/${rental.receipts[0].receiptNumber}`"
              color="neutral"
              variant="ghost"
              icon="i-lucide-receipt"
            >
              Receipt
            </UButton>
            <UButton
              v-if="canOpenContinue"
              :to="`/admin/rentals/${rental.uuid}/continue`"
              color="neutral"
              variant="outline"
              icon="i-lucide-pencil"
            >
              {{ canModify && rental.status !== 'draft' ? 'Edit booking' : 'Continue form' }}
            </UButton>
            <UButton
              v-if="canConfirm"
              icon="i-lucide-check"
              :loading="confirming"
              @click="confirmBooking"
            >
              Confirm booking
            </UButton>
            <!-- Desktop: compact control like before -->
            <div
              v-if="canMarkPaid"
              class="hidden items-center gap-1 rounded-lg border border-stone-200 bg-stone-50 p-1 sm:flex"
            >
              <select
                v-model="paymentMethod"
                class="h-8 rounded-md border-0 bg-transparent py-0 pr-8 pl-2 text-sm text-stone-800 focus:ring-0"
                aria-label="Payment method"
                :disabled="paying"
              >
                <option
                  v-for="method in SHOP_PAYMENT_METHODS"
                  :key="method"
                  :value="method"
                >
                  {{ method === 'gcash' ? 'GCash' : method === 'maya' ? 'Maya' : method === 'bank' ? 'Bank' : 'Cash' }}
                </option>
              </select>
              <select
                v-model="paymentType"
                class="h-8 rounded-md border-0 bg-transparent py-0 pr-8 pl-2 text-sm text-stone-800 focus:ring-0"
                aria-label="Payment type"
                :disabled="paying"
              >
                <option value="full">
                  Full
                </option>
                <option value="partial">
                  Partial
                </option>
              </select>
              <input
                v-if="paymentType === 'partial'"
                v-model="partialAmount"
                type="text"
                inputmode="decimal"
                autocomplete="off"
                :placeholder="`of ${markPaidDue}`"
                class="h-8 w-28 rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800 tabular-nums focus:border-stone-300 focus:outline-none focus:ring-0"
                aria-label="Amount the customer paid"
                :disabled="paying"
              >
              <span
                v-if="canMarkPaid"
                class="hidden px-1 text-xs tabular-nums text-stone-500 lg:inline"
              >
                Pay {{ formatMoney(markPaidDue) }}
              </span>
              <UButton
                type="button"
                size="sm"
                icon="i-lucide-wallet"
                :loading="paying"
                :disabled="paying"
                @click="openReceiptSign"
              >
                Payment Receive
              </UButton>
            </div>
            <UButton
              v-if="canApprove"
              icon="i-lucide-badge-check"
              :loading="approving"
              @click="approve"
            >
              Approve
            </UButton>
            <UButton
              v-if="canFinish"
              icon="i-lucide-flag"
              :loading="completing"
              @click="finishRental()"
            >
              Mark rental done
            </UButton>
            <UButton
              v-else-if="canForceFinish"
              icon="i-lucide-flag"
              color="neutral"
              variant="outline"
              :loading="completing"
              @click="forceCompleteOpen = true"
            >
              Mark rental done early
            </UButton>
          </div>
        </div>

        <!-- Mobile: full-width fields, 16px text so iOS does not zoom -->
        <div
          v-if="canMarkPaid"
          class="mt-4 space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-3 sm:hidden"
        >
          <div class="rounded-md bg-white px-3 py-2 text-sm tabular-nums text-stone-700">
            <div class="flex justify-between gap-2">
              <span class="text-stone-500">Total (rent + deposit)</span>
              <span>{{ formatMoney(markPaidTotal) }}</span>
            </div>
            <div class="mt-1 flex justify-between gap-2 border-t border-stone-100 pt-1 font-medium text-stone-900">
              <span>Balance to pay</span>
              <span>{{ formatMoney(markPaidDue) }}</span>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <select
              v-model="paymentMethod"
              class="h-11 w-full rounded-md border border-stone-200 bg-white px-3 text-base text-stone-800 focus:border-stone-300 focus:outline-none focus:ring-0"
              aria-label="Payment method"
              :disabled="paying"
            >
              <option
                v-for="method in SHOP_PAYMENT_METHODS"
                :key="method"
                :value="method"
              >
                {{ method === 'gcash' ? 'GCash' : method === 'maya' ? 'Maya' : method === 'bank' ? 'Bank' : 'Cash' }}
              </option>
            </select>
            <select
              v-model="paymentType"
              class="h-11 w-full rounded-md border border-stone-200 bg-white px-3 text-base text-stone-800 focus:border-stone-300 focus:outline-none focus:ring-0"
              aria-label="Payment type"
              :disabled="paying"
            >
              <option value="full">
                Full
              </option>
              <option value="partial">
                Partial
              </option>
            </select>
          </div>
          <input
            v-if="paymentType === 'partial'"
            v-model="partialAmount"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            placeholder="Amount paid"
            class="h-11 w-full rounded-md border border-stone-200 bg-white px-3 text-base text-stone-800 tabular-nums focus:border-stone-300 focus:outline-none focus:ring-0"
            aria-label="Amount the customer paid"
            :disabled="paying"
          >
          <UButton
            type="button"
            class="w-full justify-center"
            icon="i-lucide-wallet"
            :loading="paying"
            :disabled="paying"
            @click="openReceiptSign"
          >
            Payment Receive
          </UButton>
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
                  {{ formatMoney(markPaidTotal) }} total · not paid yet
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

      <AdminRentalBalance
        :rental="rental"
        @changed="refresh"
      />

      <div class="flex flex-col gap-6 xl:grid xl:grid-cols-2 xl:items-start">
        <div class="contents xl:flex xl:flex-col xl:gap-6">
          <section class="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
            <h3 class="flex items-center gap-2 font-medium text-stone-900">
              <UIcon
                name="i-lucide-user"
                class="size-4 text-stone-500"
              />
              Customer
            </h3>
            <div class="mt-4 flex items-start gap-3">
              <AccountAvatar
                :uuid="rental.customer?.uuid"
                :email="rental.customer?.email"
                :first-name="rental.customer?.firstName"
                :last-name="rental.customer?.lastName"
                :name="customerName"
                size="md"
              />
              <div class="min-w-0 space-y-1">
                <p class="font-medium text-stone-900">
                  {{ customerName }}
                  <VerifiedBadge :uuid="rental.customer?.uuid" />
                </p>
                <p class="flex items-center gap-1.5 break-all text-stone-600">
                  <UIcon
                    name="i-lucide-mail"
                    class="size-3.5 shrink-0 text-stone-400"
                  />
                  {{ rental.customer?.email || 'No account email' }}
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
              v-if="rental.commissioner && !canAssignCommissioner"
              class="mt-3 text-stone-700"
            >
              Commissioner {{ personDisplayName(rental.commissioner) }}
              · {{ rental.hostedListing ? 'storefront share' : 'commission' }} {{ formatMoney(rental.commissionAmount || 0) }}
            </p>
            <div
              v-if="canAssignCommissioner"
              class="mt-5 space-y-2 border-t border-stone-100 pt-4"
            >
              <label class="block">
                <span class="mb-1.5 block text-stone-700">Commissioner</span>
                <select
                  v-model="commissionerUuid"
                  class="h-10 w-full rounded-md border border-stone-200 bg-white px-2 text-sm text-stone-800"
                  :disabled="assigning"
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
              </label>
              <p
                v-if="rental.commissioner"
                class="text-stone-600"
              >
                Commission {{ formatMoney(rental.commissionAmount || 0) }}
                <span v-if="rental.commissionPerDay">
                  · {{ formatMoney(rental.commissionPerDay) }} per day
                </span>
              </p>
              <p class="text-xs text-stone-500">
                Assigning a commissioner on a shop booking records commission per day. Storefront bookings keep the commissioner listed price, and the shop keeps only the commissioner price.
              </p>
              <p
                v-if="assignError"
                class="text-sm text-red-800"
              >
                {{ assignError }}
              </p>
              <UButton
                class="w-full justify-center sm:w-auto"
                :loading="assigning"
                @click="assignCommissioner"
              >
                Save commissioner
              </UButton>
            </div>
          </section>

          <AdminRentalLateFee
            v-if="showLateFee"
            :rental="rental"
            @changed="refresh"
          />

          <section
            v-if="rentalDevices?.ready !== false"
            id="assigned-devices"
            ref="devicesSectionEl"
            class="rounded-2xl border border-stone-200 bg-white p-4 text-sm sm:p-5"
            :class="showFixedAssignBar ? 'pb-[calc(5.75rem+env(safe-area-inset-bottom))] sm:pb-5' : ''"
          >
            <div class="flex items-center justify-between gap-2">
              <h3 class="flex min-w-0 items-center gap-2 text-base font-semibold text-stone-900 sm:text-sm sm:font-medium">
                <UIcon
                  name="i-lucide-qr-code"
                  class="size-4 shrink-0 text-stone-500"
                />
                <span class="truncate">Assigned devices</span>
              </h3>
              <UButton
                :to="`/admin/registered-devices?rental=${encodeURIComponent(rental.code)}`"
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
              v-if="rentalDevicesError"
              class="mt-3 text-sm text-red-700"
            >
              Assigned devices could not be loaded. Refresh the page, then try again.
            </p>
            <div
              v-else-if="rentalDevices?.items?.length"
              class="mt-3 space-y-3"
            >
              <div class="flex items-center justify-between gap-2">
                <label class="inline-flex min-w-0 items-center gap-2 text-xs text-stone-600">
                  <input
                    type="checkbox"
                    class="size-4 shrink-0 rounded border-stone-300"
                    :checked="selectedToRemove.length > 0 && selectedToRemove.length === rentalDevices.items.length"
                    :disabled="deviceReleasing || Boolean(deviceReleasingUuid)"
                    @change="toggleRemoveAll(($event.target as HTMLInputElement).checked)"
                  >
                  <span class="truncate">Select all</span>
                </label>
                <UButton
                  color="error"
                  variant="outline"
                  size="xs"
                  icon="i-lucide-trash-2"
                  class="shrink-0"
                  :loading="deviceReleasing"
                  :disabled="!selectedToRemove.length || Boolean(deviceReleasingUuid)"
                  @click="askReleaseSelectedRentalDevices"
                >
                  Remove ({{ selectedToRemove.length }})
                </UButton>
              </div>
              <ul class="space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-stone-100 sm:divide-y sm:divide-stone-100">
                <li
                  v-for="device in rentalDevices.items"
                  :key="device.uuid"
                  class="rounded-xl border border-stone-100 px-3 py-3 sm:rounded-none sm:border-0 sm:px-3 sm:py-2.5"
                >
                  <div class="flex items-center gap-2.5">
                    <label class="flex min-w-0 flex-1 items-center gap-2.5">
                      <input
                        type="checkbox"
                        class="size-4 shrink-0 rounded border-stone-300"
                        :checked="selectedToRemove.includes(device.uuid)"
                        :disabled="deviceReleasing || Boolean(deviceReleasingUuid)"
                        @change="toggleRemoveSelection(device.uuid, ($event.target as HTMLInputElement).checked)"
                      >
                      <span class="min-w-0">
                        <span class="block truncate text-sm font-semibold text-stone-900 sm:font-medium">
                          {{ device.label || device.assetCode }}
                        </span>
                        <span class="mt-0.5 block truncate text-xs text-stone-500">
                          {{ device.product.name }}
                        </span>
                        <span class="mt-0.5 block truncate font-mono text-[11px] tracking-wide text-stone-500 sm:mt-0 sm:inline sm:font-sans sm:text-xs sm:tracking-normal">
                          <span class="hidden sm:inline"> · </span>{{ device.assetCode }}
                        </span>
                      </span>
                    </label>
                    <div class="flex shrink-0 items-center gap-1.5">
                      <NuxtLink
                        :to="`/admin/registered-devices?device=${device.uuid}`"
                        class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-700 hover:bg-stone-200"
                        aria-label="Edit device"
                      >
                        <UIcon
                          name="i-lucide-pencil"
                          class="size-4"
                        />
                      </NuxtLink>
                      <button
                        type="button"
                        class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                        aria-label="Remove device"
                        :disabled="deviceReleasing || deviceReleasingUuid === device.uuid"
                        @click="askReleaseRentalDevice(device.uuid)"
                      >
                        <UIcon
                          :name="deviceReleasingUuid === device.uuid ? 'i-lucide-loader-circle' : 'i-lucide-trash-2'"
                          class="size-4"
                          :class="deviceReleasingUuid === device.uuid ? 'animate-spin' : ''"
                        />
                      </button>
                    </div>
                  </div>
                </li>
              </ul>
              <p class="text-xs leading-5 text-stone-500">
                You can remove devices anytime after saving. Once the rental days are over the unit is free for the next booking, and it stays listed here as a record.
              </p>
            </div>
            <p
              v-else-if="!rentalDevicesError"
              class="mt-3 text-stone-600"
            >
              {{ deviceRecords.length
                ? 'No device is held by this booking right now.'
                : 'No devices on this booking yet. Select one or more free units below.' }}
            </p>

            <div
              v-if="deviceRecords.length && !rentalDevicesError"
              class="mt-4 border-t border-stone-100 pt-4"
            >
              <p class="text-base font-semibold text-stone-900 sm:text-sm sm:font-medium sm:text-stone-800">
                Device record
              </p>
              <p class="mt-0.5 text-xs leading-5 text-stone-500">
                Devices used on this booking. They are released, so they can be assigned to other bookings.
                {{ rentalDevices?.removeReady
                  ? 'Remove one that does not belong here.'
                  : 'To remove one that does not belong here, first run supabase/migrations/20261208130000_device_assignment_removed.sql in the Supabase SQL editor.' }}
              </p>
              <ul class="mt-2 space-y-2 sm:space-y-0 sm:overflow-hidden sm:rounded-xl sm:border sm:border-stone-100 sm:divide-y sm:divide-stone-100">
                <li
                  v-for="record in deviceRecords"
                  :key="record.uuid"
                  class="flex items-start justify-between gap-3 rounded-xl border border-stone-100 px-3 py-3 sm:rounded-none sm:border-0 sm:py-2.5"
                >
                  <span class="min-w-0">
                    <NuxtLink
                      :to="`/admin/registered-devices?device=${record.deviceUuid}`"
                      class="block break-words text-sm font-semibold text-stone-900 hover:underline sm:font-medium"
                    >
                      {{ record.label || record.assetCode }}
                    </NuxtLink>
                    <span class="mt-0.5 block break-words text-xs text-stone-500">
                      {{ record.productName }} · {{ record.assetCode }}
                    </span>
                    <span class="mt-0.5 block text-xs text-stone-500">
                      {{ deviceRecordPeriod(record) }}
                    </span>
                  </span>
                  <span class="flex shrink-0 items-center gap-1.5">
                    <span class="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600">
                      Released
                    </span>
                    <button
                      v-if="rentalDevices?.removeReady"
                      type="button"
                      class="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                      :aria-label="`Remove ${record.label || record.assetCode} from this booking`"
                      :disabled="recordRemoving"
                      @click="recordRemoveTarget = record"
                    >
                      <UIcon
                        name="i-lucide-trash-2"
                        class="size-4"
                      />
                    </button>
                  </span>
                </li>
              </ul>
            </div>

            <div class="mt-4 space-y-3 border-t border-stone-100 pt-4">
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
                          {{ device.label || device.assetCode }}
                        </span>
                        <span class="mt-0.5 block break-words text-xs text-stone-500">
                          {{ device.product.name }}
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
                    @click="assignRentalDevices"
                  >
                    Assign selected ({{ selectedToAssign.length }})
                  </UButton>
                </div>
              </div>

              <div
                v-else
                class="space-y-2"
              >
                <p class="text-sm text-stone-600">
                  <template v-if="assignableCatalog?.ready === false">
                    Paste the registered devices SQL in Supabase, then refresh.
                  </template>
                  <template v-else-if="rentalProductNames.length">
                    No free registered units for
                    {{ rentalProductNames.join(', ') }}.
                    Register a device for that product first, then assign it here.
                  </template>
                  <template v-else>
                    This booking has no products to match devices against.
                  </template>
                </p>
                <UButton
                  :to="`/admin/registered-devices?rental=${encodeURIComponent(rental.code)}`"
                  icon="i-lucide-plus"
                  size="sm"
                  class="w-full justify-center sm:w-auto"
                >
                  Register / assign devices
                </UButton>
              </div>
            </div>
          </section>

          <AdminRentalExtensions
            :rental="rental"
            @extended="refresh"
          />

          <AdminRentalFeedback
            v-if="showFeedback"
            class="order-last xl:order-none"
            :rental="rental"
          />
        </div>

        <div class="contents xl:flex xl:flex-col xl:gap-6">
          <section
            id="waiver"
            class="min-w-0 rounded-2xl border border-stone-200 bg-white p-5 text-sm"
          >
            <div class="flex items-center justify-between gap-3">
              <h3 class="flex items-center gap-2 font-medium text-stone-900">
                <UIcon
                  name="i-lucide-file-signature"
                  class="size-4 text-stone-500"
                />
                Rental agreement
              </h3>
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
            <p
              v-if="sendWaiver && canInvite"
              class="mt-2 text-stone-600"
            >
              This booking is saved. Copy the waiver link from the confirmation, or create one here. The customer fills any missing name, email, phone, and ID photos before they can sign.
            </p>
            <template v-if="rental.waiver">
              <dl class="mt-3 grid gap-3 sm:grid-cols-2">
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
                  <div
                    v-if="canResetWaiver"
                    class="mt-3 flex flex-wrap items-center gap-2"
                  >
                    <template v-if="!resetOpen">
                      <UButton
                        color="neutral"
                        variant="outline"
                        size="sm"
                        :disabled="resetting"
                        @click="resetOpen = true"
                      >
                        Change status to unsigned
                      </UButton>
                    </template>
                    <template v-else>
                      <p class="text-sm text-stone-600">
                        Remove this signature so they can agree and sign again?
                      </p>
                      <UButton
                        color="error"
                        size="sm"
                        :loading="resetting"
                        @click="resetWaiver"
                      >
                        Confirm unsigned
                      </UButton>
                      <UButton
                        color="neutral"
                        variant="ghost"
                        size="sm"
                        :disabled="resetting"
                        @click="resetOpen = false"
                      >
                        Cancel
                      </UButton>
                    </template>
                  </div>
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
                    Email
                  </dt>
                  <dd class="mt-0.5 break-all text-stone-800">
                    {{ rental.waiver.signerEmail || 'Not recorded' }}
                  </dd>
                </div>
                <div>
                  <dt class="text-stone-500">
                    Mobile
                  </dt>
                  <dd class="mt-0.5 text-stone-800">
                    {{ rental.waiver.signerPhone || rental.customer?.phone || 'Not recorded' }}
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
                <div>
                  <dt class="text-stone-500">
                    Privacy Policy
                  </dt>
                  <dd class="mt-0.5 text-stone-800">
                    {{ rental.waiver.privacyPolicyVersion || 'Not recorded' }}
                  </dd>
                </div>
                <div>
                  <dt class="text-stone-500">
                    Terms & Conditions
                  </dt>
                  <dd class="mt-0.5 text-stone-800">
                    {{ rental.waiver.termsVersion || 'Not recorded' }}
                  </dd>
                </div>
              </dl>
              <details class="mt-4">
                <summary class="cursor-pointer text-sm font-medium text-lumen-700">
                  View agreement snapshot
                </summary>
                <WaiverAgreementText
                  class="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg border border-stone-100 bg-stone-50 p-3 text-xs leading-5 text-stone-700"
                  :text="waiverSnapshot"
                />
              </details>
              <AdminSignedWaiverLink
                class="mt-4"
                :rental-uuid="rental.uuid"
              />
            </template>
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
                :rental-uuid="rental.uuid"
                :can-invite="canInvite"
                :waiver="rental.waiver"
              />
            </div>
          </section>

          <section class="rounded-2xl border border-stone-200 bg-white p-5 text-sm">
            <div class="flex items-center justify-between gap-3">
              <h3 class="flex items-center gap-2 font-medium text-stone-900">
                <UIcon
                  name="i-lucide-id-card"
                  class="size-4 text-stone-500"
                />
                Identity documents
              </h3>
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
            <template v-if="rental.identity">
              <p class="mt-2 text-stone-600">
                Submitted for this rental.
              </p>
              <div class="mt-4 grid gap-4 sm:grid-cols-2">
                <figure>
                  <figcaption class="mb-2 text-stone-500">
                    Government ID
                  </figcaption>
                  <img
                    v-if="rental.identity.governmentIdUrl"
                    :src="rental.identity.governmentIdUrl"
                    alt="Government ID"
                    class="max-h-72 w-full rounded-lg border border-stone-100 object-contain bg-stone-50"
                  >
                  <p
                    v-else
                    class="text-stone-500"
                  >
                    Image is not available.
                  </p>
                </figure>
                <figure>
                  <figcaption class="mb-2 text-stone-500">
                    Selfie with ID
                  </figcaption>
                  <img
                    v-if="rental.identity.selfieUrl"
                    :src="rental.identity.selfieUrl"
                    alt="Selfie holding government ID"
                    class="max-h-72 w-full rounded-lg border border-stone-100 object-contain bg-stone-50"
                  >
                  <p
                    v-else
                    class="text-stone-500"
                  >
                    Image is not available.
                  </p>
                </figure>
              </div>
              <div class="mt-4">
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  size="sm"
                  :loading="identityDetailsPending"
                  @click="toggleIdentityDetails"
                >
                  {{ identityDetailsOpen ? 'Hide details' : 'Show details' }}
                </UButton>
                <p
                  v-if="identityDetailsError"
                  class="mt-2 text-sm text-red-700"
                >
                  {{ identityDetailsError }}
                </p>
                <dl
                  v-if="identityDetailsOpen && identityDetails"
                  class="mt-3 grid gap-2 rounded-xl border border-stone-100 bg-stone-50 p-3 sm:grid-cols-2"
                >
                  <div>
                    <dt class="text-xs text-stone-500">
                      Name
                    </dt>
                    <dd class="mt-0.5 text-stone-900">
                      {{ identityDetails.name || 'Not found' }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs text-stone-500">
                      Age
                    </dt>
                    <dd class="mt-0.5 text-stone-900">
                      {{ identityDetails.age ?? 'Not found' }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs text-stone-500">
                      Birthday
                    </dt>
                    <dd class="mt-0.5 text-stone-900">
                      {{ identityDetails.birthday ? formatBookingDate(identityDetails.birthday) : 'Not found' }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs text-stone-500">
                      ID number
                    </dt>
                    <dd class="mt-0.5 break-words text-stone-900">
                      {{ identityDetails.idNumber || 'Not found' }}
                    </dd>
                  </div>
                  <div class="sm:col-span-2">
                    <dt class="text-xs text-stone-500">
                      Address
                    </dt>
                    <dd class="mt-0.5 text-stone-900">
                      {{ identityDetails.address || 'Not found' }}
                    </dd>
                  </div>
                </dl>
              </div>
            </template>
            <p
              v-else
              class="mt-2 text-stone-600"
            >
              No government ID or selfie has been submitted yet.
            </p>
            <AdminIdentityUpload
              class="mt-4"
              plain
              :rental="rental"
              @uploaded="onIdentityUploaded"
            />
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
            admin
            :rental-uuid="rental.uuid"
            :voucher="rental.voucher"
            :wallet-applied="(rental.walletAmount ?? 0) > 0"
            :editable="true"
            @applied="refresh()"
          />

          <section class="rounded-2xl border border-stone-200 bg-white p-5">
            <h3 class="flex items-center gap-2 text-sm font-medium text-stone-900">
              <UIcon
                name="i-lucide-package"
                class="size-4 text-stone-500"
              />
              Equipment
            </h3>
            <div
              v-if="sales"
              class="mt-3 rounded-xl bg-[#12201a] p-4 text-white sm:p-5"
            >
              <div class="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p class="text-xs font-medium uppercase tracking-wider text-white/60">
                    Actual sale
                  </p>
                  <p class="mt-1 text-3xl font-semibold tabular-nums">
                    {{ formatMoney(sales.shopKeeps) }}
                  </p>
                </div>
                <p class="text-xs text-white/60">
                  {{ sales.usesCommissionerPrice ? 'Commissioner price after less and voucher' : 'What the shop keeps from this booking' }}
                </p>
              </div>
              <dl class="mt-4 grid gap-2 border-t border-white/10 pt-3 text-xs sm:grid-cols-4">
                <div>
                  <dt class="text-white/60">
                    Rent before discounts
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    {{ formatMoney(sales.grossRent) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    Discounts
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    −{{ formatMoney(sales.discounts) }}
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    Commissions
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums">
                    <template v-if="sales.commissionOnSale > 0">
                      −{{ formatMoney(sales.commission) }}
                    </template>
                    <template v-else>
                      {{ formatMoney(sales.commission) }} when fully paid and confirmed
                    </template>
                  </dd>
                </div>
                <div>
                  <dt class="text-white/60">
                    Deposit (not a sale)
                  </dt>
                  <dd class="mt-0.5 text-sm font-medium tabular-nums text-white/70">
                    {{ formatMoney(rental.depositAmount) }} excluded
                  </dd>
                </div>
              </dl>
              <p
                v-if="sales.pendingExtension > 0"
                class="mt-3 text-xs text-amber-200"
              >
                Unpaid extension of {{ formatMoney(sales.pendingExtension) }} is not counted until it is paid.
              </p>
              <p
                v-if="sales.pendingBalance > 0"
                class="mt-3 text-xs text-amber-200"
              >
                Unpaid balance of {{ formatMoney(sales.pendingBalance) }} is not counted until it is marked paid.
              </p>
              <p
                v-if="sales.pendingRefund > 0"
                class="mt-3 text-xs text-sky-200"
              >
                {{ formatMoney(sales.pendingRefund) }} is still to refund. Sales reports keep it until it is marked refunded.
              </p>
              <p
                v-if="rental.commissioner && sales.commission > 0 && sales.commissionOnSale <= 0"
                class="mt-3 text-xs text-white/70"
              >
                Commission of {{ formatMoney(sales.commission) }} comes off this sale when the booking is fully paid and confirmed, even before the rental is done.
              </p>
            </div>
            <ul class="mt-3 divide-y divide-stone-100">
              <li
                v-for="item in rental.items"
                :key="item.uuid"
                class="flex justify-between gap-4 py-3 text-sm"
              >
                <span class="inline-flex min-w-0 items-center gap-2">
                  <span>{{ item.product.name }} × {{ item.quantity }}</span>
                  <RentalSaleBadge v-if="item.bookedOnSale" />
                </span>
                <span>{{ formatMoney(item.lineTotal) }}</span>
              </li>
              <li
                v-for="group in addonGroups"
                :key="group.key"
                class="flex justify-between gap-4 py-3 text-sm"
              >
                <span class="flex min-w-0 items-center gap-2">
                  <span class="flex shrink-0 -space-x-2">
                    <AddonImageThumb
                      v-for="item in group.items"
                      :key="item.uuid"
                      :name="item.addon.name"
                      :image-url="item.addon.imageUrl"
                    />
                  </span>
                  <span>{{ group.name }} × {{ group.quantity }}</span>
                </span>
                <span v-if="group.lineTotal > 0">{{ formatMoney(group.lineTotal) }}</span>
                <span
                  v-else
                  class="text-stone-400"
                >No charge</span>
              </li>
            </ul>
            <dl
              v-if="sales"
              class="mt-3 space-y-1.5 border-t border-stone-100 pt-3 text-sm"
            >
              <div class="flex justify-between gap-4 font-medium text-stone-800">
                <dt>
                  {{ sales.extensions.length ? 'First booking' : 'Booking' }}
                  · {{ formatBookingDateRange(rental.startsOn, sales.baseEndsOn) }}
                  · {{ sales.baseDays }} day{{ sales.baseDays === 1 ? '' : 's' }}
                </dt>
              </div>
              <div
                v-if="sales.baseRateDiscount > 0"
                class="flex justify-between gap-4 pl-3 text-stone-600"
              >
                <dt>Regular rent</dt>
                <dd>{{ formatMoney(sales.baseListRent) }}</dd>
              </div>
              <div
                v-if="sales.baseRateDiscount > 0"
                class="flex justify-between gap-4 pl-3 text-stone-600"
              >
                <dt>{{ rental.billingUnit === 'hour' ? 'Hourly discount' : 'Long-stay discount' }}</dt>
                <dd>−{{ formatMoney(sales.baseRateDiscount) }}</dd>
              </div>
              <div class="flex justify-between gap-4 pl-3 text-stone-700">
                <dt>Rent</dt>
                <dd>{{ formatMoney(sales.baseRent) }}</dd>
              </div>
              <div
                v-if="rental.hostedListing"
                class="flex justify-between gap-4 pl-3 text-stone-600"
              >
                <dt>Commissioner storefront · customer {{ formatMoney(rental.hostedListedDaily || 0) }}/day · shop keeps {{ formatMoney(rental.hostedFloorDaily || 0) }}/day</dt>
                <dd>{{ formatMoney(sales.commission) }}</dd>
              </div>
              <div
                v-else-if="rental.commissioner && sales.commissionPerDay > 0"
                class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 pl-3 text-stone-600"
              >
                <dt class="min-w-0">
                  Commission · {{ sales.baseDays }} day{{ sales.baseDays === 1 ? '' : 's' }} × {{ formatMoney(sales.commissionPerDay) }}{{ sales.commissionUnits > 1 ? ` × ${sales.commissionUnits}` : '' }}
                  <span class="text-xs text-stone-500">· {{ commissionStatusLabel }}</span>
                </dt>
                <dd>−{{ formatMoney(sales.baseCommission) }}</dd>
              </div>

              <div
                v-for="(extension, index) in sales.extensions"
                :key="extension.uuid"
                class="flex flex-wrap justify-between gap-x-4 gap-y-0.5 pt-1"
              >
                <dt class="min-w-0 text-stone-800">
                  <span class="font-medium">Extension {{ sales.extensions.length > 1 ? index + 1 : '' }}</span>
                  · {{ formatBookingDateRange(extension.previousEndsOn, extension.endsOn) }}
                  · {{ extension.days }} day{{ extension.days === 1 ? '' : 's' }}
                  <UBadge
                    v-if="extension.paymentStatus === 'unpaid'"
                    color="warning"
                    variant="soft"
                    size="sm"
                    class="ml-1"
                  >
                    Unpaid
                  </UBadge>
                  <UBadge
                    v-else-if="extension.paymentStatus === 'paid'"
                    color="success"
                    variant="soft"
                    size="sm"
                    class="ml-1"
                  >
                    Paid
                  </UBadge>
                </dt>
                <dd class="text-stone-700">
                  +{{ formatMoney(extension.addedAmount) }}
                </dd>
                <div
                  v-if="rental.commissioner && sales.commissionPerDay > 0"
                  class="flex w-full justify-between gap-4 pl-3 text-stone-600"
                >
                  <span class="min-w-0">
                    Commission · {{ extension.days }} day{{ extension.days === 1 ? '' : 's' }} × {{ formatMoney(sales.commissionPerDay) }}{{ sales.commissionUnits > 1 ? ` × ${sales.commissionUnits}` : '' }}
                    <span class="text-xs text-stone-500">
                      · {{ extension.paymentStatus === 'unpaid' ? 'counts after the extension is paid' : commissionStatusLabel }}
                    </span>
                  </span>
                  <span :class="extension.paymentStatus === 'unpaid' ? 'text-stone-400 line-through' : ''">−{{ formatMoney(extension.commission) }}</span>
                </div>
              </div>

              <div
                v-if="sales.voucherDiscount > 0"
                class="flex justify-between gap-4 pt-1 text-stone-600"
              >
                <dt>Voucher{{ rental.voucher ? ` ${rental.voucher.code}` : '' }}</dt>
                <dd>−{{ formatMoney(sales.voucherDiscount) }}</dd>
              </div>
              <div
                v-if="sales.walletDiscount > 0"
                class="flex justify-between gap-4 pt-1 text-stone-600"
              >
                <dt>Wallet amount</dt>
                <dd>−{{ formatMoney(sales.walletDiscount) }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-t border-stone-100 pt-2 text-stone-800">
                <dt>Total rent · {{ sales.days }} day{{ sales.days === 1 ? '' : 's' }}</dt>
                <dd>{{ formatMoney(sales.rent) }}</dd>
              </div>
              <div
                v-if="sales.pendingExtension > 0"
                class="flex justify-between gap-4 text-amber-800"
              >
                <dt>Unpaid extension · not counted yet</dt>
                <dd>−{{ formatMoney(sales.pendingExtension) }}</dd>
              </div>
              <div
                v-if="sales.pendingBalance > 0"
                class="flex justify-between gap-4 text-amber-800"
              >
                <dt>Unpaid balance · not counted yet</dt>
                <dd>−{{ formatMoney(sales.pendingBalance) }}</dd>
              </div>
              <div
                v-if="rental.commissioner"
                class="flex justify-between gap-4 text-stone-600"
              >
                <dt>Total commission · {{ personDisplayName(rental.commissioner) }}{{ sales.pendingExtension > 0 ? ' (paid days only)' : sales.pendingBalance > 0 ? ' (paid part only)' : '' }}{{ sales.usesCommissionerPrice ? ' · not taken off the commissioner-price sale' : sales.commissionOnSale > 0 ? '' : ' · comes off when fully paid and confirmed' }}</dt>
                <dd>{{ sales.commissionOnSale > 0 ? '−' : '' }}{{ formatMoney(sales.commission) }}</dd>
              </div>
              <div class="flex justify-between gap-4 font-medium text-stone-900">
                <dt>Actual sales</dt>
                <dd>{{ formatMoney(sales.shopKeeps) }}</dd>
              </div>
              <div class="flex justify-between gap-4 border-t border-stone-100 pt-2 text-stone-600">
                <dt>Total (rent + deposit)</dt>
                <dd>{{ formatMoney(amountDue(rental)) }}</dd>
              </div>
              <div
                v-if="rental.depositAmount > 0"
                class="flex justify-between gap-4 text-stone-600"
              >
                <dt>Deposit in this total</dt>
                <dd>{{ formatMoney(rental.depositAmount) }}</dd>
              </div>
              <div class="flex justify-between gap-4 font-medium text-stone-900">
                <dt>Balance to pay</dt>
                <dd>{{ formatMoney(balanceToPay) }}</dd>
              </div>
              <div
                v-if="rentalBalanceUnpaid(rental.paymentBalance) > 0"
                class="flex justify-between gap-4 font-medium text-amber-800"
              >
                <dt>Still unpaid after payment</dt>
                <dd>{{ formatMoney(rentalBalanceUnpaid(rental.paymentBalance)) }}</dd>
              </div>
            </dl>
          </section>
        </div>
      </div>

      <div class="grid gap-4 lg:grid-cols-2 lg:items-start">
        <section
          v-if="canCancel"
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
                :disabled="cancelling"
              />
            </label>
            <div class="flex flex-wrap items-center gap-2">
              <UButton
                color="warning"
                class="w-full justify-center sm:w-auto"
                :loading="cancelling"
                @click="cancelBooking"
              >
                Confirm cancel
              </UButton>
              <UButton
                color="neutral"
                variant="ghost"
                class="w-full justify-center sm:w-auto"
                :disabled="cancelling"
                @click="cancelOpen = false"
              >
                Keep booking
              </UButton>
            </div>
          </div>
        </section>

        <section class="rounded-xl border border-red-200 bg-red-50 p-5">
          <h3 class="text-sm font-medium text-red-900">
            Delete
          </h3>
          <p class="mt-1 text-sm text-red-800">
            Permanently removes this rental, its payments, receipts, waiver, and ID files.
            <template v-if="hasPaidPayment">
              Its {{ formatMoney(paidAmount) }} payment will also leave sales. Cancel the booking instead to keep the non-refundable deposit and down payment recorded.
            </template>
          </p>
          <UButton
            class="mt-4"
            color="error"
            @click="deleteOpen = true"
          >
            Delete rental
          </UButton>
        </section>
      </div>
    </template>

    <UModal
      v-model:open="receiptSignOpen"
      title="Sign the receipt"
      description="This signature is printed over the Received by name on the A4 receipt."
      :fullscreen="receiptSignFullscreen"
      :transition="false"
      :ui="{
        content: receiptSignFullscreen
          ? 'flex flex-col inset-0 m-0 h-full max-h-none w-full max-w-none rounded-none'
          : modalContentFit('max-w-lg'),
        header: 'shrink-0',
        body: 'min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain',
        footer: `${MODAL_FOOTER_SAFE} border-t border-stone-200`,
      }"
    >
      <template #body>
        <p class="text-sm text-stone-600">
          Sign as <span class="font-medium text-stone-900">{{ RECEIPT_RECEIVED_BY }}</span>, then record the payment.
        </p>
        <div class="min-w-0 rounded-xl border border-stone-200 bg-stone-50 p-2 sm:p-3">
          <SignaturePad ref="receiptSignPad" />
        </div>
        <p
          v-if="receiptSignError"
          class="text-sm text-red-700"
          role="alert"
        >
          {{ receiptSignError }}
        </p>
      </template>
      <template #footer>
        <div class="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <UButton
            color="neutral"
            variant="ghost"
            class="w-full justify-center sm:w-auto"
            :disabled="paying"
            @click="receiptSignOpen = false"
          >
            Cancel
          </UButton>
          <UButton
            icon="i-lucide-pen-line"
            class="w-full justify-center sm:w-auto"
            :loading="paying"
            @click="markPaid"
          >
            Sign and record payment
          </UButton>
        </div>
      </template>
    </UModal>

    <AdminConfirmModal
      v-model:open="deviceRemoveConfirmOpen"
      :title="deviceRemoveConfirmTitle"
      :description="deviceRemoveConfirmDescription"
      confirm-label="Remove"
      :loading="deviceReleasing || Boolean(deviceReleasingUuid)"
      @confirm="confirmDeviceRemove"
    />
    <AdminConfirmModal
      v-model:open="recordRemoveOpen"
      title="Remove this device from the booking?"
      :description="`${recordRemoveTarget?.label || recordRemoveTarget?.assetCode || 'This device'} will no longer be listed on this booking, and this booking will no longer count as a use of it. You can add it again later.`"
      confirm-label="Remove"
      :loading="recordRemoving"
      @confirm="removeDeviceRecord"
    />
    <AdminConfirmModal
      v-model:open="forceCompleteOpen"
      title="Finish this rental early?"
      :description="rental
        ? `${rental.code} is still before its return time. Finishing now marks it completed, releases assigned devices, and returns the deposit from sales if one was collected.`
        : 'Finishing now marks the rental completed before its return time.'"
      confirm-label="Mark done early"
      :loading="completing"
      @confirm="finishRental({ force: true })"
    />
    <AdminConfirmModal
      v-model:open="deleteOpen"
      title="Delete this rental?"
      :description="rental
        ? `Permanently delete ${rental.code}? Payments, receipts, waiver, and ID files will be removed.`
        : 'Permanently delete this rental?'"
      confirm-label="Delete rental"
      :loading="deletePending"
      @confirm="removeRental"
    />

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
          @click="assignRentalDevices"
        >
          Assign selected ({{ selectedToAssign.length }})
        </UButton>
      </div>
    </Teleport>
  </div>
</template>
