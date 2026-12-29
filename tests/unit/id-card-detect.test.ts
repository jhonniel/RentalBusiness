import { describe, expect, it } from 'vitest'
import {
  ID_CARD_BLURRY_MESSAGE,
  ID_CARD_MISSING_MESSAGE,
  coverCropRect,
  governmentIdLiveHint,
  governmentIdScanError,
  idGuideFrame,
  scanGovernmentId,
} from '../../utils/id-card-detect'

function emptyDesk(width = 320, height = 240, fill = 92) {
  return new Float64Array(width * height).fill(fill)
}

function busyRoom(width = 320, height = 240) {
  const gray = new Float64Array(width * height)
  let seed = 17
  for (let i = 0; i < gray.length; i += 1) {
    seed = (seed * 1664525 + 1013904223) >>> 0
    gray[i] = seed % 256
  }
  return gray
}

function drawCard(
  width: number,
  height: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  desk = 48,
) {
  const gray = emptyDesk(width, height, desk)
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const border = x === x0 || y === y0 || x === x1 - 1 || y === y1 - 1
      const photo = x > x0 + 16 && x < x0 + 70 && y > y0 + 18 && y < y0 + 90
      const line = (y - y0) % 18 < 3 && x > x0 + 86 && x < x1 - 18
      gray[(y * width) + x] = border ? 24 : photo ? 70 : line ? 30 : 228
    }
  }
  return gray
}

function cardOnDesk(width = 320, height = 240) {
  const x0 = Math.round(width * 0.12)
  const y0 = Math.round(height * 0.12)
  const x1 = Math.round(width * 0.88)
  const y1 = Math.round(height * 0.88)
  return drawCard(width, height, x0, y0, x1, y1)
}

function drawRotatedCard(
  width: number,
  height: number,
  cx: number,
  cy: number,
  cardW: number,
  cardH: number,
  angle: number,
  desk = 48,
) {
  const gray = emptyDesk(width, height, desk)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = x - cx
      const dy = y - cy
      const lx = (dx * cos) + (dy * sin)
      const ly = (-dx * sin) + (dy * cos)
      if (lx < -cardW / 2 || lx >= cardW / 2 || ly < -cardH / 2 || ly >= cardH / 2) {
        continue
      }
      const border = lx < (-cardW / 2) + 1 || lx >= (cardW / 2) - 1 || ly < (-cardH / 2) + 1 || ly >= (cardH / 2) - 1
      const photo = lx > (-cardW / 2) + 16 && lx < (-cardW / 2) + 70 && ly > (-cardH / 2) + 18 && ly < (-cardH / 2) + 90
      const line = Math.abs((ly + (cardH / 2)) % 18) < 3 && lx > (-cardW / 2) + 86 && lx < (cardW / 2) - 18
      gray[(y * width) + x] = border ? 24 : photo ? 70 : line ? 30 : 228
    }
  }
  return gray
}

function blurGray(gray: Float64Array, width: number, height: number, radius = 4) {
  const next = new Float64Array(gray.length)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0
      let count = 0
      for (let oy = -radius; oy <= radius; oy += 1) {
        for (let ox = -radius; ox <= radius; ox += 1) {
          const sx = Math.min(width - 1, Math.max(0, x + ox))
          const sy = Math.min(height - 1, Math.max(0, y + oy))
          sum += gray[(sy * width) + sx] ?? 0
          count += 1
        }
      }
      next[(y * width) + x] = sum / count
    }
  }
  return next
}

