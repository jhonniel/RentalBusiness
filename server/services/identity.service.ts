import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminRentalIdentityDetails, PublicRentalIdentity } from '../../types/rental'
import { ageFromBirthday } from '../../utils/id-details'
import { canUploadAdminIdentity, toPublicRentalIdentity } from '../../utils/identity'
import { isRentalCode } from '../../utils/rental'
import { isUuid } from '../../utils/slug'
import { STORAGE_BUCKETS } from '../../utils/storage'
import { isWaiverInviteUnexpired } from '../../utils/waiver-invite'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { assertIdentityPhotoSharp } from '../utils/image-blur'
import { compressImageForStorage, type UploadPart } from '../utils/image-compress'
import { findProfileById } from '../repositories/profile.repository'
import {
  findRentalByCode,
  findRentalByUuid,
  findRentalIdentity,
  findRentalIdentityById,
} from '../repositories/rental.repository'
import { findIdentityByRentalId, upsertIdentityVerification } from '../repositories/identity.repository'
import {
  deleteIdentityDetailsByRentalId,
  findIdentityDetailsByRentalId,
  upsertIdentityDetails,
} from '../repositories/identity-details.repository'
import { extractIdentityIdDetails } from '../utils/id-ocr'
import { findWaiverInviteByUuid } from '../repositories/waiver-invite.repository'
import { waiverInviteTokenMatches } from '../utils/waiver-invite-token'
import { getSupabaseAdminClient } from '../utils/supabase'
import { getOwnRental } from './rental.service'

type Client = SupabaseClient<Database>

async function signedDocumentUrl(path: string) {
  const { data, error } = await getSupabaseAdminClient()
    .storage
    .from(STORAGE_BUCKETS.privateDocuments)
    .createSignedUrl(path, 15 * 60)

  if (error || !data?.signedUrl) {
    return null
  }

  return data.signedUrl
}

export async function submitRentalIdentity(
  event: H3Event,
  client: Client,
  profileId: number,
  userId: string,
  identifier: string,
  files: { governmentId?: UploadPart, selfie?: UploadPart },
): Promise<PublicRentalIdentity> {
  const rental = await getOwnRental(client, identifier)

  if (!['draft', 'pending'].includes(rental.status)) {
    throw new AppError('Identity documents can only be uploaded before payment.', 409, ERROR_CODES.CONFLICT)
  }

  if (!rental.waiver) {
    throw new AppError('Sign the rental waiver before uploading identity documents.', 409, ERROR_CODES.CONFLICT)
  }

  return persistIdentityDocuments(event, client, {
    rentalUuid: rental.uuid,
    rentalCode: rental.code,
    customerId: profileId,
    storageUserId: userId,
    files,
    action: 'rental.identity.submit',
    signUrls: false,
  })
}

export async function submitAdminRentalIdentity(
  event: H3Event,
  client: Client,
  identifier: string,
  files: { governmentId?: UploadPart, selfie?: UploadPart },
): Promise<PublicRentalIdentity> {
  const row = isUuid(identifier)
    ? await findRentalByUuid(client, identifier)
    : isRentalCode(identifier)
      ? await findRentalByCode(client, identifier)
      : null

  if (!row) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!canUploadAdminIdentity({ status: row.status })) {
    throw new AppError('Identity documents can only be uploaded before payment.', 409, ERROR_CODES.CONFLICT)
  }

  const identity = await findRentalIdentity(client, row.uuid)
  const customer = identity ? await findProfileById(client, identity.customer_id) : null
  if (!identity || !customer?.user_id) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  return persistIdentityDocuments(event, client, {
    rentalUuid: row.uuid,
    rentalCode: row.code,
    customerId: identity.customer_id,
    storageUserId: customer.user_id,
    files,
    action: 'rental.identity.admin_submit',
    signUrls: true,
  })
}

