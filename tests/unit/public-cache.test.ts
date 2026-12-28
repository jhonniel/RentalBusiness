import { describe, expect, it } from 'vitest'
import {
  isPublicCacheableApiPath,
  publicCacheKey,
} from '../../utils/public-cache'
import {
  clearPublicMemoryCache,
  readPublicMemoryCache,
  withPublicCache,
  writePublicMemoryCache,
} from '../../server/utils/public-cache'

describe('public cache paths', () => {
  it('caches public storefront reads and leaves live or private APIs alone', () => {
    expect(isPublicCacheableApiPath('/api/products')).toBe(true)
    expect(isPublicCacheableApiPath('/api/products?pageSize=24')).toBe(true)
    expect(isPublicCacheableApiPath('/api/products/starlink-mini')).toBe(true)
    expect(isPublicCacheableApiPath('/api/categories')).toBe(true)
    expect(isPublicCacheableApiPath('/api/advertise')).toBe(true)
    expect(isPublicCacheableApiPath('/api/faqs')).toBe(true)
    expect(isPublicCacheableApiPath('/api/feedback/showcase')).toBe(true)

    expect(isPublicCacheableApiPath('/api/availability')).toBe(false)
    expect(isPublicCacheableApiPath('/api/availability/calendar')).toBe(false)
    expect(isPublicCacheableApiPath('/api/admin/products')).toBe(false)
    expect(isPublicCacheableApiPath('/api/auth/me')).toBe(false)
    expect(isPublicCacheableApiPath('/api/rentals')).toBe(false)
    expect(isPublicCacheableApiPath('/api/payment-methods')).toBe(false)
  })

  it('builds a stable cache key from path and query', () => {
    expect(publicCacheKey('/api/products', { pageSize: 24, search: '' })).toBe('/api/products?pageSize=24')
    expect(publicCacheKey('/api/products?page=2&categorySlug=cameras')).toBe('/api/products?categorySlug=cameras&page=2')
  })
})

describe('public memory cache', () => {
  it('returns a stored value until it is cleared', async () => {
    clearPublicMemoryCache()
    writePublicMemoryCache('/api/advertise', { items: [1] })
    expect(readPublicMemoryCache('/api/advertise')).toEqual({ items: [1] })

    let loads = 0
    const first = await withPublicCache('/api/faqs', undefined, async () => {
      loads += 1
      return ['faq']
    })
    const second = await withPublicCache('/api/faqs', undefined, async () => {
      loads += 1
      return ['fresh']
    })

    expect(first).toEqual(['faq'])
    expect(second).toEqual(['faq'])
    expect(loads).toBe(1)

    clearPublicMemoryCache()
    expect(readPublicMemoryCache('/api/advertise')).toBeNull()
  })

  it('shares one load between concurrent requests and drops a load cleared midway', async () => {
    clearPublicMemoryCache()
    let loads = 0
    const loader = async () => {
      loads += 1
      return ['category']
    }
    await Promise.all([
      withPublicCache('/api/categories', undefined, loader),
      withPublicCache('/api/categories', undefined, loader),
    ])
    expect(loads).toBe(1)

    clearPublicMemoryCache()
    const stale = withPublicCache('/api/categories', undefined, loader)
    clearPublicMemoryCache()
    await stale
    expect(readPublicMemoryCache('/api/categories')).toBeNull()
  })
})
