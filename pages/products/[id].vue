<script setup lang="ts">
import type { CatalogProduct } from '~/types/catalog'
import { visibleCatalogPrices } from '~/utils/price-visibility'
import { breadcrumbJsonLd, productJsonLd, productMetaDescription, rentalPageTitle, serializeJsonLd } from '~/utils/seo'

const route = useRoute()
const identifier = computed(() => String(route.params.id))
const { isAdmin } = useAuth()
const { formatMoney } = useCurrency()

const { data: product, error } = await usePublicFetch<CatalogProduct>(
  () => `/api/products/${identifier.value}`,
)

if (error.value?.statusCode === 404) {
  throw createError({
    statusCode: 404,
    statusMessage: 'Product not found',
  })
}

useSiteMeta(() => ({
  title: rentalPageTitle(product.value?.name),
  description: product.value ? productMetaDescription(product.value) : undefined,
  path: `/products/${product.value?.slug || identifier.value}`,
  image: product.value?.images[0]?.url,
  imageAlt: product.value?.images[0]?.alt || product.value?.name,
  ogType: 'product',
}))

const origin = useSiteOrigin()
useHead({
  script: product.value
    ? [
        {
          key: 'product-jsonld',
          type: 'application/ld+json',
          innerHTML: serializeJsonLd(productJsonLd(origin, product.value)),
        },
        {
          key: 'breadcrumb-jsonld',
          type: 'application/ld+json',
          innerHTML: serializeJsonLd(breadcrumbJsonLd(origin, [
            { name: 'Home', path: '/' },
            { name: 'Equipment', path: '/products' },
            { name: product.value.name, path: `/products/${product.value.slug}` },
          ])),
        },
      ]
    : [],
})

const specEntries = computed(() => Object.entries(product.value?.specifications ?? {}))
const priceRows = computed(() => product.value ? visibleCatalogPrices(product.value) : [])
const billing = ref<'day' | 'hour'>('day')
const dayRateKeys = new Set(['daily', 'weekly', 'monthly'])
const shownPrices = computed(() => {
  const current = product.value
  if (!current) {
    return []
  }
  const rows = priceRows.value.filter((row) => {
    if (billing.value !== 'hour') {
      return true
    }
    return !dayRateKeys.has(row.key) && row.key !== 'lateFee'
  })
  if (billing.value === 'hour' && current.hourlyEnabled) {
    const hourRows = [
      ...(current.hourlyPrice !== null ? [{ key: 'hourly', label: 'Hourly', amount: current.hourlyPrice }] : []),
      ...(current.hourlyLateFee ? [{ key: 'hourlyLateFee', label: 'Late fee / hour', amount: current.hourlyLateFee }] : []),
    ]
    return [...hourRows, ...rows]
  }
  return rows
})
</script>

<template>
  <section class="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
    <CatalogNotice
      v-if="error?.statusCode === 503"
      title="Catalog is not connected"
      description="Add live Supabase credentials to load this product."
    >
      <UButton
        to="/products"
        color="neutral"
        variant="outline"
      >
        Back to equipment
      </UButton>
    </CatalogNotice>

    <CatalogNotice
      v-else-if="error"
      tone="alert"
      title="Product could not load"
      description="Try again in a moment or return to the catalog."
    >
      <UButton
        to="/products"
        color="neutral"
        variant="outline"
      >
        Back to equipment
      </UButton>
    </CatalogNotice>

    <div
      v-else-if="product"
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
          <span
            v-if="product.comingSoon"
            class="inline-flex shrink-0 rounded-full bg-[#12201a] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white"
          >
            Available soon
          </span>
          <span
            v-if="product.onSale || product.onHourlySale"
            class="inline-flex shrink-0 rounded-full bg-[#9b2c2c] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-white"
          >
            {{ product.saleBadge || 'Sale' }}
          </span>
        </div>
        <p class="mt-3 text-[#5c6a64]">
          {{ product.shortDescription || product.description }}
        </p>

        <Transition
          name="billing-fade"
          mode="out-in"
        >
          <dl
            v-if="shownPrices.length"
            :key="billing"
            class="storefront-card mt-6 grid gap-3 rounded-2xl p-4 text-sm sm:p-5"
          >
            <div
              v-for="(row, index) in shownPrices"
              :key="row.key"
              class="flex justify-between gap-4 border-b border-[#12201a]/8 pb-3 last:border-0 last:pb-0"
              :class="index === 0 ? 'font-medium' : ''"
            >
              <dt class="text-[#5c6a64]">
                {{ row.label }}
              </dt>
              <dd class="text-right text-[#12201a] tabular-nums">
                <span
                  v-if="row.key === 'daily' && product.onSale && product.originalDailyPrice != null"
                  class="mr-2 font-normal text-[#8a9690] line-through"
                >{{ formatMoney(product.originalDailyPrice) }}</span>
                <span
                  v-if="row.key === 'weekly' && product.originalWeeklyPrice != null"
                  class="mr-2 font-normal text-[#8a9690] line-through"
                >{{ formatMoney(product.originalWeeklyPrice) }}</span>
                <span
                  v-if="row.key === 'hourly' && product.onHourlySale && product.originalHourlyPrice != null"
                  class="mr-2 font-normal text-[#8a9690] line-through"
                >{{ formatMoney(product.originalHourlyPrice) }}</span>
                {{ formatMoney(row.amount) }}
              </dd>
            </div>
          </dl>
        </Transition>

        <CatalogNotice
          v-if="product.comingSoon"
          class="mt-6"
          title="Available soon"
          description="This kit is not open for booking yet. Check back when it is listed as available."
        />

        <template v-else>
          <AvailabilityChecker
            v-model:billing="billing"
            class="mt-6"
            :product-uuid="product.uuid"
            :product-slug="product.slug"
            :hourly-enabled="product.hourlyEnabled"
            :hourly-price="product.hourlyPrice"
            :hourly-late-fee="product.hourlyLateFee"
            :hourly-discount="product.hourlyDiscount"
            :hourly-less="product.hourlyLess"
            :hourly-less-hours="product.hourlyLessHours"
            :hourly-less-min-hours="product.hourlyLessMinHours"
            :daily-price="product.dailyPrice"
            :original-daily-price="product.onSale ? product.originalDailyPrice : null"
            :original-hourly-price="product.onHourlySale ? product.originalHourlyPrice : null"
            :initial-starts-on="typeof route.query.startsOn === 'string' ? route.query.startsOn : undefined"
            :initial-ends-on="typeof route.query.endsOn === 'string' ? route.query.endsOn : undefined"
            :initial-pickup-time="typeof route.query.pickupTime === 'string' ? route.query.pickupTime : undefined"
          />
        </template>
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
              v-for="item in product.includedAccessories"
              :key="item"
              class="flex items-center gap-2 rounded-xl border border-[#12201a]/8 px-3 py-2.5"
            >
              <UIcon
                name="i-lucide-check"
                class="size-4 shrink-0 text-emerald-700"
              />
              {{ item }}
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
