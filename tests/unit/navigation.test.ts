import { describe, expect, it } from 'vitest'
import { accountNavItems } from '../../utils/navigation'

describe('account navigation', () => {
  it('sends a commissioner dashboard link to the commissioner portal', () => {
    expect(accountNavItems('customer').find(item => item.label === 'Dashboard')?.to).toBe('/dashboard')
    expect(accountNavItems('commissioner').find(item => item.label === 'Dashboard')?.to).toBe('/commissioner')
    expect(accountNavItems('commissioner').find(item => item.label === 'My rentals')?.to).toBe('/my-rentals')
  })
})