describe('government ID card detection', () => {
  it('finds a sharp card in the frame and rejects an empty desk', () => {
    const sharp = scanGovernmentId(cardOnDesk(), 320, 240)
    const empty = scanGovernmentId(emptyDesk(), 320, 240)

    expect(sharp.present).toBe(true)
    expect(sharp.blurry).toBe(false)
    expect(sharp.box?.width).toBeGreaterThan(0.7)
    expect(sharp.box?.height).toBeGreaterThan(0.7)
    expect(sharp.quad).toHaveLength(4)
    expect(sharp.inFrame).toBe(true)
    expect(governmentIdScanError(sharp)).toBeNull()
    expect(governmentIdLiveHint(sharp)).toBe('ID detected and sharp. Capture the photo.')

    expect(empty.present).toBe(false)
    expect(empty.box).toBeNull()
    expect(empty.quad).toBeNull()
    expect(governmentIdScanError(empty)).toBe(ID_CARD_MISSING_MESSAGE)
    expect(governmentIdLiveHint(empty)).toBe('Place the whole ID inside the frame')

    const room = scanGovernmentId(busyRoom(), 320, 240)
    expect(room.present).toBe(false)
  })

  it('keeps the guide on the tall phone preview instead of cropping it back to 4:3', () => {
    const crop = coverCropRect(1080, 1920, 390 / 640)
    expect(crop.width / crop.height).toBeCloseTo(390 / 640, 5)
    expect(crop.width).toBe(1080)
    expect(crop.height).toBeLessThan(1920)

    const frame = idGuideFrame(240, 320)
    expect(frame.y).toBeCloseTo(320 * 0.12, 5)
    expect(frame.height).toBeCloseTo(320 * 0.76, 5)

    const tall = scanGovernmentId(drawCard(240, 320, 36, 108, 204, 214), 240, 320)
    expect(tall.present).toBe(true)
    expect(tall.inFrame).toBe(true)
  })

  it('finds a card that sits inside the guide instead of filling the outline', () => {
    const inset = scanGovernmentId(drawCard(320, 240, 58, 43, 262, 197), 320, 240)
    const landscape = scanGovernmentId(drawCard(320, 240, 50, 50, 270, 180), 320, 240)

    expect(inset.present).toBe(true)
    expect(inset.box?.x).toBeLessThan(0.22)
    expect(inset.box?.width).toBeGreaterThan(0.58)
    expect(landscape.present).toBe(true)
    expect(landscape.box?.x).toBeLessThan(0.2)
    expect(landscape.box?.width).toBeGreaterThan(0.62)
    expect(inset.quad).toHaveLength(4)
    expect(landscape.quad).toHaveLength(4)
    expect(landscape.quad?.[0]?.x).toBeLessThan(0.2)
  })

  it('keeps tracking a card that sits partly outside the guide', () => {
    const shifted = scanGovernmentId(drawCard(320, 240, 18, 36, 210, 176), 320, 240)

    expect(shifted.quad).toHaveLength(4)
    expect(shifted.inFrame).toBe(false)
    expect(governmentIdLiveHint(shifted)).toBe('Move the whole ID into the frame')
  })

  it('tracks a card on a busy camera background', () => {
    const width = 640
    const height = 480
    const gray = new Float64Array(width * height)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        gray[(y * width) + x] = 150 + ((x * 3 + y * 5) % 40)
      }
    }
    for (let y = 28; y < 210; y += 1) {
      for (let x = 40; x < 250; x += 1) {
        gray[(y * width) + x] = 96
      }
    }
    const card = drawCard(width, height, 214, 162, 448, 310, 150)
    for (let y = 162; y < 310; y += 1) {
      for (let x = 214; x < 448; x += 1) {
        gray[(y * width) + x] = card[(y * width) + x] ?? 150
      }
    }

    const scan = scanGovernmentId(gray, width, height)
    expect(scan.quad).toHaveLength(4)
    expect(scan.box?.x).toBeGreaterThan(0.28)
    expect(scan.box?.x).toBeLessThan(0.4)
    expect(scan.box?.width).toBeGreaterThan(0.3)
    expect(scan.box?.width).toBeLessThan(0.45)
    expect(governmentIdLiveHint(scan)).toBe('ID detected and sharp. Capture the photo.')
  })

  it('tracks the corners of a tilted card', () => {
    const tilted = scanGovernmentId(drawRotatedCard(320, 240, 160, 120, 210, 132, 0.18), 320, 240)

    expect(tilted.quad).toHaveLength(4)
    expect(tilted.inFrame).toBe(true)
    expect(tilted.present).toBe(true)
    expect(Math.abs((tilted.quad?.[1]?.y ?? 0) - (tilted.quad?.[0]?.y ?? 0))).toBeGreaterThan(0.04)
    expect(governmentIdLiveHint(tilted)).toBe('ID detected and sharp. Capture the photo.')
  })

  it('asks for a retake when the card in the frame is blurry', () => {
    const blurry = scanGovernmentId(blurGray(cardOnDesk(), 320, 240, 5), 320, 240)

    expect(blurry.present).toBe(true)
    expect(blurry.blurry).toBe(true)
    expect(governmentIdScanError(blurry)).toBe(ID_CARD_BLURRY_MESSAGE)
    expect(governmentIdLiveHint(blurry)).toBe('ID detected. Hold still — the photo is too blurry.')
  })
})
