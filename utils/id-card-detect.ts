import {
  IDENTITY_BLUR_MAX_EDGE,
  identityPhotoBlurScore,
  isBlurryVariance,
} from './image-blur'

/** Matches the on-screen Government ID camera preview. */
export const ID_PREVIEW_ASPECT = 4 / 3

/** Matches the dashed ID frame inset in `IdentityCaptureGuide`. */
export const ID_FRAME_INSET = 0.12

export const ID_CARD_MISSING_MESSAGE = 'Place the ID in the frame.'

export const ID_CARD_BLURRY_MESSAGE = 'The government ID photo is too blurry. Hold still, use good light, and take it again.'

export type PixelRect = {
  x: number
  y: number
  width: number
  height: number
}

export type NormalizedRect = {
  x: number
  y: number
  width: number
  height: number
}

export type NormalizedPoint = {
  x: number
  y: number
}

export type IdCardScan = {
  present: boolean
  blurScore: number
  blurry: boolean
  box: NormalizedRect | null
  quad: NormalizedPoint[] | null
  inFrame: boolean
}

type EdgePeak = {
  pos: number
  score: number
}

export function coverCropRect(srcWidth: number, srcHeight: number, aspect = ID_PREVIEW_ASPECT): PixelRect {
  const width = Math.max(1, srcWidth)
  const height = Math.max(1, srcHeight)
  const srcAspect = width / height

  if (srcAspect > aspect) {
    const cropWidth = height * aspect
    return {
      x: (width - cropWidth) / 2,
      y: 0,
      width: cropWidth,
      height,
    }
  }

  const cropHeight = width / aspect
  return {
    x: 0,
    y: (height - cropHeight) / 2,
    width,
    height: cropHeight,
  }
}

export function insetRect(rect: PixelRect, inset = ID_FRAME_INSET): PixelRect {
  const padX = rect.width * inset
  const padY = rect.height * inset
  return {
    x: rect.x + padX,
    y: rect.y + padY,
    width: Math.max(1, rect.width - (padX * 2)),
    height: Math.max(1, rect.height - (padY * 2)),
  }
}

/** The scan image is already cropped to the live preview, so the guide is an inset of that image. */
export function idGuideFrame(srcWidth: number, srcHeight: number): PixelRect {
  return insetRect({
    x: 0,
    y: 0,
    width: Math.max(1, srcWidth),
    height: Math.max(1, srcHeight),
  })
}

export function cropGray(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  rect: PixelRect,
) {
  const x0 = clamp(Math.floor(rect.x), 0, width - 1)
  const y0 = clamp(Math.floor(rect.y), 0, height - 1)
  const x1 = clamp(Math.ceil(rect.x + rect.width), x0 + 1, width)
  const y1 = clamp(Math.ceil(rect.y + rect.height), y0 + 1, height)
  const cropWidth = x1 - x0
  const cropHeight = y1 - y0
  const crop = new Float64Array(cropWidth * cropHeight)

  for (let y = 0; y < cropHeight; y += 1) {
    for (let x = 0; x < cropWidth; x += 1) {
      crop[(y * cropWidth) + x] = gray[((y0 + y) * width) + (x0 + x)] ?? 0
    }
  }

  return { gray: crop, width: cropWidth, height: cropHeight }
}

export function scanGovernmentId(
  gray: ArrayLike<number>,
  width: number,
  height: number,
): IdCardScan {
  const frame = idGuideFrame(width, height)
  const contour = findRotatedCardQuad(gray, width, height, frame)
  const aligned = contour ? null : findCardRect(gray, width, height, frame)
  const card = aligned ?? (contour ? quadPixelBounds(contour) : null)
  const region = card ?? frame
  const inside = regionStats(gray, width, height, region)
  const found = Boolean(card) && inside.std >= 9
  const rawQuad = found && card
    ? (contour ?? fitCardQuad(gray, width, height, card))
    : null
  const inFrame = Boolean(found && rawQuad && quadInsideFrame(rawQuad, frame))
  const present = inFrame
  const quad = rawQuad ? normalizeQuad(rawQuad, width, height) : null

  const cropped = cropGray(gray, width, height, region)
  const blurScore = identityPhotoBlurScore(cropped.gray, cropped.width, cropped.height)

  return {
    present,
    blurScore,
    blurry: isBlurryVariance(blurScore),
    box: quad ? quadBounds(quad) : null,
    quad,
    inFrame,
  }
}

