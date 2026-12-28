import {
  APP_DESCRIPTION,
  APP_NAME,
  BUSINESS_ADDRESS,
  BUSINESS_CITY,
  BUSINESS_COUNTRY,
  BUSINESS_CURRENCY,
  BUSINESS_EMAIL,
  BUSINESS_LOCALE,
  BUSINESS_REGION,
  FACEBOOK_URL,
  INSTAGRAM_URL,
  WEBSITE_URL,
} from './constants'
import { HOW_IT_WORKS_INTRO, HOW_IT_WORKS_STEPS } from './site-content'

const PRIVATE_PATHS = [
  '/admin',
  '/dashboard',
  '/profile',
  '/my-rentals',
  '/notifications',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/confirm',
  '/accept-policies',
  '/join-referral',
  '/invite',
  '/receipts',
  '/rentals',
  '/payments',
  '/waivers',
  '/maintenance',
  '/feedback',
  '/commissioner',
]

const PUBLIC_SITEMAP_PATHS = [
  '/',
  '/products',
  '/about',
  '/faq',
  '/privacy',
  '/terms',
  '/cookies',
] as const

const LOCAL_ORIGIN = 'http://localhost:3000'
/** Older addresses of the live site. They must never show up in search results or shared links. */
const RETIRED_HOSTS = new Set(['jryrentals.vercel.app', 'www.jryrentals.online'])

/**
 * The address search engines and shared links should use.
 * A site still configured with one of its older addresses is published under the main domain,
 * so canonical links, the sitemap, and robots.txt all name one address.
 */
export function canonicalOrigin(configured?: string | null): string {
  const value = String(configured || '').trim().replace(/\/+$/, '')
  if (!value) {
    return LOCAL_ORIGIN
  }
  try {
    return RETIRED_HOSTS.has(new URL(value).hostname.toLowerCase()) ? WEBSITE_URL : value
  }
  catch {
    return LOCAL_ORIGIN
  }
}

export function normalizeSitePath(path: string): string {
  if (!path || path === '/') {
    return '/'
  }
  return path.startsWith('/') ? path : `/${path}`
}

export function siteCanonical(origin: string, path = '/'): string {
  const base = origin.replace(/\/$/, '')
  const next = normalizeSitePath(path)
  return new URL(next, `${base}/`).toString()
}

export function isPrivatePath(path: string): boolean {
  const next = normalizeSitePath(path)
  return PRIVATE_PATHS.some(prefix => next === prefix || next.startsWith(`${prefix}/`))
}

export function siteRobots(path: string): string {
  return isPrivatePath(path) ? 'noindex, nofollow' : 'index, follow'
}

export function defaultOgImage(origin: string): string {
  return siteCanonical(origin, '/og.png')
}

export function publicSitemapPaths() {
  return [...PUBLIC_SITEMAP_PATHS]
}

/** Index a category landing page. Search results and later pages point back at that page and stay out of the index. */
export function catalogIndexState(query: { category?: string, search?: string, page?: number, empty?: boolean }) {
  const category = query.category?.trim()
  const landing = category ? `/products?category=${encodeURIComponent(category)}` : '/products'
  // A category with nothing to rent yet has no content worth a search result.
  const emptyCategory = Boolean(category) && Boolean(query.empty)
  const indexable = !query.search?.trim() && !(query.page && query.page > 1) && !emptyCategory
  return {
    path: landing,
    robots: indexable ? 'index, follow' : 'noindex, follow',
    indexable,
  }
}

/** Category pages worth listing in the sitemap: active categories that have at least one public product. */
export function sitemapCategorySlugs(
  categories: Array<{ slug?: string | null, is_active?: boolean | null }>,
  products: Array<{ category_slug?: string | null }>,
) {
  const used = new Set(products.map(product => product.category_slug).filter(Boolean))
  return categories
    .filter(category => category.is_active && category.slug && used.has(category.slug))
    .map(category => String(category.slug))
}

export function robotsTxt(origin: string) {
  return [
    'User-agent: *',
    'Allow: /',
    ...PRIVATE_PATHS.map(path => `Disallow: ${path}`),
    'Disallow: /api',
    '',
    `Sitemap: ${siteCanonical(origin, '/sitemap.xml')}`,
    '',
  ].join('\n')
}

export function renderSitemap(urls: Array<{ loc: string, lastmod?: string | null }>) {
  const body = urls.map((url) => {
    const lastmod = url.lastmod && /^\d{4}-\d{2}-\d{2}/.test(url.lastmod)
      ? `\n    <lastmod>${escapeXml(url.lastmod.slice(0, 10))}</lastmod>`
      : ''
    return `  <url>\n    <loc>${escapeXml(url.loc)}</loc>${lastmod}\n  </url>`
  })
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...body,
    '</urlset>',
    '',
  ].join('\n')
}

function escapeXml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      default:
        return '&#39;'
    }
  })
}

/** One id for the shop, so every page's data points at the same business. */
function businessId(origin: string) {
  return `${siteCanonical(origin, '/')}#business`
}

export function organizationJsonLd(origin: string) {
  const url = siteCanonical(origin, '/')
  return {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    '@id': businessId(origin),
    'name': APP_NAME,
    'url': url,
    'description': APP_DESCRIPTION,
    'email': BUSINESS_EMAIL,
    'image': defaultOgImage(origin),
    'logo': siteCanonical(origin, '/logo.png'),
    'priceRange': '₱₱',
    'currenciesAccepted': BUSINESS_CURRENCY,
    'address': {
      '@type': 'PostalAddress',
      'addressLocality': BUSINESS_CITY,
      'addressRegion': BUSINESS_REGION,
      'addressCountry': BUSINESS_COUNTRY,
      'streetAddress': BUSINESS_ADDRESS,
    },
    'areaServed': {
      '@type': 'City',
      'name': BUSINESS_CITY,
    },
    'sameAs': [FACEBOOK_URL, INSTAGRAM_URL],
  }
}

