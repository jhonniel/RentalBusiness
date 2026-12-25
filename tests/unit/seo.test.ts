import { describe, expect, it } from 'vitest'
import { CATALOG_DESCRIPTION, sitemapCategorySlugs, aboutPageJsonLd, breadcrumbJsonLd, canonicalOrigin, catalogIndexState, collectionJsonLd, defaultOgImage, howToJsonLd, isPrivatePath, organizationJsonLd, productJsonLd, productMetaDescription, publicSitemapPaths, renderSitemap, rentalPageTitle, robotsTxt, siteCanonical, siteRobots, websiteJsonLd } from '../../utils/seo'
import { APP_DESCRIPTION } from '../../utils/constants'

describe('canonicalOrigin', () => {
  it('publishes the live site under jryrentals.online, whatever older address is configured', () => {
    expect(canonicalOrigin('https://jryrentals.online')).toBe('https://jryrentals.online')
    expect(canonicalOrigin('https://jryrentals.online/')).toBe('https://jryrentals.online')
    expect(canonicalOrigin('https://jryrentals.vercel.app')).toBe('https://jryrentals.online')
    expect(canonicalOrigin('https://JRYRentals.vercel.app/')).toBe('https://jryrentals.online')
    expect(canonicalOrigin('https://www.jryrentals.online')).toBe('https://jryrentals.online')
  })

  it('leaves local and other addresses alone', () => {
    expect(canonicalOrigin('http://localhost:3000')).toBe('http://localhost:3000')
    expect(canonicalOrigin('https://lumen.test')).toBe('https://lumen.test')
    expect(canonicalOrigin('')).toBe('http://localhost:3000')
    expect(canonicalOrigin(null)).toBe('http://localhost:3000')
    expect(canonicalOrigin('not a url')).toBe('http://localhost:3000')
  })

  it('names the main domain in robots.txt, canonical links, and shared images', () => {
    const origin = canonicalOrigin('https://jryrentals.vercel.app')
    expect(robotsTxt(origin)).toContain('Sitemap: https://jryrentals.online/sitemap.xml')
    expect(siteCanonical(origin, '/products/starlink-mini')).toBe('https://jryrentals.online/products/starlink-mini')
    expect(defaultOgImage(origin)).toBe('https://jryrentals.online/og.png')
    expect(organizationJsonLd(origin).url).toBe('https://jryrentals.online/')
  })
})

describe('search result text', () => {
  it('says what is for rent and where in page titles', () => {
    expect(rentalPageTitle('Starlink Mini')).toBe('Starlink Mini for Rent in Davao City')
    expect(rentalPageTitle('Drones')).toBe('Drones for Rent in Davao City')
    expect(rentalPageTitle()).toBe('Equipment for Rent in Davao City')
    expect(rentalPageTitle('  ')).toBe('Equipment for Rent in Davao City')
  })

  it('names Davao City in every product description', () => {
    expect(productMetaDescription({ name: 'Starlink Mini' }))
      .toBe('Rent the Starlink Mini in Davao City from JRY Rentals. Check available dates and book online.')
    expect(productMetaDescription({ name: 'Starlink Mini', shortDescription: 'Fast internet anywhere.' }))
      .toBe('Rent the Starlink Mini in Davao City from JRY Rentals. Fast internet anywhere.')
    expect(productMetaDescription({ name: 'Starlink Mini', shortDescription: ' ', description: 'Portable satellite internet.' }))
      .toBe('Rent the Starlink Mini in Davao City from JRY Rentals. Portable satellite internet.')
    expect(productMetaDescription({ name: 'Starlink Mini', shortDescription: 'Starlink rental for Davao trips.' }))
      .toBe('Starlink rental for Davao trips.')
  })

  it('keeps the site and catalog descriptions a useful length', () => {
    for (const text of [APP_DESCRIPTION, CATALOG_DESCRIPTION]) {
      expect(text).toContain('Davao City')
      expect(text.length).toBeGreaterThanOrEqual(110)
      expect(text.length).toBeLessThanOrEqual(160)
    }
  })
})

