<script setup lang="ts">
import { equipmentStatusLabel } from '~/utils/constants'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Equipment',
  path: '/commissioner/equipment',
})

type HostedItem = {
  uuid: string
  listedDailyPrice: number
  floorDailyPrice: number
  asset: { uuid: string, assetCode: string, serialNumber: string | null, status: string } | null
  product: { uuid: string, name: string, sku: string } | null
}

const toast = useToast()
const { formatMoney } = useCurrency()
type BorrowItem = {
  uuid: string
  status: string
  direction: 'incoming' | 'outgoing'
  device: { uuid: string, assetCode: string, productName: string, productUuid?: string | null } | null
  rental: { uuid: string, code: string, status: string } | null
  requester: { name: string }
  lender: { name: string }
}

const [
  { data, error, pending: loading, refresh },
  { data: borrows, refresh: refreshBorrows },
] = await Promise.all([
  useFetch<{
    items: HostedItem[]
    setupRequired: boolean
    message: string | null
  }>('/api/commissioner/hosted-devices'),
  useFetch<{
    incoming: BorrowItem[]
    outgoing: BorrowItem[]
    setupRequired: boolean
    message: string | null
  }>('/api/commissioner/device-borrows'),
])

const prices = reactive<Record<string, number>>({})
const saving = ref('')
const formError = ref('')
const search = ref('')
const status = ref('')
const deciding = ref('')

const incoming = computed(() => (borrows.value?.incoming ?? []).filter((item: BorrowItem) => item.status === 'pending'))
const outgoing = computed(() => (borrows.value?.outgoing ?? []).filter((item: BorrowItem) => item.status === 'pending' || item.status === 'approved'))

async function decideBorrow(item: BorrowItem, action: 'approve' | 'decline' | 'cancel') {
  deciding.value = item.uuid
  formError.value = ''
  try {
    await $fetch(`/api/commissioner/device-borrows/${item.uuid}/${action}`, { method: 'POST' })
    toast.add({
      title: action === 'approve' ? 'Borrow approved' : action === 'decline' ? 'Borrow declined' : 'Borrow cancelled',
      color: 'success',
    })
    await refreshBorrows()
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not update that borrow request.'
  }
  finally {
    deciding.value = ''
  }
}

watch(() => data.value?.items, (items) => {
  for (const item of items ?? []) {
    prices[item.uuid] = item.listedDailyPrice
  }
}, { immediate: true })

const items = computed(() => {
  const term = search.value.trim().toLowerCase()
  return (data.value?.items ?? []).filter((item) => {
    if (status.value && item.asset?.status !== status.value) {
      return false
    }
    if (!term) {
      return true
    }
    return (item.product?.name || '').toLowerCase().includes(term)
      || (item.asset?.assetCode || '').toLowerCase().includes(term)
      || (item.asset?.serialNumber || '').toLowerCase().includes(term)
  })
})

const statuses = computed(() => {
  return [...new Set((data.value?.items ?? []).map(item => item.asset?.status).filter(Boolean))] as string[]
})

const assignedCount = computed(() => data.value?.items.length ?? 0)
const availableCount = computed(() => (data.value?.items ?? []).filter(item => item.asset?.status === 'available').length)
const listedFrom = computed(() => {
  const pricesListed = (data.value?.items ?? []).map(item => item.listedDailyPrice)
  return pricesListed.length ? Math.min(...pricesListed) : 0
})
const shopFloor = computed(() => {
  const floors = (data.value?.items ?? []).map(item => item.floorDailyPrice)
  return floors.length ? Math.min(...floors) : 0
})

function yourShare(item: HostedItem) {
  const listed = Number(prices[item.uuid] ?? item.listedDailyPrice)
  return Math.max(0, listed - item.floorDailyPrice)
}

