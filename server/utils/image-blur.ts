import sharp from 'sharp'
import {
  IDENTITY_BLUR_MAX_EDGE,
  blurryIdentityPhotoMessage,
  grayscaleFromRaw,
  identityPhotoBlurScore,
  isBlurryVariance,
} from '../../utils/image-blur'
import { AppError, ERROR_CODES } from './errors'

export async function identityPhotoSharpness(data: Buffer) {
  const image = sharp(data, { failOn: 'none' }).rotate().greyscale()
  const metadata = await image.metadata()
  const width = metadata.width || 0
  const height = metadata.height || 0
  const scale = Math.min(1, IDENTITY_BLUR_MAX_EDGE / Math.max(width, height, 1))
  const nextWidth = Math.max(1, Math.round(width * scale))
  const nextHeight = Math.max(1, Math.round(height * scale))
  const raw = await image
    .resize({ width: nextWidth, height: nextHeight, fit: 'fill' })
    .raw()
    .toBuffer({ resolveWithObject: true })

  const gray = grayscaleFromRaw(raw.data, raw.info.width, raw.info.height, raw.info.channels)
  return identityPhotoBlurScore(gray, raw.info.width, raw.info.height)
}

export async function assertIdentityPhotoSharp(data: Buffer, label: string) {
  let score: number
  try {
    score = await identityPhotoSharpness(data)
  }
  catch (error) {
    throw new AppError(
      'We could not read that image. Try a JPG, PNG, or WebP photo.',
      422,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }

  if (isBlurryVariance(score)) {
    throw new AppError(blurryIdentityPhotoMessage(label), 422, ERROR_CODES.VALIDATION_ERROR)
  }

  return score
}
