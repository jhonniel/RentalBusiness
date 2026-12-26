import {
  IDENTITY_BLUR_MAX_EDGE,
  blurryIdentityPhotoMessage,
  grayscaleFromRgba,
  identityPhotoBlurScore,
  isBlurryVariance,
} from './image-blur'
import { identityGovernmentIdError } from './browser-id-card'

export async function identityPairBlurError(governmentId: File, selfie: File) {
  return (await identityFileBlurError(governmentId, 'government ID'))
    || (await identityFileBlurError(selfie, 'selfie holding the ID'))
}

export async function identityPairPhotoError(governmentId: File, selfie: File) {
  return (await identityGovernmentIdError(governmentId))
    || (await identityFileBlurError(selfie, 'selfie holding the ID'))
}

/** Returns an error message when the photo is too blurry. Undecodable files are left for the server. */
export async function identityFileBlurError(file: File, label: string) {
  if (!import.meta.client || typeof createImageBitmap !== 'function') {
    return null
  }

  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, IDENTITY_BLUR_MAX_EDGE / Math.max(bitmap.width, bitmap.height, 1))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (!context) {
      bitmap.close()
      return null
    }

    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()
    const pixels = context.getImageData(0, 0, width, height)
    const score = identityPhotoBlurScore(grayscaleFromRgba(pixels.data, width, height), width, height)
    return isBlurryVariance(score) ? blurryIdentityPhotoMessage(label) : null
  }
  catch {
    return null
  }
}