export function governmentIdScanError(scan: IdCardScan) {
  if (!scan.present) {
    return ID_CARD_MISSING_MESSAGE
  }
  if (scan.blurry) {
    return ID_CARD_BLURRY_MESSAGE
  }
  return null
}

export function governmentIdLiveHint(scan: IdCardScan | null) {
  if (!scan?.quad) {
    return 'Place the whole ID inside the frame'
  }
  if (!scan.inFrame) {
    return 'Move the whole ID into the frame'
  }
  if (scan.blurry) {
    return 'ID detected. Hold still — the photo is too blurry.'
  }
  return 'ID detected and sharp. Capture the photo.'
}

export function lerpQuad(
  from: NormalizedPoint[] | null,
  to: NormalizedPoint[],
  amount = 0.38,
) {
  if (!from || from.length !== 4 || to.length !== 4) {
    return to.map(point => ({ ...point }))
  }

  return to.map((point, index) => {
    const previous = from[index] ?? point
    return {
      x: previous.x + ((point.x - previous.x) * amount),
      y: previous.y + ((point.y - previous.y) * amount),
    }
  })
}

export function analysisSize(width: number, height: number, maxEdge = IDENTITY_BLUR_MAX_EDGE) {
  const scale = Math.min(1, maxEdge / Math.max(width, height, 1))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

function regionStats(gray: ArrayLike<number>, width: number, height: number, rect: PixelRect) {
  const cropped = cropGray(gray, width, height, rect)
  return sampleStats(cropped.gray)
}

function findCardRect(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  frame: PixelRect,
): PixelRect | null {
  const search = {
    x: 2,
    y: 2,
    width: Math.max(1, width - 4),
    height: Math.max(1, height - 4),
  }
  const minWidth = frame.width * 0.42
  const minHeight = frame.height * 0.36
  const horizontal = findEdgePeaks(gray, width, height, 'horizontal', search, minWidth)
  const vertical = findEdgePeaks(gray, width, height, 'vertical', search, minHeight)
  let best: { rect: PixelRect, score: number } | null = null

  for (let topIndex = 0; topIndex < horizontal.length; topIndex += 1) {
    for (let bottomIndex = topIndex + 1; bottomIndex < horizontal.length; bottomIndex += 1) {
      const top = horizontal[topIndex]
      const bottom = horizontal[bottomIndex]
      if (!top || !bottom) {
        continue
      }
      const rectHeight = bottom.pos - top.pos
      if (rectHeight < minHeight) {
        continue
      }

      for (let leftIndex = 0; leftIndex < vertical.length; leftIndex += 1) {
        for (let rightIndex = leftIndex + 1; rightIndex < vertical.length; rightIndex += 1) {
          const left = vertical[leftIndex]
          const right = vertical[rightIndex]
          if (!left || !right) {
            continue
          }

          const rect = {
            x: left.pos,
            y: top.pos,
            width: right.pos - left.pos,
            height: rectHeight,
          }
          if (rect.width < minWidth) {
            continue
          }

          const aspect = rect.width / Math.max(rect.height, 1)
          if (aspect < 1.2 || aspect > 1.95) {
            continue
          }
          if (overlapRatio(rect, frame) < 0.35) {
            continue
          }

          const sides = [
            sideScore(gray, width, height, 'horizontal', rect.x, rect.x + rect.width, rect.y, -1),
            sideScore(gray, width, height, 'horizontal', rect.x, rect.x + rect.width, rect.y + rect.height, 1),
            sideScore(gray, width, height, 'vertical', rect.y, rect.y + rect.height, rect.x, -1),
            sideScore(gray, width, height, 'vertical', rect.y, rect.y + rect.height, rect.x + rect.width, 1),
          ]
          if (sides.some(side => !side.ok)) {
            continue
          }

          const area = rect.width * rect.height
          const score = area + sides.reduce((sum, side) => sum + side.contrast, 0)
          if (!best || score > best.score) {
            best = { rect, score }
          }
        }
      }
    }
  }

  return best ? refineCardRect(gray, width, height, best.rect, search) : null
}

function refineCardRect(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  rect: PixelRect,
  search: PixelRect,
): PixelRect {
  let top = rect.y
  let bottom = rect.y + rect.height
  let left = rect.x
  let right = rect.x + rect.width

  top = expandEdge(gray, width, height, 'horizontal', left, right, top, -1, search.y)
  bottom = expandEdge(gray, width, height, 'horizontal', left, right, bottom, 1, search.y + search.height)
  left = expandEdge(gray, width, height, 'vertical', top, bottom, left, -1, search.x)
  right = expandEdge(gray, width, height, 'vertical', top, bottom, right, 1, search.x + search.width)
  top = expandEdge(gray, width, height, 'horizontal', left, right, top, -1, search.y)
  bottom = expandEdge(gray, width, height, 'horizontal', left, right, bottom, 1, search.y + search.height)

  const next = {
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
  }
  const aspect = next.width / Math.max(next.height, 1)
  if (next.width < 8 || next.height < 8 || aspect < 1.2 || aspect > 1.95) {
    return rect
  }
  return next
}

function expandEdge(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  span0: number,
  span1: number,
  start: number,
  direction: -1 | 1,
  limit: number,
) {
  let chosen = start
  const end = Math.round(limit)
  const maxTravel = Math.max(10, Math.round(Math.abs(span1 - span0) * 0.28))
  for (let pos = Math.round(start) + direction; direction < 0 ? pos >= end : pos <= end; pos += direction) {
    if (Math.abs(pos - start) > maxTravel) {
      break
    }
    const side = sideScore(gray, width, height, axis, span0, span1, pos, direction)
    if (side.ok || (side.contrast >= 16 && side.score >= 8 && side.fraction >= 0.4)) {
      chosen = pos
    }
  }
  return chosen
}

function findEdgePeaks(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  search: PixelRect,
  minSpan: number,
) {
  const horizontal = axis === 'horizontal'
  const start = Math.round(horizontal ? search.y : search.x)
  const end = Math.round(horizontal ? search.y + search.height : search.x + search.width)
  const span0 = horizontal ? search.x : search.y
  const span1 = horizontal ? search.x + search.width : search.y + search.height
  const limit = (horizontal ? height : width) - 3
  const from = clamp(start, 2, limit)
  const to = clamp(end, from, limit)
  const window = Math.max(24, Math.round(minSpan * 0.85))
  const samples: EdgePeak[] = []

  for (let pos = from; pos <= to; pos += 1) {
    samples.push({
      pos,
      score: bestWindowScore(gray, width, height, axis, span0, span1, pos, window),
    })
  }

  const peaks: EdgePeak[] = []
  for (let i = 1; i < samples.length - 1; i += 1) {
    const current = samples[i]
    const prev = samples[i - 1]
    const next = samples[i + 1]
    if (!current || !prev || !next) {
      continue
    }
    if (current.score < 12 || current.score < prev.score || current.score < next.score) {
      continue
    }
    const neighborhood = localAverage(samples, i, 4)
    if (current.score < neighborhood * 1.28) {
      continue
    }
    peaks.push(current)
  }

  peaks.sort((a, b) => b.score - a.score)
  const kept: EdgePeak[] = []
  const outermost = [peaks.reduce<EdgePeak | null>((best, peak) => !best || peak.pos < best.pos ? peak : best, null), peaks.reduce<EdgePeak | null>((best, peak) => !best || peak.pos > best.pos ? peak : best, null)]
  for (const peak of [...outermost, ...peaks]) {
    if (!peak || kept.some(existing => Math.abs(existing.pos - peak.pos) < 6)) {
      continue
    }
    kept.push(peak)
    if (kept.length >= 16) {
      break
    }
  }

  return kept.sort((a, b) => a.pos - b.pos)
}

function bestWindowScore(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  span0: number,
  span1: number,
  pos: number,
  window: number,
) {
  const start = Math.round(Math.min(span0, span1))
  const end = Math.round(Math.max(span0, span1))
  const span = Math.max(1, end - start)
  const size = Math.min(window, span)
  let best = 0

  for (let offset = start; offset + size <= end; offset += 4) {
    const scored = spanScore(gray, width, height, axis, offset, offset + size, pos)
    if (scored.score > best && scored.fraction >= 0.55) {
      best = scored.score
    }
  }

  return best
}

function sideScore(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  span0: number,
  span1: number,
  pos: number,
  outward: -1 | 1,
) {
  const scored = spanScore(gray, width, height, axis, span0, span1, pos)
  const contrast = edgeContrast(gray, width, height, axis, span0, span1, pos, outward)
  return {
    score: scored.score,
    fraction: scored.fraction,
    contrast,
    ok: scored.score >= 10 && contrast >= 14 && (scored.fraction >= 0.45 || contrast >= 40),
  }
}

function spanScore(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  span0: number,
  span1: number,
  pos: number,
) {
  const start = Math.round(Math.min(span0, span1))
  const end = Math.round(Math.max(span0, span1))
  let sum = 0
  let strong = 0
  let count = 0

  for (let span = start; span <= end; span += 2) {
    const delta = axis === 'horizontal'
      ? Math.abs((gray[((pos + 1) * width) + span] ?? 0) - (gray[((pos - 1) * width) + span] ?? 0))
      : Math.abs((gray[(span * width) + pos + 1] ?? 0) - (gray[(span * width) + pos - 1] ?? 0))
    sum += delta
    count += 1
    if (delta >= 10) {
      strong += 1
    }
  }

  return {
    score: count ? sum / count : 0,
    fraction: count ? strong / count : 0,
  }
}

function edgeContrast(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  axis: 'horizontal' | 'vertical',
  span0: number,
  span1: number,
  pos: number,
  outward: -1 | 1,
) {
  const start = Math.round(Math.min(span0, span1))
  const end = Math.round(Math.max(span0, span1))
  let inside = 0
  let outside = 0
  let count = 0

  for (let span = start; span <= end; span += 2) {
    if (axis === 'horizontal') {
      const innerY = clamp(pos - outward * 3, 0, height - 1)
      const outerY = clamp(pos + outward * 3, 0, height - 1)
      inside += gray[(innerY * width) + span] ?? 0
      outside += gray[(outerY * width) + span] ?? 0
    }
    else {
      const innerX = clamp(pos - outward * 3, 0, width - 1)
      const outerX = clamp(pos + outward * 3, 0, width - 1)
      inside += gray[(span * width) + innerX] ?? 0
      outside += gray[(span * width) + outerX] ?? 0
    }
    count += 1
  }

  return count ? Math.abs((inside / count) - (outside / count)) : 0
}

function fitCardQuad(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  rect: PixelRect,
): NormalizedPoint[] {
  const fallback = rectCorners(rect)
  const top = fitHorizontalEdge(gray, width, height, rect, 'top')
  const bottom = fitHorizontalEdge(gray, width, height, rect, 'bottom')
  const left = fitVerticalEdge(gray, width, height, rect, 'left')
  const right = fitVerticalEdge(gray, width, height, rect, 'right')
  if (!top || !bottom || !left || !right) {
    return fallback
  }

  const corners = [
    intersectHorizontalVertical(top, left),
    intersectHorizontalVertical(top, right),
    intersectHorizontalVertical(bottom, right),
    intersectHorizontalVertical(bottom, left),
  ]
  if (corners.some(point => !point || !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return fallback
  }

  return (corners as NormalizedPoint[]).map(point => ({
    x: clamp(point.x, 0, width - 1),
    y: clamp(point.y, 0, height - 1),
  }))
}

function fitHorizontalEdge(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  rect: PixelRect,
  side: 'top' | 'bottom',
) {
  const points: NormalizedPoint[] = []
  const band = Math.max(16, Math.round(rect.height * 0.22))
  const yStart = side === 'top' ? rect.y - (band / 2) : rect.y + rect.height - (band / 2)
  const fromX = rect.x + (rect.width * 0.12)
  const toX = rect.x + (rect.width * 0.88)

  for (let x = fromX; x <= toX; x += 3) {
    let bestY = side === 'top' ? rect.y : rect.y + rect.height
    let best = 0
    for (let y = yStart; y <= yStart + band; y += 1) {
      const yi = Math.round(y)
      if (yi < 1 || yi >= height - 1) {
        continue
      }
      const xi = clamp(Math.round(x), 1, width - 2)
      const delta = Math.abs((gray[((yi + 1) * width) + xi] ?? 0) - (gray[((yi - 1) * width) + xi] ?? 0))
      if (delta > best) {
        best = delta
        bestY = yi
      }
    }
    if (best >= 10) {
      points.push({ x, y: bestY })
    }
  }

  return fitLine(points, 'horizontal')
}

function fitVerticalEdge(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  rect: PixelRect,
  side: 'left' | 'right',
) {
  const points: NormalizedPoint[] = []
  const band = Math.max(16, Math.round(rect.width * 0.18))
  const xStart = side === 'left' ? rect.x - (band / 2) : rect.x + rect.width - (band / 2)
  const fromY = rect.y + (rect.height * 0.12)
  const toY = rect.y + (rect.height * 0.88)

  for (let y = fromY; y <= toY; y += 3) {
    let bestX = side === 'left' ? rect.x : rect.x + rect.width
    let best = 0
    for (let x = xStart; x <= xStart + band; x += 1) {
      const xi = Math.round(x)
      if (xi < 1 || xi >= width - 1) {
        continue
      }
      const yi = clamp(Math.round(y), 1, height - 2)
      const delta = Math.abs((gray[(yi * width) + xi + 1] ?? 0) - (gray[(yi * width) + xi - 1] ?? 0))
      if (delta > best) {
        best = delta
        bestX = xi
      }
    }
    if (best >= 10) {
      points.push({ x: bestX, y })
    }
  }

  return fitLine(points, 'vertical')
}

function fitLine(points: NormalizedPoint[], axis: 'horizontal' | 'vertical') {
  if (points.length < 4) {
    return null
  }

  let sumX = 0
  let sumY = 0
  let sumXX = 0
  let sumXY = 0
  let sumYY = 0
  for (const point of points) {
    sumX += point.x
    sumY += point.y
    sumXX += point.x * point.x
    sumXY += point.x * point.y
    sumYY += point.y * point.y
  }
  const count = points.length
  if (axis === 'horizontal') {
    const denom = (count * sumXX) - (sumX * sumX)
    if (Math.abs(denom) < 1e-6) {
      return null
    }
    const slope = ((count * sumXY) - (sumX * sumY)) / denom
    return { slope, intercept: (sumY - (slope * sumX)) / count, axis }
  }

  const denom = (count * sumYY) - (sumY * sumY)
  if (Math.abs(denom) < 1e-6) {
    return null
  }
  const slope = ((count * sumXY) - (sumX * sumY)) / denom
  return { slope, intercept: (sumX - (slope * sumY)) / count, axis }
}

function intersectHorizontalVertical(
  horizontal: { slope: number, intercept: number },
  vertical: { slope: number, intercept: number },
) {
  const denom = 1 - (vertical.slope * horizontal.slope)
  if (Math.abs(denom) < 1e-6) {
    return null
  }
  const y = ((horizontal.slope * vertical.intercept) + horizontal.intercept) / denom
  const x = (vertical.slope * y) + vertical.intercept
  return { x, y }
}

function rectCorners(rect: PixelRect): NormalizedPoint[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.width, y: rect.y },
    { x: rect.x + rect.width, y: rect.y + rect.height },
    { x: rect.x, y: rect.y + rect.height },
  ]
}