export function websiteJsonLd(origin: string) {
  const url = siteCanonical(origin, '/')
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${url}#website`,
    'name': APP_NAME,
    'url': url,
    'description': APP_DESCRIPTION,
    'inLanguage': BUSINESS_LOCALE,
    'publisher': {
      '@type': 'LocalBusiness',
      '@id': businessId(origin),
      'name': APP_NAME,
      'url': url,
    },
    'potentialAction': {
      '@type': 'SearchAction',
      'target': {
        '@type': 'EntryPoint',
        'urlTemplate': `${url}products?search={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  }
}

export function productJsonLd(origin: string, product: {
  slug: string
  name: string
  description: string
  sku: string
  dailyPrice: number | null
  onSale?: boolean
  saleEndsAt?: string | null
  inStock: boolean
  images: Array<{ url: string }>
  category?: { name: string } | null
}) {
  const url = siteCanonical(origin, `/products/${product.slug}`)
  const images = product.images.map(image => image.url).filter(Boolean)

  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    'name': product.name,
    'description': product.description,
    'sku': product.sku,
    'url': url,
    ...(product.category?.name ? { category: product.category.name } : {}),
    'image': images.length ? images : [defaultOgImage(origin)],
    // The price is a rental rate per day, offered by the shop in Davao City.
    'offers': {
      '@type': 'Offer',
      'url': url,
      'priceCurrency': BUSINESS_CURRENCY,
      ...(product.dailyPrice === null
        ? {}
        : {
            price: product.dailyPrice,
            ...(product.onSale && product.saleEndsAt ? { priceValidUntil: product.saleEndsAt } : {}),
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              'price': product.dailyPrice,
              'priceCurrency': BUSINESS_CURRENCY,
              'unitCode': 'DAY',
              'unitText': 'day',
            },
          }),
      'businessFunction': 'http://purl.org/goodrelations/v1#LeaseOut',
      'availability': product.inStock
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      'areaServed': BUSINESS_CITY,
      'seller': {
        '@type': 'LocalBusiness',
        '@id': businessId(origin),
        'name': APP_NAME,
      },
    },
  }
}

export function breadcrumbJsonLd(origin: string, crumbs: Array<{ name: string, path: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': crumbs.map((crumb, index) => ({
      '@type': 'ListItem',
      'position': index + 1,
      'name': crumb.name,
      'item': siteCanonical(origin, crumb.path),
    })),
  }
}

export function howToJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    'name': `How to rent equipment from ${APP_NAME}`,
    'description': HOW_IT_WORKS_INTRO,
    'step': HOW_IT_WORKS_STEPS.map((step, index) => ({
      '@type': 'HowToStep',
      'position': index + 1,
      'name': step.title,
      'text': step.copy,
    })),
  }
}

export const CATALOG_DESCRIPTION = `Browse Starlink, drones, cameras, speakers, and camping gear for rent in ${BUSINESS_CITY}. See daily rates, check available dates, and book online.`

/** Page titles that say what people search for: the equipment, that it is for rent, and where. */
export function rentalPageTitle(name?: string | null) {
  return `${name?.trim() || 'Equipment'} for Rent in ${BUSINESS_CITY}`
}

/** Search result text for a product page, when the shop has not written a short description. */
export function productMetaDescription(product: { name: string, shortDescription?: string | null, description?: string | null }) {
  const written = product.shortDescription?.trim() || product.description?.trim()
  const base = `Rent the ${product.name} in ${BUSINESS_CITY} from ${APP_NAME}.`
  if (!written) {
    return `${base} Check available dates and book online.`
  }
  // Keep the shop's own words, and make sure the place is named for local searches.
  return written.toLowerCase().includes('davao') ? written : `${base} ${written}`
}

export function collectionJsonLd(origin: string, products: Array<{ slug: string, name: string }>, path = '/products') {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    'name': `Equipment for rent in ${BUSINESS_CITY}`,
    'url': siteCanonical(origin, path),
    'description': CATALOG_DESCRIPTION,
    'mainEntity': {
      '@type': 'ItemList',
      'itemListElement': products.map((product, index) => ({
        '@type': 'ListItem',
        'position': index + 1,
        'url': siteCanonical(origin, `/products/${product.slug}`),
        'name': product.name,
      })),
    },
  }
}

export function faqPageJsonLd(origin: string, faqs: Array<{ question: string, answer: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'name': `${APP_NAME} FAQs`,
    'url': siteCanonical(origin, '/faq'),
    'mainEntity': faqs.map(faq => ({
      '@type': 'Question',
      'name': faq.question,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': faq.answer,
      },
    })),
  }
}

export function aboutPageJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    'name': `About ${APP_NAME}`,
    'url': siteCanonical(origin, '/about'),
    'description': `${APP_NAME} is based in ${BUSINESS_CITY}. We make renting cameras, drones, and Starlink simple, convenient, and accessible.`,
    'mainEntity': organizationJsonLd(origin),
  }
}

/** JSON for a script tag that cannot close the tag early. */
export function serializeJsonLd(value: unknown) {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}
