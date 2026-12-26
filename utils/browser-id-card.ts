import { grayscaleFromRgba } from './image-blur'
import {
  analysisSize,
  coverCropRect,
  governmentIdScanError,
  scanGovernmentId,
  type IdCardScan,
} from './id-card-detect'

export async function scanGovernmentIdFile(file: File): Promise<IdCardScan | null> {
  if (!import.meta.client || typeof createImageBitmap !== 'function') {
    return null
  }

  try {
    const bitmap = await createImageBitmap(file)
    const scan = scanBitmap(bitmap)
    bitmap.close()
    return scan
  }
  catch {
    return null
  }
}

export async function identityGovernmentIdError(file: File) {
  const scan = await scanGovernmentIdFile(file)
  return scan ? governmentIdScanError(scan) : null
}

let analysisCanvas: HTMLCanvasElement | null = null
let analysisContext: CanvasRenderingContext2D | null = null

export function scanGovernmentIdVideo(video: HTMLVideoElement): IdCardScan | null {
  if (!video.videoWidth || !video.videoHeight) {
    return null
  }

  const crop = coverCropRect(video.videoWidth, video.videoHeight)
  const size = analysisSize(crop.width, crop.height)
  const context = analysisDrawContext(size.width, size.height)
  if (!context) {
    return null
  }

  context.drawImage(
    video,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size.width,
    size.height,
  )
  const pixels = context.getImageData(0, 0, size.width, size.height)
  return scanGovernmentId(
    grayscaleFromRgba(pixels.data, size.width, size.height),
    size.width,
    size.height,
  )
}

function analysisDrawContext(width: number, height: number) {
  if (!analysisCanvas) {
    analysisCanvas = document.createElement('canvas')
    analysisContext = analysisCanvas.getContext('2d', { willReadFrequently: true })
  }
  if (!analysisCanvas || !analysisContext) {
    return null
  }
  if (analysisCanvas.width !== width || analysisCanvas.height !== height) {
    analysisCanvas.width = width
    analysisCanvas.height = height
  }
  return analysisContext
}

function scanBitmap(bitmap: ImageBitmap): IdCardScan | null {
  const crop = coverCropRect(bitmap.width, bitmap.height)
  const size = analysisSize(crop.width, crop.height)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) {
    return null
  }

  context.drawImage(
    bitmap,
    crop.x,
    crop.y,
    crop.width,
    crop.height,
    0,
    0,
    size.width,
    size.height,
  )
  const pixels = context.getImageData(0, 0, size.width, size.height)
  return scanGovernmentId(
    grayscaleFromRgba(pixels.data, size.width, size.height),
    size.width,
    size.height,
  )
}
