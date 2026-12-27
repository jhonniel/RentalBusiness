import { isUuid } from '../../../../../utils/slug'
import { requireAdminClient } from '../../../../utils/admin'
import { defineApiHandler } from '../../../../utils/api'
import { assertRateLimit } from '../../../../utils/rate-limit'
import { AppError, ERROR_CODES } from '../../../../utils/errors'
import { uploadLandingAdvertiseImages } from '../../../../services/landing-advertise.service'
import { LANDING_ADVERTISE_IMAGE_LIMIT } from '../../../../../utils/landing-advertise'
import type { UploadPart } from '../../../../utils/image-compress'

export default defineApiHandler(async (event) => {
  const { profile, client } = await requireAdminClient(event)
  assertRateLimit(`admin-landing-advertise:${profile.uuid}`, 40, 60_000)
  const uuid = getRouterParam(event, 'uuid') || ''
  if (!isUuid(uuid)) {
    throw new AppError('Advertise not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const form = await readMultipartFormData(event)
  const files = form?.filter(part => part.name === 'file' && part.data) ?? []
  if (!files.length) {
    throw new AppError('Choose one or more advertise images.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  if (files.length > LANDING_ADVERTISE_IMAGE_LIMIT) {
    throw new AppError(
      `Upload up to ${LANDING_ADVERTISE_IMAGE_LIMIT} images at a time.`,
      422,
      ERROR_CODES.VALIDATION_ERROR,
    )
  }

  return uploadLandingAdvertiseImages(event, client, uuid, files as UploadPart[])
})
