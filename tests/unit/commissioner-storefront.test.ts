import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  commissionerStorefrontItemPath,
  commissionerStorefrontName,
  commissionerStorefrontPath,
  commissionerStorefrontPathFromRedirect,
} from '../../utils/commissioner-storefront'

describe('commissioner storefront', () => {
  it('names the storefront from the commissioner and keeps booking on that path', () => {
    expect(commissionerStorefrontName({ firstName: 'Ana', lastName: 'Cruz' })).toBe('Ana Cruz')
    expect(commissionerStorefrontName({ firstName: '', lastName: '' })).toBe('Commissioner')
    expect(commissionerStorefrontPath('ab12cd')).toBe('/c/ab12cd')
    expect(commissionerStorefrontItemPath('ab12cd', 'starlink-mini')).toBe('/c/ab12cd/starlink-mini')
  })

  it('keeps an empty commissioner storefront on its own page', () => {
    const page = readFileSync(resolve(process.cwd(), 'pages/c/[id]/index.vue'), 'utf8')
    expect(page).toContain('layout: \'default\'')
    expect(page).toContain('This storefront has no equipment listed yet.')
    expect(page).toContain('ProductCard')
    expect(page).not.toContain('navigateTo')
    expect(page).not.toContain('Browse shop equipment')
  })

  it('uses the main product and booking flow for assigned storefront equipment', () => {
    const item = readFileSync(resolve(process.cwd(), 'pages/c/[id]/[slug].vue'), 'utf8')
    expect(item).toContain('layout: \'default\'')
    expect(item).toContain('AvailabilityChecker')
    expect(item).toContain('ProductGallery')
    expect(commissionerStorefrontPathFromRedirect('/c/ab2cde/starlink-mini')).toBe('/c/ab2cde')
    expect(commissionerStorefrontPathFromRedirect('/rentals/new?product=starlink-mini&host=ab2cde')).toBe('/c/ab2cde')
    expect(commissionerStorefrontPathFromRedirect('/products')).toBeNull()
    const booking = readFileSync(resolve(process.cwd(), 'pages/rentals/new.vue'), 'utf8')
    expect(booking).toContain('layout: \'account\'')
    expect(booking).not.toContain('setPageLayout(\'commissioner-storefront\')')
  })
})
