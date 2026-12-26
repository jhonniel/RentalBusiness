import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import type { AppError } from '../../server/utils/errors'
import { assertIdentityPhotoSharp, identityPhotoSharpness } from '../../server/utils/image-blur'
import { compressImageForStorage } from '../../server/utils/image-compress'
import {
  IDENTITY_BLUR_MIN_VARIANCE,
  grayscaleFromRgba,
  isBlurryVariance,
  laplacianVariance,
} from '../../utils/image-blur'

async function cardJpeg(blur = 0) {
  const svg = Buffer.from(`
    <svg xmlns="http://www.w3.org/2000/svg" width="640" height="400">
      <rect width="640" height="400" fill="#f4efe6"/>
      <rect x="24" y="24" width="592" height="352" fill="#fff" stroke="#1f2933" stroke-width="8"/>
      <rect x="48" y="56" width="140" height="180" fill="#334155"/>
      <text x="220" y="110" font-size="36" font-family="sans-serif" fill="#111827">GOVERNMENT ID</text>
      <text x="220" y="170" font-size="28" font-family="sans-serif" fill="#111827">JUAN DELA CRUZ</text>
      <text x="220" y="230" font-size="24" font-family="sans-serif" fill="#111827">ID 1234-5678-9012</text>
    </svg>
  `)

  let image = sharp(svg).jpeg({ quality: 90 })
  if (blur > 0) {
    image = image.blur(blur)
  }

  return image.toBuffer()
}

describe('identity photo blur', () => {
  it('scores sharp photos above the blur threshold and flat photos as blurry', () => {
    const width = 8
    const height = 8
    const sharpGray = new Float64Array(width * height)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        sharpGray[(y * width) + x] = (x + y) % 2 === 0 ? 0 : 255
      }
    }
    const flatGray = new Float64Array(width * height).fill(120)
    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255])

    expect(laplacianVariance(sharpGray, width, height)).toBeGreaterThan(IDENTITY_BLUR_MIN_VARIANCE)
    expect(isBlurryVariance(laplacianVariance(flatGray, width, height))).toBe(true)
    expect(grayscaleFromRgba(rgba, 2, 1)[0]).toBeCloseTo(76.245, 2)
  })

  it('accepts a sharp ID photo and rejects a blurred one', async () => {
    const sharpPhoto = await cardJpeg()
    const blurryPhoto = await cardJpeg(8)

    const sharpScore = await identityPhotoSharpness(sharpPhoto)
    const blurryScore = await identityPhotoSharpness(blurryPhoto)

    expect(sharpScore).toBeGreaterThan(IDENTITY_BLUR_MIN_VARIANCE)
    expect(isBlurryVariance(blurryScore)).toBe(true)

    const compressedSharp = await compressImageForStorage({
      data: sharpPhoto,
      type: 'image/jpeg',
      filename: 'government-id.jpg',
    })
    const compressedBlurry = await compressImageForStorage({
      data: blurryPhoto,
      type: 'image/jpeg',
      filename: 'government-id.jpg',
    })

    await expect(assertIdentityPhotoSharp(compressedSharp.data, 'government ID')).resolves.toBeGreaterThan(IDENTITY_BLUR_MIN_VARIANCE)
    await expect(assertIdentityPhotoSharp(compressedBlurry.data, 'government ID')).rejects.toMatchObject({
      statusCode: 422,
      message: 'The government ID photo is too blurry. Hold still, use good light, and take it again.',
    } satisfies Partial<AppError>)
  })
})