describe('siteCanonical', () => {
  it('joins origin and path without a double slash', () => {
    expect(siteCanonical('https://lumen.test/', '/products')).toBe('https://lumen.test/products')
    expect(siteCanonical('https://lumen.test', 'products/sony-a7')).toBe('https://lumen.test/products/sony-a7')
  })
})

describe('site robots', () => {
  it('marks account and admin paths as noindex', () => {
    expect(isPrivatePath('/admin/reports')).toBe(true)
    expect(isPrivatePath('/dashboard')).toBe(true)
    expect(isPrivatePath('/maintenance')).toBe(true)
    expect(isPrivatePath('/waivers/sign/11111111-1111-4111-8111-111111111111')).toBe(true)
    expect(siteRobots('/login')).toBe('noindex, nofollow')
    expect(siteRobots('/maintenance')).toBe('noindex, nofollow')
    expect(siteRobots('/accept-policies')).toBe('noindex, nofollow')
    expect(siteRobots('/join-referral')).toBe('noindex, nofollow')
    expect(siteRobots('/invite/ABCD2345')).toBe('noindex, nofollow')
    expect(siteRobots('/products')).toBe('index, follow')
    expect(siteRobots('/')).toBe('index, follow')
    expect(siteRobots('/privacy')).toBe('index, follow')
    expect(siteRobots('/terms')).toBe('index, follow')
    expect(siteRobots('/cookies')).toBe('index, follow')
    expect(isPrivatePath('/feedback/abc')).toBe(true)
    expect(isPrivatePath('/commissioner')).toBe(true)
    expect(siteRobots('/feedback/abc')).toBe('noindex, nofollow')
  })

  it('indexes a category page and keeps search results out', () => {
    expect(catalogIndexState({})).toMatchObject({ path: '/products', robots: 'index, follow' })
    expect(catalogIndexState({ category: 'drones' })).toMatchObject({
      path: '/products?category=drones',
      robots: 'index, follow',
      indexable: true,
    })
    expect(catalogIndexState({ category: 'drones', search: 'mini' }).robots).toBe('noindex, follow')
    expect(catalogIndexState({ page: 2 }).robots).toBe('noindex, follow')
  })

  it('keeps a category with nothing to rent out of search results and the sitemap', () => {
    expect(catalogIndexState({ category: 'lenses', empty: true })).toMatchObject({
      path: '/products?category=lenses',
      robots: 'noindex, follow',
      indexable: false,
    })
    expect(catalogIndexState({ category: 'lenses', empty: false }).robots).toBe('index, follow')
    // The main catalog page always stays in search results.
    expect(catalogIndexState({ empty: true }).robots).toBe('index, follow')

    const categories = [
      { slug: 'starlink', is_active: true },
      { slug: 'lenses', is_active: true },
      { slug: 'drones', is_active: false },
      { slug: 'audio', is_active: true },
      { slug: null, is_active: true },
    ]
    const products = [
      { category_slug: 'starlink' },
      { category_slug: 'audio' },
      { category_slug: 'audio' },
      { category_slug: 'drones' },
      { category_slug: null },
    ]
    expect(sitemapCategorySlugs(categories, products)).toEqual(['starlink', 'audio'])
    expect(sitemapCategorySlugs(categories, [])).toEqual([])
  })

  it('publishes robots and a sitemap without private urls', () => {
    const robots = robotsTxt('https://jryrentals.com')
    expect(robots).toContain('Disallow: /feedback')
    expect(robots).toContain('Disallow: /commissioner')
    expect(robots).toContain('Sitemap: https://jryrentals.com/sitemap.xml')

    const xml = renderSitemap([
      { loc: 'https://jryrentals.com/products?category=drones' },
      { loc: 'https://jryrentals.com/products/starlink', lastmod: '2026-11-19T00:00:00.000Z' },
    ])
    expect(xml).toContain('<loc>https://jryrentals.com/products?category=drones</loc>')
    expect(xml).toContain('<lastmod>2026-11-19</lastmod>')
  })
})

