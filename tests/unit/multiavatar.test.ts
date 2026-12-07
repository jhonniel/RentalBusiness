import { describe, expect, it } from 'vitest'
import { multiavatarDataUrl, multiavatarSeed, multiavatarSvg } from '../../utils/multiavatar'

describe('multiavatar', () => {
  it('prefers uuid then email then name for the seed', () => {
    expect(multiavatarSeed({
      uuid: '11111111-1111-4111-8111-111111111111',
      email: 'guest@example.com',
      firstName: 'Ana',
      lastName: 'Guest',
    })).toBe('11111111-1111-4111-8111-111111111111')
    expect(multiavatarSeed({
      email: 'Guest@Example.com',
      firstName: 'Ana',
    })).toBe('guest@example.com')
    expect(multiavatarSeed({ firstName: 'Ana', lastName: 'Guest' })).toBe('Ana Guest')
    expect(multiavatarSeed(null)).toBe('guest')
  })

  it('returns svg and a data url for the same seed', () => {
    const svg = multiavatarSvg('jry-rentals-demo')
    expect(svg).toContain('<svg')
    expect(multiavatarDataUrl('jry-rentals-demo')).toContain('data:image/svg+xml')
    expect(multiavatarSvg('jry-rentals-demo')).toBe(svg)
  })
})