export async function submitWaiverInviteIdentity(
  event: H3Event,
  client: Client,
  uuid: string,
  token: string,
  files: { governmentId?: UploadPart, selfie?: UploadPart },
): Promise<PublicRentalIdentity> {
  const invite = await findWaiverInviteByUuid(client, uuid)
  if (!invite || !waiverInviteTokenMatches(invite.token_hash, token) || !isWaiverInviteUnexpired({
    expiresAt: invite.expires_at,
  })) {
    throw new AppError('This sign link is invalid or has expired.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = await findRentalIdentityById(client, invite.rental_id)
  const customer = rental ? await findProfileById(client, rental.customer_id) : null
  if (!rental || !customer?.user_id) {
    throw new AppError('This sign link is invalid or has expired.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!['draft', 'pending'].includes(rental.status)) {
    throw new AppError('Identity documents can only be uploaded before payment.', 409, ERROR_CODES.CONFLICT)
  }

  return persistIdentityDocuments(event, client, {
    rentalUuid: rental.uuid,
    rentalCode: rental.code,
    customerId: rental.customer_id,
    storageUserId: customer.user_id,
    files,
    action: 'rental.identity.invite_submit',
    signUrls: false,
  })
}

async function persistIdentityDocuments(
  event: H3Event,
  client: Client,
  input: {
    rentalUuid: string
    rentalCode: string
    customerId: number
    storageUserId: string
    files: { governmentId?: UploadPart, selfie?: UploadPart }
    action: string
    signUrls?: boolean
  },
): Promise<PublicRentalIdentity> {
  const identity = await findRentalIdentity(client, input.rentalUuid)
  if (!identity || identity.customer_id !== input.customerId) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const governmentId = await compressImageForStorage(input.files.governmentId, { label: 'government ID' })
  const selfie = await compressImageForStorage(input.files.selfie, { label: 'selfie holding the ID' })
  await assertIdentityPhotoSharp(governmentId.data, 'government ID')
  await assertIdentityPhotoSharp(selfie.data, 'selfie holding the ID')
  const admin = getSupabaseAdminClient()
  const governmentPath = `${input.storageUserId}/rentals/${input.rentalUuid}/government-id.jpg`
  const selfiePath = `${input.storageUserId}/rentals/${input.rentalUuid}/selfie-with-id.jpg`

  const governmentUpload = await admin.storage.from(STORAGE_BUCKETS.privateDocuments).upload(
    governmentPath,
    governmentId.data,
    { contentType: governmentId.type, upsert: true },
  )

  if (governmentUpload.error) {
    throw new AppError('We could not upload that government ID.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: governmentUpload.error })
  }

  const selfieUpload = await admin.storage.from(STORAGE_BUCKETS.privateDocuments).upload(
    selfiePath,
    selfie.data,
    { contentType: selfie.type, upsert: true },
  )

  if (selfieUpload.error) {
    throw new AppError('We could not upload that selfie.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: selfieUpload.error })
  }

  const saved = await upsertIdentityVerification(admin, {
    rental_id: identity.id,
    customer_id: input.customerId,
    government_id_path: governmentPath,
    selfie_path: selfiePath,
  })
  await deleteIdentityDetailsByRentalId(admin, identity.id)

  const submitted = input.signUrls === false
    ? toPublicRentalIdentity(saved)
    : await attachAdminIdentityUrls(
        admin,
        input.rentalUuid,
        toPublicRentalIdentity(saved),
      )
  await recordAudit(event, admin, {
    action: input.action,
    entity: 'rental_identity_verifications',
    entityId: input.rentalUuid,
    next: {
      rentalUuid: input.rentalUuid,
      rentalCode: input.rentalCode,
      submittedAt: submitted?.submittedAt,
    },
  })

  if (!submitted) {
    throw new AppError('We could not save those identity documents.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  return submitted
}

export async function getAdminRentalIdentityDetails(
  event: H3Event,
  client: Client,
  identifier: string,
): Promise<AdminRentalIdentityDetails> {
  const row = isUuid(identifier)
    ? await findRentalByUuid(client, identifier)
    : isRentalCode(identifier)
      ? await findRentalByCode(client, identifier)
      : null

  if (!row) {
    throw new AppError('Rental not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const rental = await findRentalIdentity(client, row.uuid)
  const identity = rental ? await findIdentityByRentalId(client, rental.id) : null
  if (!rental || !identity?.id || !identity.government_id_path) {
    throw new AppError('Identity documents are not on this rental yet.', 404, ERROR_CODES.NOT_FOUND)
  }

  const cached = await findIdentityDetailsByRentalId(client, rental.id)
  if (cached && sameInstant(cached.source_submitted_at, identity.submitted_at)) {
    await recordAudit(event, client, {
      action: 'rental.identity.details.view',
      entity: 'rental_identity_details',
      entityId: rental.uuid,
      next: { rentalUuid: rental.uuid, rentalCode: rental.code },
    })
    return toAdminIdentityDetails(cached)
  }

  const download = await getSupabaseAdminClient()
    .storage
    .from(STORAGE_BUCKETS.privateDocuments)
    .download(identity.government_id_path)

  if (download.error || !download.data) {
    throw new AppError('We could not open that government ID.', 404, ERROR_CODES.NOT_FOUND, { cause: download.error })
  }

  const extracted = await extractIdentityIdDetails(Buffer.from(await download.data.arrayBuffer()))
  const saved = await upsertIdentityDetails(client, {
    identity_id: identity.id,
    rental_id: rental.id,
    full_name: extracted.name,
    birth_date: extracted.birthday,
    address: extracted.address,
    id_number: extracted.idNumber,
    source_submitted_at: identity.submitted_at,
  })

  await recordAudit(event, client, {
    action: 'rental.identity.details.view',
    entity: 'rental_identity_details',
    entityId: rental.uuid,
    next: { rentalUuid: rental.uuid, rentalCode: rental.code },
  })

  return toAdminIdentityDetails(saved)
}

function sameInstant(left: string, right: string) {
  return new Date(left).getTime() === new Date(right).getTime()
}

function toAdminIdentityDetails(row: {
  full_name: string | null
  birth_date: string | null
  address: string | null
  id_number: string | null
}): AdminRentalIdentityDetails {
  return {
    name: row.full_name,
    age: row.birth_date ? ageFromBirthday(row.birth_date) : null,
    birthday: row.birth_date,
    address: row.address,
    idNumber: row.id_number,
  }
}

export async function attachAdminIdentityUrls(
  client: Client,
  rentalUuid: string,
  identity: PublicRentalIdentity | null,
  knownRentalId?: number,
): Promise<PublicRentalIdentity | null> {
  if (!identity) {
    return null
  }

  const rentalId = knownRentalId ?? (await findRentalIdentity(client, rentalUuid))?.id
  if (!rentalId) {
    return identity
  }

  const row = await findIdentityByRentalId(client, rentalId)
  if (!row) {
    return identity
  }

  const [governmentIdUrl, selfieUrl] = await Promise.all([
    signedDocumentUrl(row.government_id_path),
    signedDocumentUrl(row.selfie_path),
  ])
  return toPublicRentalIdentity(row, { governmentIdUrl, selfieUrl })
}