describe('organization JSON-LD', () => {
  it('uses the public site name, Davao address, and Facebook profile', () => {
    const json = organizationJsonLd('https://lumen.test')
    expect(json.name).toBe('JRY Rentals')
    expect(json.url).toBe('https://lumen.test/')
    expect(json['@type']).toBe('LocalBusiness')
    expect(json.address.addressLocality).toBe('Davao City')
    expect(json.address.addressRegion).toBe('Davao del Sur')
    expect(json.areaServed).toEqual({ '@type': 'City', 'name': 'Davao City' })
    expect(json['@id']).toBe('https://lumen.test/#business')
    expect(websiteJsonLd('https://lumen.test').publisher['@id']).toBe(json['@id'])
    expect(json).not.toHaveProperty('telephone')
    expect(json.sameAs).toContain('https://www.facebook.com/jryrentals/')
    expect(json.sameAs).toContain('https://www.instagram.com/jryrentals')
    expect(defaultOgImage('https://lumen.test')).toBe('https://lumen.test/og.png')
    expect(publicSitemapPaths()).toEqual(['/', '/products', '/about', '/faq', '/privacy', '/terms', '/cookies'])
    expect(websiteJsonLd('https://lumen.test').potentialAction['query-input']).toBe('required name=search_term_string')
  })

  it('describes a catalog product without exposing internal ids', () => {
    const json = productJsonLd('https://lumen.test', {
      slug: 'dji-air-3',
      name: 'DJI Air 3',
      description: 'Dual-camera drone.',
      sku: 'DRN-AIR3-001',
      dailyPrice: 3500,
      inStock: true,
      images: [{ url: 'https://cdn.example/drone.png' }],
      category: { name: 'Drones' },
    })
    expect(json.url).toBe('https://lumen.test/products/dji-air-3')
    expect(json.category).toBe('Drones')
    // The price is a rental rate per day from the shop, not a sale price or the maker's brand.
    expect(json).not.toHaveProperty('brand')
    expect(json.offers).toMatchObject({
      price: 3500,
      priceSpecification: { price: 3500, priceCurrency: 'PHP', unitCode: 'DAY' },
      businessFunction: 'http://purl.org/goodrelations/v1#LeaseOut',
      seller: { '@id': 'https://lumen.test/#business', 'name': 'JRY Rentals' },
    })
    const unpriced = productJsonLd('https://lumen.test', {
      slug: 'tent',
      name: 'Tent',
      description: 'Tent.',
      sku: 'TNT-001',
      dailyPrice: null,
      inStock: false,
      images: [],
    })
    expect(unpriced.offers).not.toHaveProperty('price')
    expect(unpriced.offers).not.toHaveProperty('priceSpecification')
    expect(unpriced.offers.availability).toContain('OutOfStock')
    expect(unpriced.image).toEqual(['https://lumen.test/og.png'])
    const crumbs = breadcrumbJsonLd('https://lumen.test', [
      { name: 'Home', path: '/' },
      { name: 'Equipment', path: '/products' },
    ])

    expect(json).not.toHaveProperty('id')
    expect(json.offers.priceCurrency).toBe('PHP')
    expect(json.offers.availability).toContain('InStock')
    expect(crumbs.itemListElement[1].item).toBe('https://lumen.test/products')
    expect(howToJsonLd().step.map(step => step.name)).toContain('Message us to confirm')
    expect(aboutPageJsonLd('https://lumen.test').url).toBe('https://lumen.test/about')
    expect(collectionJsonLd('https://lumen.test', [{ slug: 'dji-air-3', name: 'DJI Air 3' }]).mainEntity.itemListElement[0].url)
      .toBe('https://lumen.test/products/dji-air-3')
  })
})
