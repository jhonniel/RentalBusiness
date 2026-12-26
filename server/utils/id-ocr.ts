import { createWorker } from 'tesseract.js'
import sharp from 'sharp'
import { parseIdentityIdDetails, type IdentityIdDetails } from '../../utils/id-details'
import { AppError, ERROR_CODES } from './errors'

export async function extractIdentityIdDetails(image: Buffer): Promise<IdentityIdDetails> {
  let prepared: Buffer
  try {
    prepared = await sharp(image, { failOn: 'none' })
      .rotate()
      .greyscale()
      .normalize()
      .resize({ width: 1600, withoutEnlargement: false })
      .png()
      .toBuffer()
  }
  catch (error) {
    throw new AppError('We could not read that government ID.', 422, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  const worker = await createWorker('eng')
  try {
    const result = await worker.recognize(prepared)
    return parseIdentityIdDetails(result.data.text || '')
  }
  catch (error) {
    throw new AppError('We could not read that government ID.', 422, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
  finally {
    await worker.terminate()
  }
}
