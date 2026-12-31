<script setup lang="ts">
import type { CatalogProduct } from '~/types/catalog'
import type { CommissionerStorefront } from '~/types/commissioner-storefront'
import {
  commissionerShareToken,
  normalizeCommissionerReferralCode,
  rememberCommissionerReferral,
} from '~/utils/commissioner-referral'
import { commissionerStorefrontPath } from '~/utils/commissioner-storefront'
import { visibleCatalogPrices } from '~/utils/price-visibility'

definePageMeta({
  layout: 'default',
})

const route = useRoute()
const token = normalizeCommissionerReferralCode(route.params.id)
const slug = computed(() => String(route.params.slug || '').trim().toLowerCase())
const { isAdmin } = useAuth()
const { formatMoney } = useCurrency()

const { data, error } = token
  ? await useFetch<CommissionerStorefront>(`/api/commissioners/storefront/${token}`)
  : { data: ref(null), error: ref(null) }

if (data.value?.uuid) {
  rememberCommissionerReferral(data.value.uuid)
}

const host = computed(() => data.value
  ? commissionerShareToken({ uuid: data.value.uuid, referralCode: data.value.referralCode })
  : token || '')
const product = computed(() => data.value?.items.find((row: CatalogProduct) => row.slug === slug.value) || null)
const catalogHome = computed(() => host.value ? commissionerStorefrontPath(host.value) : '/')

useSiteMeta(() => ({
  title: product.value?.name || 'Commissioner storefront',
  path: token && slug.value ? `/c/${token}/${slug.value}` : '/c',
  image: product.value?.images[0]?.url,
  imageAlt: product.value?.images[0]?.alt || product.value?.name,
  robots: 'noindex, nofollow',
}))

const specEntries = computed(() => Object.entries(product.value?.specifications ?? {}))
const priceRows = computed(() => product.value ? visibleCatalogPrices(product.value) : [])
const billing = ref<'day' | 'hour'>('day')
</script>

<template>
  <section class="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
    <CatalogNotice
      v-if="!token || error || !product"
      tone="alert"
      title="Equipment is not listed"
      description="This equipment is not listed on this storefront."
    >
      <UButton
        :to="catalogHome"
        color="neutral"
        variant="outline"
      >
        Back to equipment
      </UButton>
    </CatalogNotice>

    <div
      v-else
      class="grid gap-10 lg:grid-cols-[1.1fr_0.9fr]"
    >
      <div class="storefront-card overflow-hidden rounded-2xl p-3 sm:p-4">
        <ProductGallery
          :name="product.name"
          :slug="product.slug"
          :images="product.images"
          :category-slug="product.category.slug"
        />
      </div>

      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5c6a64]">
          {{ product.category.name }}
        </p>
        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 class="text-2xl font-semibold tracking-tight break-words text-[#12201a] sm:text-4xl">
            {{ product.name }}
          </h1>
        </div>
        <p class="mt-3 text-[#5c6a64]">
          {{ product.shortDescription || product.description }}
        </p>

        <dl
          v-if="priceRows.length"
          class="storefront-card mt-6 grid gap-3 rounded-2xl p-4 text-sm sm:p-5"
        >
          <div
            v-for="(row, index) in priceRows"
            :key="row.key"
            class="flex justify-between gap-4 border-b border-[#12201a]/8 pb-3 last:border-0 last:pb-0"
            :class="index === 0 ? 'font-medium' : ''"
          >
            <dt class="text-[#5c6a64]">
              {{ row.label }}
            </dt>
            <dd class="text-right text-[#12201a] tabular-nums">
              {{ formatMoney(row.amount) }}
            </dd>
          </div>
        </dl>

        <AvailabilityChecker
          v-model:billing="billing"
          class="mt-6"
          :product-uuid="product.uuid"
          :product-slug="product.slug"
          :hourly-enabled="false"
          :daily-price="product.dailyPrice"
          :host="host"
          :catalog-to="catalogHome"
          :initial-starts-on="typeof route.query.startsOn === 'string' ? route.query.startsOn : undefined"
          :initial-ends-on="typeof route.query.endsOn === 'string' ? route.query.endsOn : undefined"
          :initial-pickup-time="typeof route.query.pickupTime === 'string' ? route.query.pickupTime : undefined"
        />
      </div>

      <div class="space-y-4 lg:col-span-2">
        <div
          v-if="isAdmin && product.uuid"
          class="flex justify-end"
        >
          <UButton
            :to="`/admin/products/${product.uuid}`"
            color="neutral"
            variant="outline"
            size="sm"
            class="rounded-full"
          >
            Edit kit details
          </UButton>
        </div>

        <section
          v-if="product.description"
          class="storefront-card rounded-2xl p-5 sm:p-6"
        >
          <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
            <UIcon
              name="i-lucide-info"
              class="size-4 text-[#5c6a64]"
            />
            About this kit
          </h2>
          <p class="mt-3 whitespace-pre-line text-sm leading-7 text-[#3b4a44]">
            {{ product.description }}
          </p>
        </section>

        <section
          v-if="specEntries.length"
          class="storefront-card rounded-2xl p-5 sm:p-6"
        >
          <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
            <UIcon
              name="i-lucide-list"
              class="size-4 text-[#5c6a64]"
            />
            Specifications
          </h2>
          <dl class="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <div
              v-for="[key, value] in specEntries"
              :key="key"
              class="rounded-xl border border-[#12201a]/8 bg-[#f7f8f7] px-4 py-3"
            >
              <dt class="text-[#5c6a64]">
                {{ key }}
              </dt>
              <dd class="mt-1 text-[#12201a]">
                {{ value }}
              </dd>
            </div>
          </dl>
        </section>

        <section
          v-if="product.includedAccessories.length"
          class="storefront-card rounded-2xl p-5 sm:p-6"
        >
          <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
            <UIcon
              name="i-lucide-package"
              class="size-4 text-[#5c6a64]"
            />
            Included accessories
          </h2>
          <ul class="mt-4 grid gap-2 text-sm text-[#3b4a44] sm:grid-cols-2">
            <li
              v-for="accessory in product.includedAccessories"
              :key="accessory"
              class="flex items-center gap-2 rounded-xl border border-[#12201a]/8 px-3 py-2.5"
            >
              <UIcon
                name="i-lucide-check"
                class="size-4 shrink-0 text-emerald-700"
              />
              {{ accessory }}
            </li>
          </ul>
        </section>

        <section
          v-if="product.rentalRules"
          class="storefront-card rounded-2xl p-5 sm:p-6"
        >
          <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
            <UIcon
              name="i-lucide-scroll-text"
              class="size-4 text-[#5c6a64]"
            />
            Rental rules
          </h2>
          <p class="mt-3 whitespace-pre-line text-sm leading-7 text-[#3b4a44]">
            {{ product.rentalRules }}
          </p>
        </section>
      </div>
    </div>
  </section>
</template>
