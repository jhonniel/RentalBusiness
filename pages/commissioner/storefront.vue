<script setup lang="ts">
import { commissionerBookingUrl, commissionerShareToken } from '~/utils/commissioner-referral'
import { commissionerStorefrontItemPath, commissionerStorefrontName, commissionerStorefrontPath } from '~/utils/commissioner-storefront'
import { equipmentStatusLabel } from '~/utils/constants'

definePageMeta({
  layout: 'commissioner',
  middleware: 'commissioner',
})

useSiteMeta({
  title: 'Storefront',
  path: '/commissioner/storefront',
})

type HostedItem = {
  uuid: string
  listedDailyPrice: number
  floorDailyPrice: number
  asset: { uuid: string, assetCode: string, serialNumber: string | null, status: string } | null
  product: { uuid: string, name: string, sku: string, slug?: string } | null
}

const toast = useToast()
const { formatMoney } = useCurrency()
const { profile } = useAuth()
const config = useRuntimeConfig()
const { data, error, pending } = await useFetch<{
  items: HostedItem[]
  setupRequired: boolean
  message: string | null
}>('/api/commissioner/hosted-devices')

const storeName = computed(() => commissionerStorefrontName({
  firstName: profile.value?.firstName,
  lastName: profile.value?.lastName,
}))
const storefrontToken = computed(() => {
  const person = profile.value
  if (!person?.uuid) {
    return ''
  }
  return commissionerShareToken({
    uuid: person.uuid,
    referralCode: person.referralCode,
  })
})
const storefrontPath = computed(() => {
  if (!storefrontToken.value) {
    return ''
  }
  return commissionerStorefrontPath(storefrontToken.value)
})
const storefrontUrl = computed(() => {
  const person = profile.value
  if (!person?.uuid) {
    return ''
  }
  const origin = String(config.public.siteUrl || '').replace(/\/$/, '') || (import.meta.client ? window.location.origin : '')
  return commissionerBookingUrl(origin, storefrontToken.value)
})

const listedItems = computed(() => {
  const groups = new Map<string, {
    uuid: string
    name: string
    slug: string
    listedDailyPrice: number
    floorDailyPrice: number
    count: number
    available: number
  }>()
  for (const item of data.value?.items ?? []) {
    const key = item.product?.uuid || item.uuid
    const current = groups.get(key)
    if (!current) {
      groups.set(key, {
        uuid: key,
        name: item.product?.name || 'Equipment',
        slug: item.product?.slug || '',
        listedDailyPrice: item.listedDailyPrice,
        floorDailyPrice: item.floorDailyPrice,
        count: 1,
        available: item.asset?.status === 'available' ? 1 : 0,
      })
    }
    else {
      current.count += 1
      current.listedDailyPrice = Math.min(current.listedDailyPrice, item.listedDailyPrice)
      current.floorDailyPrice = Math.min(current.floorDailyPrice, item.floorDailyPrice)
      if (item.asset?.status === 'available') {
        current.available += 1
      }
    }
  }
  return [...groups.values()]
})

const assignedCount = computed(() => data.value?.items.length ?? 0)
const availableCount = computed(() => (data.value?.items ?? []).filter(item => item.asset?.status === 'available').length)

function listingPath(item: { slug: string }) {
  if (!storefrontToken.value || !item.slug) {
    return storefrontPath.value
  }
  return commissionerStorefrontItemPath(storefrontToken.value, item.slug)
}

