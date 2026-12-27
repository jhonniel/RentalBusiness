import { describe, expect, it } from 'vitest'
import {
  landingAdvertiseHasContent,
  sortLandingAdvertise,
  toPublicLandingAdvertise,
} from '../../utils/landing-advertise'
import { landingAdvertiseInputSchema } from '../../utils/landing-advertise-validation'
import {
  isMissingLandingAdvertiseImages,
  isMissingLandingAdvertiseLink,
  isMissingLandingAdvertiseMany,
  isMissingLandingAdvertiseTable,
} from '../../server/repositories/landing-advertise.repository'

describe('landing advertise', () => {
  it('hides an advertise until it is active and has content', () => {
    expect(toPublicLandingAdvertise({
      uuid: '11111111-1111-4111-8111-111111111111',
      title: 'Weekend sale',
      body: 'Book a camera today.',
      image_storage_path: null,
      link_url: null,
      sort_order: 10,
      is_active: false,
    }).isActive).toBe(false)
    expect(toPublicLandingAdvertise({
      uuid: '11111111-1111-4111-8111-111111111111',
      title: 'Weekend sale',
      body: 'Book a camera today.',
      image_storage_path: 'ad/photo.jpg',
      link_url: 'https://jryrentals.com/products',
      sort_order: 20,
      is_active: true,
    }, 'https://example.supabase.co')).toMatchObject({
      isActive: true,
      title: 'Weekend sale',
      sortOrder: 20,
      linkUrl: 'https://jryrentals.com/products',
      imageUrl: 'https://example.supabase.co/storage/v1/object/public/landing-ad-images/ad/photo.jpg',
      images: [{
        uuid: '11111111-1111-4111-8111-111111111111-cover',
        url: 'https://example.supabase.co/storage/v1/object/public/landing-ad-images/ad/photo.jpg',
        sortOrder: 0,
      }],
    })
    expect(toPublicLandingAdvertise({
      uuid: '11111111-1111-4111-8111-111111111111',
      title: 'Weekend sale',
      body: 'Book a camera today.',
      image_storage_path: 'ad/cover.jpg',
      link_url: null,
      sort_order: 20,
      is_active: true,
    }, 'https://example.supabase.co', [
      {
        uuid: '33333333-3333-4333-8333-333333333333',
        ad_uuid: '11111111-1111-4111-8111-111111111111',
        storage_path: 'ad/second.jpg',
        sort_order: 20,
      },
      {
        uuid: '22222222-2222-4222-8222-222222222222',
        ad_uuid: '11111111-1111-4111-8111-111111111111',
        storage_path: 'ad/first.jpg',
        sort_order: 10,
      },
    ]).images.map(image => image.url)).toEqual([
      'https://example.supabase.co/storage/v1/object/public/landing-ad-images/ad/first.jpg',
      'https://example.supabase.co/storage/v1/object/public/landing-ad-images/ad/second.jpg',
    ])
  })

  it('keeps many ads in admin order', () => {
    const items = sortLandingAdvertise([
      toPublicLandingAdvertise({
        uuid: '22222222-2222-4222-8222-222222222222',
        title: 'Second',
        body: '',
        image_storage_path: null,
        link_url: null,
        sort_order: 20,
        is_active: true,
      }),
      toPublicLandingAdvertise({
        uuid: '11111111-1111-4111-8111-111111111111',
        title: 'First',
        body: '',
        image_storage_path: null,
        link_url: null,
        sort_order: 10,
        is_active: true,
      }),
    ])
    expect(items.map(item => item.title)).toEqual(['First', 'Second'])
  })

  it('needs a title, text, or image before it can show', () => {
    expect(landingAdvertiseHasContent({ title: '  ', body: '' })).toBe(false)
    expect(landingAdvertiseHasContent({ title: 'Sale' })).toBe(true)
    expect(landingAdvertiseInputSchema.parse({
      title: ' Weekend sale ',
      body: ' Book now. ',
      sortOrder: 10,
      isActive: true,
    })).toEqual({
      title: 'Weekend sale',
      body: 'Book now.',
      linkUrl: null,
      sortOrder: 10,
      isActive: true,
    })
    expect(landingAdvertiseInputSchema.parse({
      title: 'Sale',
      body: '',
      linkUrl: '',
      sortOrder: 0,
      isActive: true,
    }).linkUrl).toBeNull()
    expect(landingAdvertiseInputSchema.safeParse({
      title: 'Sale',
      body: '',
      linkUrl: 'not-a-url',
      sortOrder: 0,
      isActive: true,
    }).success).toBe(false)
  })

  it('does not treat a missing sort_order column as a missing Advertise table', () => {
    const missingSort = {
      code: '42703',
      message: 'column landing_popup_ads.sort_order does not exist',
    }
    expect(isMissingLandingAdvertiseMany(missingSort)).toBe(true)
    expect(isMissingLandingAdvertiseTable(missingSort)).toBe(false)
    expect(isMissingLandingAdvertiseTable({
      code: 'PGRST205',
      message: 'Could not find the table public.landing_popup_ads in the schema cache',
    })).toBe(true)
    expect(isMissingLandingAdvertiseLink({
      code: '42703',
      message: 'column landing_popup_ads.link_url does not exist',
    })).toBe(true)
    expect(isMissingLandingAdvertiseMany({
      code: '42703',
      message: 'column landing_popup_ads.link_url does not exist',
    })).toBe(false)
    expect(isMissingLandingAdvertiseImages({
      code: 'PGRST205',
      message: 'Could not find the table public.landing_popup_ad_images in the schema cache',
    })).toBe(true)
    expect(isMissingLandingAdvertiseTable({
      code: 'PGRST205',
      message: 'Could not find the table public.landing_popup_ad_images in the schema cache',
    })).toBe(false)
  })
})
