import { describe, expect, it } from 'vitest'
import { odometerDigitCount, odometerValue, odometerWheels } from '../../utils/odometer'

describe('odometer', () => {
  it('shows at least four digits and grows for larger counts', () => {
    expect(odometerDigitCount(10)).toBe(4)
    expect(odometerDigitCount(12345)).toBe(5)
    expect(odometerValue(Number.NaN)).toBe(0)
  })

  it('places each wheel on its digit', () => {
    expect(odometerWheels(128, 4)).toEqual([0, 1, 2, 8])
    expect(odometerWheels(0, 4)).toEqual([0, 0, 0, 0])
  })

  it('turns the next wheel while rolling past nine', () => {
    expect(odometerWheels(9.5, 2)).toEqual([0.5, 9.5])
    expect(odometerWheels(12.5, 2)).toEqual([1, 2.5])
  })
})
