/** Longest edge used when scoring sharpness, so the threshold stays stable across photo sizes. */
export const IDENTITY_BLUR_MAX_EDGE = 640

/**
 * Laplacian variance below this is treated as too blurry for an ID or selfie.
 * Scored after shrinking the photo to IDENTITY_BLUR_MAX_EDGE.
 */
export const IDENTITY_BLUR_MIN_VARIANCE = 55

export const BLURRY_IDENTITY_PHOTO_MESSAGE = 'This photo is too blurry. Hold still, use good light, and take it again.'

export function blurryIdentityPhotoMessage(label: string) {
  return `The ${label} photo is too blurry. Hold still, use good light, and take it again.`
}

export function grayscaleFromRgba(data: ArrayLike<number>, width: number, height: number) {
  const gray = new Float64Array(width * height)
  for (let i = 0, p = 0; i < gray.length; i += 1, p += 4) {
    gray[i] = (0.299 * (data[p] ?? 0)) + (0.587 * (data[p + 1] ?? 0)) + (0.114 * (data[p + 2] ?? 0))
  }
  return gray
}

export function grayscaleFromRaw(data: ArrayLike<number>, width: number, height: number, channels: number) {
  if (channels === 1) {
    const gray = new Float64Array(width * height)
    for (let i = 0; i < gray.length; i += 1) {
      gray[i] = data[i] ?? 0
    }
    return gray
  }

  const gray = new Float64Array(width * height)
  const stride = Math.max(1, channels)
  for (let i = 0, p = 0; i < gray.length; i += 1, p += stride) {
    gray[i] = (0.299 * (data[p] ?? 0)) + (0.587 * (data[p + 1] ?? 0)) + (0.114 * (data[p + 2] ?? 0))
  }
  return gray
}

/** Variance of a 4-neighbour Laplacian. Sharp edges raise the score; blur lowers it. */
export function laplacianVariance(gray: ArrayLike<number>, width: number, height: number) {
  if (width < 3 || height < 3) {
    return 0
  }

  let sum = 0
  let sumSq = 0
  let count = 0
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = (y * width) + x
      const value = (gray[i - width] ?? 0)
        + (gray[i - 1] ?? 0)
        + (gray[i + 1] ?? 0)
        + (gray[i + width] ?? 0)
        - (4 * (gray[i] ?? 0))
      sum += value
      sumSq += value * value
      count += 1
    }
  }

  if (!count) {
    return 0
  }

  const mean = sum / count
  return (sumSq / count) - (mean * mean)
}

export function isBlurryVariance(variance: number, minimum = IDENTITY_BLUR_MIN_VARIANCE) {
  return !Number.isFinite(variance) || variance < minimum
}

export function identityPhotoBlurScore(
  gray: ArrayLike<number>,
  width: number,
  height: number,
) {
  return laplacianVariance(gray, width, height)
}