function normalizeQuad(quad: NormalizedPoint[], width: number, height: number) {
  return quad.map(point => ({
    x: point.x / width,
    y: point.y / height,
  }))
}

function quadBounds(quad: NormalizedPoint[]): NormalizedRect {
  const xs = quad.map(point => point.x)
  const ys = quad.map(point => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  }
}

function findRotatedCardQuad(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  frame: PixelRect,
): NormalizedPoint[] | null {
  if (Math.max(width, height) > 400) {
    const small = downsampleGray(gray, width, height)
    const scaleX = width / small.width
    const scaleY = height / small.height
    const found = findRotatedCardQuad(small.gray, small.width, small.height, {
      x: frame.x / scaleX,
      y: frame.y / scaleY,
      width: frame.width / scaleX,
      height: frame.height / scaleY,
    })
    return found?.map(point => ({
      x: point.x * scaleX,
      y: point.y * scaleY,
    })) ?? null
  }

  const edges = new Uint8Array(width * height)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const gx = Math.abs((gray[(y * width) + x + 1] ?? 0) - (gray[(y * width) + x - 1] ?? 0))
      const gy = Math.abs((gray[((y + 1) * width) + x] ?? 0) - (gray[((y - 1) * width) + x] ?? 0))
      edges[(y * width) + x] = gx + gy >= 28 ? 1 : 0
    }
  }

  const closed = dilateMask(edges, width, height, 2)
  const outside = floodOutside(closed, width, height)
  const interiors = cardInteriors(closed, outside, width, height, frame)
  let best: { corners: NormalizedPoint[], score: number } | null = null

  for (const interior of interiors) {
    const outline = interiorOutline(closed, interior.mask, width, height)
    const corners = extremeCorners(outline, width, height)
    if (!corners || !quadLooksLikeCard(corners, frame) || !quadSidesStrong(gray, width, height, corners)) {
      continue
    }

    const score = quadSideScore(gray, width, height, corners)
    if (!best || score > best.score) {
      best = { corners, score }
    }
  }

  return best?.corners ?? null
}

