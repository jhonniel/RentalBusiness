import { describe, expect, it } from 'vitest'
import { maskPersonName, personDisplayName } from '../../utils/person'

describe('maskPersonName', () => {
  it('keeps the first and last letter of each word and asterisks the middle', () => {
    expect(maskPersonName('Jhanniel Reyes')).toBe('J******l R***s')
    expect(maskPersonName('Ada')).toBe('A*a')
    expect(maskPersonName('Jo')).toBe('J*')
    expect(maskPersonName('')).toBe('Customer')
  })
})

describe('personDisplayName', () => {
  it('prefers a full name when present', () => {
    expect(personDisplayName({ firstName: 'Ada', lastName: 'Lovelace' })).toBe('Ada Lovelace')
  })
})
