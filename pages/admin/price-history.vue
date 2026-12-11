<script setup lang="ts">
import type { ProductPriceHistoryListResponse, PublicProductPriceHistoryEntry } from '~/types/product-price-history'
import { formatBusinessDateTime } from '~/utils/datetime'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Price history',
  path: '/admin/price-history',
})

const { formatMoney } = useCurrency()
const searchInput = ref('')
const search = refDebounced(searchInput, 300)
const page = ref(1)

const query = computed(() => ({
  search: search.value || undefined,
  page: page.value,
  pageSize: 20,
}))

const { data, error, pending } = await useFetch<ProductPriceHistoryListResponse>('/api/admin/price-history', {
  query,
  watch: [query],
})

const unavailable = computed(() => error.value?.statusCode === 503)
const notReady = computed(() => data.value?.ready === false)
const totalPages = computed(() => Math.max(1, Math.ceil((data.value?.total ?? 0) / 20)))

watch(search, () => {
  page.value = 1
})

function directionLabel(entry: PublicProductPriceHistoryEntry) {
  if (entry.source === 'baseline') {
    return 'Starting price'
  }
  if (entry.source === 'create') {
    return 'First price'
  }
  switch (entry.direction) {
    case 'up':
      return 'Price up'
    case 'down':
      return 'Price down'
    case 'set':
      return 'Set'
    case 'clear':
      return 'Cleared'
    default:
      return 'Updated'
  }
}

function directionClass(entry: PublicProductPriceHistoryEntry) {
  if (entry.direction === 'up') {
    return 'bg-amber-50 text-amber-800'
  }
  if (entry.direction === 'down' || entry.field.includes('sale')) {
    return 'bg-emerald-50 text-emerald-800'
  }
  if (entry.direction === 'clear') {
    return 'bg-stone-100 text-stone-600'
  }
  return 'bg-sky-50 text-sky-800'
}

function formatAmount(amount: number | null) {
  return amount == null ? '—' : formatMoney(amount)
}

function formatEnds(value: string | null) {
  return value ? formatBusinessDateTime(value) : '—'
}

function changeSummary(entry: PublicProductPriceHistoryEntry) {
  if (entry.field === 'sale_ends_at' || entry.field === 'sale_hourly_ends_at') {
    return `${formatEnds(entry.previousEndsAt)} → ${formatEnds(entry.nextEndsAt)}`
  }
  return `${formatAmount(entry.previousAmount)} → ${formatAmount(entry.nextAmount)}`
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Catalog"
      title="Price history"
      description="Every equipment price change, from the first price through sale prices and later increases. Grouped by product."
    />

    <form
      class="rounded-xl border border-stone-200 bg-white p-4"
      method="get"
      @submit.prevent
    >
      <input
        v-model="searchInput"
        class="w-full rounded-md border border-stone-200 px-3 py-2 text-sm"
        placeholder="Search by product name, SKU, or slug"
      >
    </form>

    <AdminNotice
      v-if="unavailable"
      title="Price history is not connected"
      description="Add live Supabase credentials to load equipment price history."
    />

    <AdminNotice
      v-else-if="notReady"
      title="Price history needs setup"
      :description="data?.setupMessage || 'Paste the product price history SQL in Supabase to turn on Price history.'"
    />

    <div
      v-else-if="pending && !data"
      class="space-y-3"
    >
      <USkeleton class="h-28 w-full" />
      <USkeleton class="h-28 w-full" />
    </div>

    <AdminNotice
      v-else-if="!data?.items.length"
      title="No price history yet"
      description="When you create or update equipment prices, the changes appear here by product."
    />

    <div
      v-else
      class="space-y-4"
    >
      <section
        v-for="group in data.items"
        :key="group.product.uuid"
        class="rounded-xl border border-stone-200 bg-white"
      >
        <div class="flex flex-col gap-2 border-b border-stone-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div class="min-w-0">
            <NuxtLink
              :to="`/admin/products/${group.product.uuid}`"
              class="font-medium text-stone-900 hover:text-lumen-800 hover:underline"
            >
              {{ group.product.name }}
            </NuxtLink>
            <p class="mt-0.5 text-xs text-stone-500">
              {{ group.product.sku }}
              · {{ group.entries.length }} change{{ group.entries.length === 1 ? '' : 's' }}
            </p>
          </div>
          <p class="text-xs text-stone-500">
            Latest {{ formatBusinessDateTime(group.latestAt) }}
          </p>
        </div>

        <ul class="divide-y divide-stone-100">
          <li
            v-for="entry in group.entries"
            :key="entry.uuid"
            class="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:justify-between"
          >
            <div class="min-w-0 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <p class="font-medium text-stone-900">
                  {{ entry.fieldLabel }}
                </p>
                <span
                  class="rounded-full px-2 py-0.5 text-[11px] font-medium"
                  :class="directionClass(entry)"
                >
                  {{ directionLabel(entry) }}
                </span>
              </div>
              <p class="text-sm tabular-nums text-stone-700">
                {{ changeSummary(entry) }}
              </p>
              <p class="text-xs text-stone-500">
                {{ entry.actor?.name || (entry.source === 'baseline' ? 'Catalog baseline' : 'System') }}
                · {{ formatBusinessDateTime(entry.createdAt) }}
              </p>
            </div>
          </li>
        </ul>
      </section>

      <div
        v-if="totalPages > 1"
        class="flex items-center justify-between gap-3"
      >
        <UButton
          color="neutral"
          variant="outline"
          :disabled="page <= 1"
          @click="page -= 1"
        >
          Previous
        </UButton>
        <p class="text-sm text-stone-500">
          Page {{ page }} of {{ totalPages }}
        </p>
        <UButton
          color="neutral"
          variant="outline"
          :disabled="page >= totalPages"
          @click="page += 1"
        >
          Next
        </UButton>
      </div>
    </div>
  </div>
</template>