function downsampleGray(gray: ArrayLike<number>, width: number, height: number) {
  const nextWidth = Math.max(1, Math.round(width / 2))
  const nextHeight = Math.max(1, Math.round(height / 2))
  const next = new Float64Array(nextWidth * nextHeight)
  for (let y = 0; y < nextHeight; y += 1) {
    for (let x = 0; x < nextWidth; x += 1) {
      const x0 = Math.min(width - 1, x * 2)
      const y0 = Math.min(height - 1, y * 2)
      const x1 = Math.min(width - 1, x0 + 1)
      const y1 = Math.min(height - 1, y0 + 1)
      next[(y * nextWidth) + x] = (
        (gray[(y0 * width) + x0] ?? 0)
        + (gray[(y0 * width) + x1] ?? 0)
        + (gray[(y1 * width) + x0] ?? 0)
        + (gray[(y1 * width) + x1] ?? 0)
      ) / 4
    }
  }
  return { gray: next, width: nextWidth, height: nextHeight }
}

function dilateMask(src: Uint8Array, width: number, height: number, radius: number) {
  const horizontal = new Uint8Array(src.length)
  const out = new Uint8Array(src.length)

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let on = 0
      for (let ox = -radius; ox <= radius; ox += 1) {
        const sx = x + ox
        if (sx >= 0 && sx < width && src[(y * width) + sx]) {
          on = 1
          break
        }
      }
      horizontal[(y * width) + x] = on
    }
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let on = 0
      for (let oy = -radius; oy <= radius; oy += 1) {
        const sy = y + oy
        if (sy >= 0 && sy < height && horizontal[(sy * width) + x]) {
          on = 1
          break
        }
      }
      out[(y * width) + x] = on
    }
  }

  return out
}

