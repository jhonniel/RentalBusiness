import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { sortDeviceLookupAds, toPublicDeviceLookupAd } from '../../utils/device-lookup-ad'
import { deviceLookupAdInputSchema } from '../../utils/device-lookup-ad-validation'
import {
  DEFAULT_DEVICE_LOOKUP_ACCENT,
  DEFAULT_DEVICE_LOOKUP_THEME,
  DEVICE_LOOKUP_PAGE_SETTING_KEY,
  normalizeDeviceLookupPageAppearance,
} from '../../utils/device-lookup-page'
import { deviceLookupPageAppearanceSchema } from '../../utils/device-lookup-page-validation'
import { STORAGE_BUCKETS } from '../../utils/storage'

const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261201120000_device_lookup_ads.sql'),
  'utf8',
)

describe('device lookup ads', () => {
  it('creates the table, RLS, and public image bucket', () => {
    expect(migration).toContain('create table if not exists public.device_lookup_ads')
    expect(migration).toContain('device_lookup_ads_public_read')
    expect(migration).toContain('device_lookup_ads_admin_write')
    expect(migration).toContain('device-lookup-ad-images')
    expect(migration).toContain('device_lookup_ads_content_check')
    expect(STORAGE_BUCKETS.deviceLookupAdImages).toBe('device-lookup-ad-images')
  })

  it('maps and sorts public ads without database ids', () => {
    const mapped = toPublicDeviceLookupAd({
      uuid: '11111111-1111-4111-8111-111111111111',
      title: 'Extend by the hour',
      subtitle: 'Ask the shop',
      image_storage_path: '11111111-1111-4111-8111-111111111111/cover.jpg',
      link_url: 'https://jryrentals.com',
      sort_order: 20,
      is_active: true,
      updated_at: '2026-12-01T00:00:00Z',
    }, 'https://example.supabase.co')
    expect(mapped).toMatchObject({
      title: 'Extend by the hour',
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/device-lookup-ad-images/11111111-1111-4111-8111-111111111111/cover.jpg',
      linkUrl: 'https://jryrentals.com',
    })
    expect(mapped).not.toHaveProperty('id')
    expect(sortDeviceLookupAds([
      { ...mapped, sortOrder: 30, title: 'B' },
      { ...mapped, sortOrder: 10, title: 'A' },
    ]).map(ad => ad.title)).toEqual(['A', 'B'])
  })

  it('validates promo input', () => {
    expect(deviceLookupAdInputSchema.parse({
      title: 'New kit',
      subtitle: 'Now available',
      linkUrl: 'https://jryrentals.com/products',
      sortOrder: 10,
      isActive: true,
    })).toMatchObject({ title: 'New kit', isActive: true })
    expect(deviceLookupAdInputSchema.parse({
      title: '',
      linkUrl: '',
      sortOrder: 0,
      isActive: false,
    }).linkUrl).toBeNull()
    expect(deviceLookupAdInputSchema.safeParse({
      title: 'x',
      linkUrl: 'not-a-url',
      sortOrder: 0,
      isActive: true,
    }).success).toBe(false)
  })

  it('normalizes and validates page appearance', () => {
    expect(DEVICE_LOOKUP_PAGE_SETTING_KEY).toBe('device_lookup_page')
    expect(normalizeDeviceLookupPageAppearance(null)).toEqual({
      theme: DEFAULT_DEVICE_LOOKUP_THEME,
      accentColor: DEFAULT_DEVICE_LOOKUP_ACCENT,
    })
    expect(normalizeDeviceLookupPageAppearance({
      theme: 'christmas',
      accentColor: '#c1121f',
    })).toEqual({ theme: 'christmas', accentColor: '#c1121f' })
    expect(normalizeDeviceLookupPageAppearance({
      theme: 'not-a-theme',
      accentColor: 'red',
    })).toEqual({
      theme: DEFAULT_DEVICE_LOOKUP_THEME,
      accentColor: DEFAULT_DEVICE_LOOKUP_ACCENT,
    })
    expect(deviceLookupPageAppearanceSchema.parse({
      theme: 'valentine',
      accentColor: '#e11d48',
    })).toEqual({ theme: 'valentine', accentColor: '#e11d48' })
    expect(deviceLookupPageAppearanceSchema.safeParse({
      theme: 'nope',
      accentColor: '#e11d48',
    }).success).toBe(false)
  })
})
