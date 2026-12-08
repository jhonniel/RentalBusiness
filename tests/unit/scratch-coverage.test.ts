import { describe, expect, it } from 'vitest'
import { createScratchCoverage } from '../../utils/scratch-coverage'

const WIDTH = 300
const HEIGHT = 96
const BRUSH = 38

describe('createScratchCoverage', () => {
  it('starts with nothing scratched', () => {
    expect(createScratchCoverage(WIDTH, HEIGHT, BRUSH).share()).toBe(0)
  })

  it('counts a tap as a small dot', () => {
    const coverage = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    coverage.mark({ x: 150, y: 48 }, { x: 150, y: 48 })

    // A 38 px dot on a 300 x 96 card is about 4% of it.
    const dot = (Math.PI * (BRUSH / 2) ** 2) / (WIDTH * HEIGHT)
    expect(coverage.share()).toBeGreaterThan(dot * 0.75)
    expect(coverage.share()).toBeLessThan(dot * 1.25)
  })

  it('counts one stroke across the card as a band as wide as the brush', () => {
    const coverage = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    coverage.mark({ x: 0, y: 48 }, { x: WIDTH, y: 48 })

    const band = BRUSH / HEIGHT
    expect(coverage.share()).toBeGreaterThan(band - 0.06)
    expect(coverage.share()).toBeLessThan(band + 0.06)
  })

  it('does not count the same spot twice', () => {
    const coverage = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    coverage.mark({ x: 0, y: 48 }, { x: WIDTH, y: 48 })
    const once = coverage.share()
    coverage.mark({ x: WIDTH, y: 48 }, { x: 0, y: 48 })

    expect(coverage.share()).toBe(once)
  })

  it('follows a fast stroke that jumps far between two points', () => {
    const slow = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    for (let x = 0; x < WIDTH; x += 5) {
      slow.mark({ x, y: 48 }, { x: x + 5, y: 48 })
    }
    const fast = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    fast.mark({ x: 0, y: 48 }, { x: WIDTH, y: 48 })

    expect(Math.abs(fast.share() - slow.share())).toBeLessThan(0.02)
  })

  it('reaches most of the card after a few strokes', () => {
    const coverage = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    for (const y of [20, 48, 76]) {
      coverage.mark({ x: 0, y }, { x: WIDTH, y })
    }

    expect(coverage.share()).toBeGreaterThan(0.85)
    expect(coverage.share()).toBeLessThanOrEqual(1)
  })

  it('ignores strokes outside the card', () => {
    const coverage = createScratchCoverage(WIDTH, HEIGHT, BRUSH)
    coverage.mark({ x: -200, y: -200 }, { x: -100, y: -100 })
    coverage.mark({ x: WIDTH + 100, y: HEIGHT + 100 }, { x: WIDTH + 300, y: HEIGHT + 300 })

    expect(coverage.share()).toBe(0)
  })

  it('copes with a card that has no size yet', () => {
    const coverage = createScratchCoverage(0, 0, BRUSH)
    expect(() => coverage.mark({ x: 0, y: 0 }, { x: 10, y: 10 })).not.toThrow()
    expect(coverage.share()).toBeLessThanOrEqual(1)
  })
})