function floodOutside(closed: Uint8Array, width: number, height: number) {
  const outside = new Uint8Array(closed.length)
  const stack: number[] = []

  const push = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return
    }
    const index = (y * width) + x
    if (closed[index] || outside[index]) {
      return
    }
    outside[index] = 1
    stack.push(index)
  }

  for (let x = 0; x < width; x += 1) {
    push(x, 0)
    push(x, height - 1)
  }
  for (let y = 0; y < height; y += 1) {
    push(0, y)
    push(width - 1, y)
  }

  while (stack.length) {
    const index = stack.pop() ?? 0
    const x = index % width
    const y = Math.floor(index / width)
    push(x + 1, y)
    push(x - 1, y)
    push(x, y + 1)
    push(x, y - 1)
  }

  return outside
}

function cardInteriors(
  closed: Uint8Array,
  outside: Uint8Array,
  width: number,
  height: number,
  frame: PixelRect,
) {
  const visited = new Uint8Array(closed.length)
  const interiors: Array<{ mask: Uint8Array, count: number }> = []
  const minCount = Math.max(80, frame.width * frame.height * 0.03)

  for (let start = 0; start < closed.length; start += 1) {
    if (closed[start] || outside[start] || visited[start]) {
      continue
    }

    const mask = new Uint8Array(closed.length)
    const stack = [start]
    visited[start] = 1
    let count = 0

    while (stack.length) {
      const index = stack.pop() ?? 0
      mask[index] = 1
      count += 1
      const x = index % width
      const y = Math.floor(index / width)
      const neighbors = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ]
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) {
          continue
        }
        const next = (ny * width) + nx
        if (closed[next] || outside[next] || visited[next]) {
          continue
        }
        visited[next] = 1
        stack.push(next)
      }
    }

    if (count >= minCount) {
      interiors.push({ mask, count })
    }
  }

  return interiors.sort((a, b) => b.count - a.count).slice(0, 12)
}

