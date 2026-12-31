<script setup lang="ts">
import type { CatalogProduct } from '~/types/catalog'
import type { CommissionerStorefront } from '~/types/commissioner-storefront'
import {
  commissionerShareToken,
  normalizeCommissionerReferralCode,
  rememberCommissionerReferral,
} from '~/utils/commissioner-referral'
import {
  commissionerStorefrontItemPath,
  commissionerStorefrontName,
} from '~/utils/commissioner-storefront'

definePageMeta({
  layout: 'default',
})

const route = useRoute()
const token = normalizeCommissionerReferralCode(route.params.id)
const searchInput = ref(typeof route.query.search === 'string' ? route.query.search : '')
const categorySlug = ref(typeof route.query.category === 'string' ? route.query.category : '')

const { data, error } = token
  ? await useFetch<CommissionerStorefront>(`/api/commissioners/storefront/${token}`)
  : { data: ref(null), error: ref(null) }

if (data.value?.uuid) {
  rememberCommissionerReferral(data.value.uuid)
}

const host = computed(() => data.value
  ? commissionerShareToken({ uuid: data.value.uuid, referralCode: data.value.referralCode })
  : token || '')
const storeName = computed(() => commissionerStorefrontName({
  firstName: data.value?.firstName,
  lastName: data.value?.lastName,
}))
const categories = computed(() => {
  const seen = new Map<string, string>()
  for (const product of data.value?.items ?? []) {
    if (product.category?.slug) {
      seen.set(product.category.slug, product.category.name)
    }
  }
  return [...seen.entries()].map(([slug, name]) => ({ slug, name }))
})
const items = computed(() => {
  const query = searchInput.value.trim().toLowerCase()
  return (data.value?.items ?? []).filter((product: CatalogProduct) => {
    if (categorySlug.value && product.category.slug !== categorySlug.value) {
      return false
    }
    if (!query) {
      return true
    }
    return product.name.toLowerCase().includes(query)
      || product.shortDescription.toLowerCase().includes(query)
  })
})

useSiteMeta({
  title: data.value ? `${storeName.value} equipment` : 'Commissioner storefront',
  path: token ? `/c/${token}` : '/c',
  robots: 'noindex, nofollow',
})
</script>

<template>
  <section class="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
    <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5c6a64]">
      Rent
    </p>
    <h1 class="mt-1 text-2xl font-semibold tracking-tight text-[#12201a] sm:text-4xl">
      Equipment
    </h1>
    <p class="mt-1 max-w-2xl text-sm text-[#5c6a64]">
      {{ data ? `${storeName} lists only the equipment assigned to this storefront.` : 'Search the equipment listed on this storefront.' }}
    </p>

    <form
      class="storefront-card mt-8 grid gap-4 rounded-3xl p-4 sm:p-5 md:grid-cols-[1fr_16rem]"
      method="get"
      @submit.prevent
    >
      <label class="block text-sm">
        <span class="mb-1.5 block text-xs font-medium text-[#5c6a64]">Search</span>
        <input
          v-model="searchInput"
          type="search"
          placeholder="Search name"
          class="h-12 w-full rounded-xl border border-[#12201a]/12 bg-white px-3.5 text-sm text-[#12201a]"
        >
      </label>
      <label class="block text-sm">
        <span class="mb-1.5 block text-xs font-medium text-[#5c6a64]">Category</span>
        <select
          v-model="categorySlug"
          class="h-12 w-full rounded-xl border border-[#12201a]/12 bg-white px-3.5 text-sm text-[#12201a]"
        >
          <option value="">
            All categories
          </option>
          <option
            v-for="category in categories"
            :key="category.slug"
            :value="category.slug"
          >
            {{ category.name }}
          </option>
        </select>
      </label>
    </form>

    <div class="mt-10">
      <CatalogNotice
        v-if="!token || error"
        tone="alert"
        title="Storefront could not load"
        description="This commissioner storefront is not available."
      />

      <CatalogNotice
        v-else-if="!data?.items.length"
        title="No equipment listed"
        description="This storefront has no equipment listed yet."
      />

      <CatalogNotice
        v-else-if="!items.length"
        title="No equipment matches"
        description="Try another search or category."
      />

      <div
        v-else
        class="grid items-stretch gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
      >
        <ProductCard
          v-for="product in items"
          :key="product.uuid"
          :product="product"
          :detail-to="commissionerStorefrontItemPath(host, product.slug)"
        />
      </div>
    </div>
  </section>
</template>
