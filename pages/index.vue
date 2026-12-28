<script setup lang="ts">
import type { CatalogListResponse } from '~/types/catalog'
import { APP_DESCRIPTION } from '~/utils/constants'
import { howToJsonLd, organizationJsonLd, websiteJsonLd, serializeJsonLd } from '~/utils/seo'

useSiteMeta({
  title: 'Starlink, Drone & Camera Rentals in Davao City',
  description: APP_DESCRIPTION,
  path: '/',
})

const config = useRuntimeConfig()
const origin = useSiteOrigin()
// Ownership codes from Google Search Console and Bing Webmaster Tools. They are public by design.
const verification = [
  { name: 'google-site-verification', content: String(config.public.googleSiteVerification || '') },
  { name: 'msvalidate.01', content: String(config.public.bingSiteVerification || '') },
].filter(tag => tag.content)
useHead({
  meta: verification,
  script: [
    {
      key: 'organization-jsonld',
      type: 'application/ld+json',
      innerHTML: serializeJsonLd(organizationJsonLd(origin)),
    },
    {
      key: 'website-jsonld',
      type: 'application/ld+json',
      innerHTML: serializeJsonLd(websiteJsonLd(origin)),
    },
    {
      key: 'howto-jsonld',
      type: 'application/ld+json',
      innerHTML: serializeJsonLd(howToJsonLd()),
    },
  ],
})

const { data: catalog } = await usePublicFetch<CatalogListResponse>('/api/products', {
  query: { pageSize: 24 },
  fatal: false,
})

const catalogProducts = computed(() => catalog.value?.items ?? [])
</script>

<template>
  <div>
    <LandingAdvertiseModal />
    <StorefrontHero />
    <AvailabilityBar :products="catalogProducts" />
    <FeaturedRentals
      v-if="catalogProducts.length"
      :products="catalogProducts"
    />
    <HowItWorks />
  </div>
</template>