function interiorOutline(
  closed: Uint8Array,
  interior: Uint8Array,
  width: number,
  height: number,
) {
  const outline = new Uint8Array(closed.length)
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const index = (y * width) + x
      if (!closed[index]) {
        continue
      }
      if (
        interior[index - 1]
        || interior[index + 1]
        || interior[index - width]
        || interior[index + width]
      ) {
        outline[index] = 1
      }
    }
  }
  return outline
}

function extremeCorners(mask: Uint8Array, width: number, height: number) {
  let topLeft: NormalizedPoint | null = null
  let topRight: NormalizedPoint | null = null
  let bottomRight: NormalizedPoint | null = null
  let bottomLeft: NormalizedPoint | null = null
  let minSum = Infinity
  let maxSum = -Infinity
  let minDiff = Infinity
  let maxDiff = -Infinity

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[(y * width) + x]) {
        continue
      }
      const sum = x + y
      const diff = x - y
      if (sum < minSum) {
        minSum = sum
        topLeft = { x, y }
      }
      if (diff > maxDiff) {
        maxDiff = diff
        topRight = { x, y }
      }
      if (sum > maxSum) {
        maxSum = sum
        bottomRight = { x, y }
      }
      if (diff < minDiff) {
        minDiff = diff
        bottomLeft = { x, y }
      }
    }
  }

  if (!topLeft || !topRight || !bottomRight || !bottomLeft) {
    return null
  }

  const corners = [topLeft, topRight, bottomRight, bottomLeft]
  for (let i = 0; i < corners.length; i += 1) {
    for (let j = i + 1; j < corners.length; j += 1) {
      if (pointDistance(corners[i]!, corners[j]!) < 12) {
        return null
      }
    }
  }
  return corners
}