async function copyStorefrontLink() {
  if (!storefrontUrl.value) {
    return
  }
  try {
    await navigator.clipboard.writeText(storefrontUrl.value)
    toast.add({
      title: 'Storefront link copied',
      description: 'Customers book from this page. Those bookings stay on your storefront.',
      color: 'success',
    })
  }
  catch {
    toast.add({
      title: 'Copy this storefront link',
      description: storefrontUrl.value,
      color: 'warning',
    })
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
          Storefront
        </h1>
        <p class="mt-1 text-sm leading-6 text-stone-600">
          {{ storeName }} is your public storefront. Share the link so customers can book the equipment assigned to you. Those bookings stay with you.
        </p>
      </div>
      <div class="flex w-full shrink-0 flex-wrap gap-2 lg:w-auto">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-copy"
          :disabled="!storefrontUrl"
          @click="copyStorefrontLink"
        >
          Copy link
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          :to="storefrontPath || undefined"
          :disabled="!storefrontPath"
          target="_blank"
        >
          Open storefront
        </UButton>
        <UButton to="/commissioner/equipment">
          Set prices
        </UButton>
      </div>
    </div>

    <AdminNotice
      v-if="error || data?.setupRequired"
      title="Storefront is not available"
      :description="data?.message || 'Your storefront is not available yet.'"
    />

    <div
      v-else-if="pending && !data"
      class="grid gap-3 sm:grid-cols-3"
      role="status"
      aria-busy="true"
    >
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
      <USkeleton class="h-24 w-full" />
    </div>

    <template v-else>
      <div class="grid gap-3 sm:grid-cols-3">
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Public listings
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="String(listedItems.length)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Equipment customers can book
          </p>
        </div>
        <div class="rounded-2xl border border-stone-200 bg-white px-5 py-4">
          <p class="text-[11px] font-medium uppercase tracking-wider text-stone-500">
            Assigned devices
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
            <AdminCount :value="String(assignedCount)" />
          </p>
          <p class="mt-1 text-xs text-stone-500">
            Units on this storefront
          </p>
        </div>
        <div class="rounded-2xl border border-transparent bg-[#12201a] px-5 py-4 text-white">
          <p class="text-[11px] font-medium uppercase tracking-wider text-white/60">
            Available now
          </p>
          <p class="mt-2 text-2xl font-semibold tabular-nums tracking-tight">
            <AdminCount :value="String(availableCount)" />
          </p>
          <p class="mt-1 text-xs text-white/60">
            Devices ready to rent
          </p>
        </div>
      </div>

      <section
        v-if="storefrontUrl"
        class="rounded-2xl border border-stone-200 bg-white p-5"
      >
        <div class="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div class="min-w-0">
            <h2 class="text-sm font-medium text-stone-900">
              Public link
            </h2>
            <p class="mt-1 text-sm text-stone-600">
              Customers use this page to browse and book your listed equipment.
            </p>
            <p class="mt-3 break-all font-mono text-xs text-stone-500">
              {{ storefrontUrl }}
            </p>
          </div>
          <div class="flex w-full shrink-0 flex-col gap-2 sm:flex-row lg:w-auto">
            <UButton
              size="sm"
              color="neutral"
              variant="soft"
              icon="i-lucide-copy"
              class="w-full justify-center sm:w-auto"
              @click="copyStorefrontLink"
            >
              Copy link
            </UButton>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              class="w-full justify-center sm:w-auto"
              :to="storefrontPath"
              target="_blank"
            >
              Preview
            </UButton>
          </div>
        </div>
      </section>

      <AdminNotice
        v-if="!listedItems.length"
        title="No equipment listed"
        description="The shop assigns devices before customers can book from this storefront."
      />

      <section
        v-else
        class="overflow-hidden rounded-2xl border border-stone-200 bg-white"
      >
        <div class="flex items-center justify-between gap-3 border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Listed equipment
          </h2>
          <UButton
            to="/commissioner/equipment"
            size="xs"
            color="neutral"
            variant="outline"
          >
            Set prices
          </UButton>
        </div>

        <div class="hidden overflow-x-auto lg:block">
          <table class="min-w-full text-left text-sm">
            <thead class="border-b border-stone-200 text-xs uppercase tracking-wider text-stone-500">
              <tr>
                <th class="px-5 py-3 font-medium">
                  Equipment
                </th>
                <th class="px-5 py-3 font-medium">
                  Devices
                </th>
                <th class="px-5 py-3 font-medium">
                  Available
                </th>
                <th class="px-5 py-3 font-medium">
                  Shop keeps
                </th>
                <th class="px-5 py-3 font-medium">
                  Listed price
                </th>
                <th class="px-5 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in listedItems"
                :key="item.uuid"
                class="border-b border-stone-100 last:border-0"
              >
                <td class="px-5 py-4 font-medium text-stone-900">
                  {{ item.name }}
                </td>
                <td class="px-5 py-4 tabular-nums text-stone-700">
                  {{ item.count }}
                </td>
                <td class="px-5 py-4 tabular-nums text-stone-700">
                  {{ item.available }}
                </td>
                <td class="px-5 py-4 tabular-nums text-stone-700">
                  {{ formatMoney(item.floorDailyPrice) }}/day
                </td>
                <td class="px-5 py-4 tabular-nums font-medium text-stone-900">
                  {{ formatMoney(item.listedDailyPrice) }}/day
                </td>
                <td class="px-5 py-4 text-right">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    :to="listingPath(item)"
                    target="_blank"
                  >
                    View listing
                  </UButton>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <ul class="divide-y divide-stone-100 lg:hidden">
          <li
            v-for="item in listedItems"
            :key="item.uuid"
            class="space-y-3 px-4 py-4"
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ item.name }}
                </p>
                <p class="mt-1 text-xs text-stone-500">
                  {{ item.count }} device{{ item.count === 1 ? '' : 's' }} · {{ item.available }} available
                </p>
              </div>
              <p class="shrink-0 text-sm font-semibold tabular-nums text-stone-900">
                {{ formatMoney(item.listedDailyPrice) }}/day
              </p>
            </div>
            <p class="text-sm text-stone-600">
              Shop keeps {{ formatMoney(item.floorDailyPrice) }}/day
            </p>
            <UButton
              class="w-full justify-center"
              color="neutral"
              variant="outline"
              :to="listingPath(item)"
              target="_blank"
            >
              View listing
            </UButton>
          </li>
        </ul>
      </section>

      <section
        v-if="data?.items.length"
        class="overflow-hidden rounded-2xl border border-stone-200 bg-white"
      >
        <div class="border-b border-stone-100 px-5 py-3">
          <h2 class="text-sm font-medium text-stone-900">
            Assigned devices
          </h2>
        </div>
        <ul class="divide-y divide-stone-100">
          <li
            v-for="item in data.items"
            :key="item.uuid"
            class="flex flex-col gap-2 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div class="min-w-0">
              <p class="font-medium text-stone-900">
                {{ item.product?.name || 'Equipment' }}
              </p>
              <p class="mt-1 text-xs text-stone-500">
                {{ item.asset?.assetCode || 'No asset code' }}
                <span v-if="item.asset?.serialNumber"> · {{ item.asset.serialNumber }}</span>
                · {{ equipmentStatusLabel(item.asset?.status || 'available') }}
              </p>
            </div>
            <p class="text-sm font-semibold tabular-nums text-stone-900">
              {{ formatMoney(item.listedDailyPrice) }}/day
            </p>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
