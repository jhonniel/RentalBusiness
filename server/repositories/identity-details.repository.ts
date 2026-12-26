import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { IDENTITY_DETAILS_SETUP_MESSAGE } from '../../utils/id-details'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

const DETAILS_SELECT = 'uuid, identity_id, rental_id, full_name, birth_date, address, id_number, source_submitted_at, extracted_at'

export function isMissingIdentityDetailsSchema(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /rental_identity_details/i.test(text)
    && (error.code === '42P01' || error.code === 'PGRST204' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

function detailsTable(client: Client) {
  return (client as unknown as SupabaseClient).from('rental_identity_details')
}

export async function findIdentityDetailsByRentalId(client: Client, rentalId: number) {
  const { data, error } = await detailsTable(client)
    .select(DETAILS_SELECT)
    .eq('rental_id', rentalId)
    .maybeSingle()

  if (error) {
    if (isMissingIdentityDetailsSchema(error)) {
      throw new AppError(IDENTITY_DETAILS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not load those ID details.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data as {
    uuid: string
    identity_id: number
    rental_id: number
    full_name: string | null
    birth_date: string | null
    address: string | null
    id_number: string | null
    source_submitted_at: string
    extracted_at: string
  } | null
}

export async function upsertIdentityDetails(
  client: Client,
  values: {
    identity_id: number
    rental_id: number
    full_name: string | null
    birth_date: string | null
    address: string | null
    id_number: string | null
    source_submitted_at: string
  },
) {
  const { data, error } = await detailsTable(client)
    .upsert({
      ...values,
      extracted_at: new Date().toISOString(),
    }, { onConflict: 'rental_id' })
    .select(DETAILS_SELECT)
    .single()

  if (error || !data) {
    if (isMissingIdentityDetailsSchema(error)) {
      throw new AppError(IDENTITY_DETAILS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not save those ID details.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data as {
    full_name: string | null
    birth_date: string | null
    address: string | null
    id_number: string | null
    source_submitted_at: string
  }
}

export async function deleteIdentityDetailsByRentalId(client: Client, rentalId: number) {
  const { error } = await detailsTable(client)
    .delete()
    .eq('rental_id', rentalId)

  if (error && !isMissingIdentityDetailsSchema(error)) {
    throw new AppError('We could not clear the previous ID details.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
}