function quadLooksLikeCard(corners: NormalizedPoint[], frame: PixelRect) {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners
  if (!topLeft || !topRight || !bottomRight || !bottomLeft) {
    return false
  }

  const width = (pointDistance(topLeft, topRight) + pointDistance(bottomLeft, bottomRight)) / 2
  const height = (pointDistance(topLeft, bottomLeft) + pointDistance(topRight, bottomRight)) / 2
  const aspect = width / Math.max(height, 1)
  if (width < frame.width * 0.32 || height < frame.height * 0.28 || aspect < 1.15 || aspect > 2.05) {
    return false
  }

  const area = Math.abs(
    ((topLeft.x * topRight.y) - (topRight.x * topLeft.y))
    + ((topRight.x * bottomRight.y) - (bottomRight.x * topRight.y))
    + ((bottomRight.x * bottomLeft.y) - (bottomLeft.x * bottomRight.y))
    + ((bottomLeft.x * topLeft.y) - (topLeft.x * bottomLeft.y)),
  ) / 2
  if (area < frame.width * frame.height * 0.12) {
    return false
  }

  const bounds = quadPixelBounds(corners)
  return overlapRatio(bounds, frame) >= 0.35
}

function quadSidesStrong(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  corners: NormalizedPoint[],
) {
  return quadSideScore(gray, width, height, corners) >= 14
}

