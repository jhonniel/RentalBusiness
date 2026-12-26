import { describe, expect, it } from 'vitest'
import { ageFromBirthday, parseIdentityIdDetails } from '../../utils/id-details'

const sample = `
REPUBLIC OF THE PHILIPPINES
Last Name
DELA CRUZ
First Name
JUAN
Middle Name
SANTOS
Date of Birth
15 APR 1998
Address
123 SAMPLE STREET
DAVAO CITY
ID No
1234-5678-9012-3456
`

describe('government ID details', () => {
  it('reads name, birthday, age, address, and ID number from OCR text', () => {
    const details = parseIdentityIdDetails(sample, '2026-12-26')

    expect(details).toEqual({
      name: 'JUAN SANTOS DELA CRUZ',
      age: 28,
      birthday: '1998-04-15',
      address: '123 SAMPLE STREET, DAVAO CITY',
      idNumber: '1234-5678-9012-3456',
    })
  })

  it('computes age from the birthday in Asia/Manila calendar dates', () => {
    expect(ageFromBirthday('1998-04-15', '2026-12-26')).toBe(28)
    expect(ageFromBirthday('1998-12-27', '2026-12-26')).toBe(27)
    expect(ageFromBirthday('not-a-date', '2026-12-26')).toBeNull()
  })

  it('leaves fields empty when the ID text does not contain them', () => {
    expect(parseIdentityIdDetails('blurry photo with no labels', '2026-12-26')).toEqual({
      name: null,
      age: null,
      birthday: null,
      address: null,
      idNumber: null,
    })
  })
})