async function savePrice(item: HostedItem) {
  formError.value = ''
  const listedDailyPrice = Number(prices[item.uuid])
  if (!Number.isFinite(listedDailyPrice) || listedDailyPrice < item.floorDailyPrice) {
    formError.value = `Price cannot go below ${formatMoney(item.floorDailyPrice)}.`
    return
  }
  saving.value = item.uuid
  try {
    await $fetch(`/api/commissioner/hosted-devices/${item.uuid}`, {
      method: 'PATCH',
      body: { listedDailyPrice },
    })
    toast.add({ title: 'Price saved', color: 'success' })
    await refresh()
  }
  catch (caught) {
    const payload = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save that price.'
  }
  finally {
    saving.value = ''
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
      <div class="min-w-0 flex-1">
        <p class="text-xs font-medium uppercase tracking-[0.22em] text-lumen-700">
          Commissioner
        </p>
        <h1 class="mt-2 text-2xl font-semibold tracking-tight text-stone-900">
          Equipment
        </h1>
        <p class="mt-1 text-sm leading-6 text-stone-600">
          Set a daily price at or above the shop rate for each assigned device. Equipment you requested from another commissioner also appears here. Request a borrow from the booking page.
        </p>
      </div>
      <div class="flex w-full shrink-0 flex-wrap gap-2 lg:w-auto">
        <UButton
          to="/commissioner/storefront"
          color="neutral"
          variant="outline"
        >
          Storefront
        </UButton>
        <UButton
          to="/commissioner/rentals"
          color="neutral"
          variant="outline"
        >
          Rentals
        </UButton>
      </div>
    </div>

    <AdminNotice
      v-if="error || data?.setupRequired"
      title="Equipment is not available"
      :description="data?.message || 'Commissioner equipment is not available yet.'"
    />

    <div
      v-else-if="loading && !data"
      class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
    </div>

    <template v-else>
      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Assigned devices
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="String(assignedCount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Units the shop assigned to you
          </p>
        </div>
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Available
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="String(availableCount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Ready to list on your storefront
          </p>
        </div>
        <div class="rounded-2xl border border-transparent bg-[#12201a] px-5 py-4 text-white">
          <p class="text-[11px] font-medium uppercase tracking-wider text-white/60">
            Listed from
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
            <AdminCount :value="assignedCount ? formatMoney(listedFrom) : '—'" />
          </p>
          <p class="mt-1 text-xs text-white/60">
            Lowest daily price customers see
          </p>
        </div>
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Shop keeps
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="assignedCount ? formatMoney(shopFloor) : '—'" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Commissioner rate per day
          </p>
        </div>
      </div>

      <div class="grid gap-3 rounded-xl border border-stone-200 bg-white p-4 sm:grid-cols-2">
        <label class="block text-sm">
          <span class="mb-1 block text-xs font-medium text-stone-600">Search</span>
          <input
            v-model="search"
            type="search"
            maxlength="80"
            placeholder="Product, asset code, or serial"
            class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
          >
        </label>
        <label class="block text-sm">
          <span class="mb-1 block text-xs font-medium text-stone-600">Status</span>
          <select
            v-model="status"
            class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
          >
            <option value="">
              All
            </option>
            <option
              v-for="item in statuses"
              :key="item"
              :value="item"
            >
              {{ equipmentStatusLabel(item) }}
            </option>
          </select>
        </label>
      </div>

      <AuthAlert
        v-if="formError"
        :description="formError"
      />

      <AdminNotice
        v-if="!data?.items.length"
        title="No devices assigned"
        description="The shop assigns devices to your storefront before customers can book them."
      />

      <AdminNotice
        v-else-if="!items.length"
        title="No matching devices"
        description="Try another search or status."
      />

      <section
        v-else
        class="overflow-hidden rounded-2xl border border-stone-200 bg-white"
      >
        <div class="hidden overflow-x-auto lg:block">
          <table class="min-w-full text-left text-sm">
            <thead class="border-b border-stone-200 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                <th class="px-5 py-3 font-medium">
                  Device
                </th>
                <th class="px-5 py-3 font-medium">
                  Status
                </th>
                <th class="px-5 py-3 font-medium">
                  Shop keeps
                </th>
                <th class="px-5 py-3 font-medium">
                  Your share
                </th>
                <th class="px-5 py-3 font-medium">
                  Daily price
                </th>
                <th class="px-5 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in items"
                :key="item.uuid"
                class="border-b border-stone-100 last:border-0"
              >
                <td class="px-5 py-4">
                  <p class="font-medium text-stone-900">
                    {{ item.product?.name || 'Equipment' }}
                  </p>
                  <p class="mt-1 text-xs text-stone-500">
                    {{ item.asset?.assetCode || 'No asset code' }}
                    <span v-if="item.asset?.serialNumber"> · {{ item.asset.serialNumber }}</span>
                  </p>
                </td>
                <td class="px-5 py-4">
                  <StatusBadge :status="item.asset?.status || 'available'" />
                </td>
                <td class="px-5 py-4 tabular-nums text-stone-700">
                  {{ formatMoney(item.floorDailyPrice) }}/day
                </td>
                <td class="px-5 py-4 tabular-nums font-medium text-stone-900">
                  {{ formatMoney(yourShare(item)) }}/day
                </td>
                <td class="px-5 py-4">
                  <label class="block min-w-32 text-sm">
                    <span class="sr-only">Daily price for {{ item.asset?.assetCode || item.product?.name }}</span>
                    <UInput
                      v-model.number="prices[item.uuid]"
                      type="number"
                      :min="item.floorDailyPrice"
                      step="0.01"
                      class="w-full"
                    />
                  </label>
                </td>
                <td class="px-5 py-4 text-right">
                  <UButton
                    size="sm"
                    :loading="saving === item.uuid"
                    @click="savePrice(item)"
                  >
                    Save price
                  </UButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul class="divide-y divide-stone-100 lg:hidden">
          <li
            v-for="item in items"
            :key="item.uuid"
            class="space-y-3 px-4 py-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ item.product?.name || 'Equipment' }}
                </p>
                <p class="mt-1 text-xs text-stone-500">
                  {{ item.asset?.assetCode || 'No asset code' }}
                  <span v-if="item.asset?.serialNumber"> · {{ item.asset.serialNumber }}</span>
                </p>
              </div>
              <StatusBadge :status="item.asset?.status || 'available'" />
            </div>
            <div class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <p class="text-xs text-stone-500">
                  Shop keeps
                </p>
                <p class="mt-0.5 tabular-nums text-stone-900">
                  {{ formatMoney(item.floorDailyPrice) }}/day
                </p>
              </div>
              <div>
                <p class="text-xs text-stone-500">
                  Your share
                </p>
                <p class="mt-0.5 tabular-nums font-medium text-stone-900">
                  {{ formatMoney(yourShare(item)) }}/day
                </p>
              </div>
            </div>
            <label class="block text-sm">
              <span class="mb-1 block text-xs font-medium text-stone-600">Daily price</span>
              <UInput
                v-model.number="prices[item.uuid]"
                type="number"
                :min="item.floorDailyPrice"
                step="0.01"
                class="w-full"
              />
            </label>
            <UButton
              class="w-full justify-center"
              :loading="saving === item.uuid"
              @click="savePrice(item)"
            >
              Save price
            </UButton>
          </li>
        </ul>
      </section>

      <section class="space-y-4">
        <div>
          <h2 class="text-lg font-semibold text-stone-900">
            Requested equipment
          </h2>
          <p class="mt-1 text-sm text-stone-600">
            Devices you asked to borrow from another commissioner. Request a matching device from the booking page. The owner approves before you assign it.
          </p>
        </div>

        <AdminNotice
          v-if="borrows?.setupRequired"
          title="Borrow requests are not available"
          :description="borrows?.message || 'Device borrow requests are not available yet.'"
        />

        <template v-else>
          <AdminNotice
            v-if="!outgoing.length"
            title="No requested equipment"
            description="When you request a device from another commissioner, it appears here."
          />

          <section
            v-else
            class="overflow-hidden rounded-2xl border border-stone-200 bg-white"
          >
            <ul class="divide-y divide-stone-100">
              <li
                v-for="item in outgoing"
                :key="item.uuid"
                class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div class="min-w-0">
                  <p class="font-medium text-stone-900">
                    {{ item.device?.productName || 'Equipment' }} · {{ item.device?.assetCode || 'Device' }}
                  </p>
                  <p class="mt-1 text-sm text-stone-500">
                    {{ item.lender.name }} · {{ item.rental?.code || 'a booking' }} · {{ item.status }}
                  </p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    v-if="item.status === 'approved' && item.rental"
                    size="sm"
                    :to="`/commissioner/bookings/${item.rental.code}`"
                  >
                    Open booking
                  </UButton>
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    :loading="deciding === item.uuid"
                    @click="decideBorrow(item, 'cancel')"
                  >
                    Cancel
                  </UButton>
                </div>
              </li>
            </ul>
          </section>

          <section
            v-if="incoming.length"
            class="space-y-3 rounded-2xl border border-stone-200 bg-white p-5"
          >
            <h3 class="text-sm font-medium text-stone-900">
              Requests to borrow your devices
            </h3>
            <div
              v-for="item in incoming"
              :key="item.uuid"
              class="flex flex-col gap-3 rounded-lg border border-stone-200 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <p class="text-sm text-stone-700">
                {{ item.requester.name }} asked to borrow {{ item.device?.assetCode || 'a device' }} for {{ item.rental?.code || 'a booking' }}.
              </p>
              <div class="flex flex-wrap gap-2">
                <UButton
                  size="sm"
                  :loading="deciding === item.uuid"
                  @click="decideBorrow(item, 'approve')"
                >
                  Approve
                </UButton>
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  :loading="deciding === item.uuid"
                  @click="decideBorrow(item, 'decline')"
                >
                  Decline
                </UButton>
              </div>
            </div>
          </section>
        </template>
      </section>
    </template>
  </div>
</template>