function quadSideScore(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  corners: NormalizedPoint[],
) {
  let weakest = Infinity
  for (let i = 0; i < corners.length; i += 1) {
    const start = corners[i]
    const end = corners[(i + 1) % corners.length]
    if (!start || !end) {
      return 0
    }
    weakest = Math.min(weakest, edgeLineContrast(gray, width, height, start, end))
  }
  return Number.isFinite(weakest) ? weakest : 0
}

function edgeLineContrast(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  start: NormalizedPoint,
  end: NormalizedPoint,
) {
  const dx = end.x - start.x
  const dy = end.y - start.y
  const length = Math.hypot(dx, dy) || 1
  const nx = -dy / length
  const ny = dx / length
  let best = 0
  for (const offset of [2, 3, 4, 5, 6]) {
    for (const sign of [1, -1] as const) {
      let inward = 0
      let outward = 0
      let count = 0
      for (let step = 0.12; step <= 0.88; step += 0.04) {
        const x = start.x + (dx * step)
        const y = start.y + (dy * step)
        inward += sampleGray(gray, width, height, x - (sign * nx * offset), y - (sign * ny * offset))
        outward += sampleGray(gray, width, height, x + (sign * nx * offset), y + (sign * ny * offset))
        count += 1
      }
      best = Math.max(best, count ? Math.abs((inward / count) - (outward / count)) : 0)
    }
  }
  return best
}

function sampleGray(
  gray: ArrayLike<number>,
  width: number,
  height: number,
  x: number,
  y: number,
) {
  const xi = clamp(Math.round(x), 0, width - 1)
  const yi = clamp(Math.round(y), 0, height - 1)
  return gray[(yi * width) + xi] ?? 0
}

function pointDistance(a: NormalizedPoint, b: NormalizedPoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function quadPixelBounds(quad: NormalizedPoint[]): PixelRect {
  const xs = quad.map(point => point.x)
  const ys = quad.map(point => point.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  }
}

function quadInsideFrame(quad: NormalizedPoint[], frame: PixelRect) {
  const padX = frame.width * 0.04
  const padY = frame.height * 0.04
  return quad.every(point => point.x >= frame.x - padX
    && point.y >= frame.y - padY
    && point.x <= frame.x + frame.width + padX
    && point.y <= frame.y + frame.height + padY)
}

function overlapRatio(card: PixelRect, frame: PixelRect) {
  const x0 = Math.max(card.x, frame.x)
  const y0 = Math.max(card.y, frame.y)
  const x1 = Math.min(card.x + card.width, frame.x + frame.width)
  const y1 = Math.min(card.y + card.height, frame.y + frame.height)
  const overlap = Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
  const area = Math.max(1, card.width * card.height)
  return overlap / area
}

function localAverage(samples: EdgePeak[], index: number, radius: number) {
  let sum = 0
  let count = 0
  for (let i = Math.max(0, index - radius); i <= Math.min(samples.length - 1, index + radius); i += 1) {
    if (i === index) {
      continue
    }
    sum += samples[i]?.score ?? 0
    count += 1
  }
  return count ? sum / count : 0
}

function sampleStats(values: ArrayLike<number>) {
  if (!values.length) {
    return { mean: 0, std: 0 }
  }

  let sum = 0
  for (let i = 0; i < values.length; i += 1) {
    sum += values[i] ?? 0
  }
  const mean = sum / values.length
  let variance = 0
  for (let i = 0; i < values.length; i += 1) {
    const delta = (values[i] ?? 0) - mean
    variance += delta * delta
  }

  return {
    mean,
    std: Math.sqrt(variance / values.length),
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
