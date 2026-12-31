import { COMMISSIONER_BORROW_SETUP_MESSAGE } from '../../utils/commissioner-borrow'
import { AppError, ERROR_CODES } from '../utils/errors'
import { getSupabaseAdminClient } from '../utils/supabase'

export type BorrowStatus = 'pending' | 'approved' | 'declined' | 'cancelled'

export type BorrowRow = {
  id: number
  uuid: string
  equipment_asset_id: number
  rental_id: number
  requester_id: number
  lender_id: number
  status: BorrowStatus
  created_at: string
  responded_at: string | null
  equipment_assets: {
    uuid: string
    asset_code: string
    status: string
    product_id: number
    products: { uuid: string, name: string } | { uuid: string, name: string }[] | null
  } | {
    uuid: string
    asset_code: string
    status: string
    product_id: number
    products: { uuid: string, name: string } | { uuid: string, name: string }[] | null
  }[] | null
  rental_requests: {
    uuid: string
    code: string
    status: string
    starts_on: string
    ends_on: string
    pickup_at: string | null
    return_at: string | null
  } | {
    uuid: string
    code: string
    status: string
    starts_on: string
    ends_on: string
    pickup_at: string | null
    return_at: string | null
  }[] | null
  requester: {
    uuid: string
    first_name: string
    last_name: string
  } | {
    uuid: string
    first_name: string
    last_name: string
  }[] | null
  lender: {
    uuid: string
    first_name: string
    last_name: string
  } | {
    uuid: string
    first_name: string
    last_name: string
  }[] | null
}

const BORROW_SELECT = `
  id,
  uuid,
  equipment_asset_id,
  rental_id,
  requester_id,
  lender_id,
  status,
  created_at,
  responded_at,
  equipment_assets!inner (
    uuid,
    asset_code,
    status,
    product_id,
    products ( uuid, name )
  ),
  rental_requests!inner (
    uuid,
    code,
    status,
    starts_on,
    ends_on,
    pickup_at,
    return_at
  ),
  requester:profiles!commissioner_device_borrows_requester_id_fkey (
    uuid,
    first_name,
    last_name
  ),
  lender:profiles!commissioner_device_borrows_lender_id_fkey (
    uuid,
    first_name,
    last_name
  )
`

export function isMissingBorrowSchema(error: { code?: string, message?: string } | null) {
  if (!error) {
    return false
  }
  const text = `${error.code ?? ''} ${error.message ?? ''}`
  return /commissioner_device_borrows/i.test(text)
    && (error.code === '42P01' || error.code === 'PGRST205' || /schema cache|does not exist|could not find/i.test(text))
}

function missingSchema(error: { code?: string, message?: string } | null): never {
  throw new AppError(COMMISSIONER_BORROW_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
}

export async function borrowSchemaReady() {
  const { error } = await getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .select('id')
    .limit(1)
  if (!error) {
    return true
  }
  if (isMissingBorrowSchema(error)) {
    return false
  }
  throw new AppError('We could not load device borrow requests.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
}

export async function listBorrows(filters: {
  requesterId?: number
  lenderId?: number
  rentalId?: number
  assetId?: number
  statuses?: BorrowStatus[]
} = {}) {
  let query = getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .select(BORROW_SELECT)
    .order('created_at', { ascending: false })

  if (filters.requesterId) {
    query = query.eq('requester_id', filters.requesterId)
  }
  if (filters.lenderId) {
    query = query.eq('lender_id', filters.lenderId)
  }
  if (filters.rentalId) {
    query = query.eq('rental_id', filters.rentalId)
  }
  if (filters.assetId) {
    query = query.eq('equipment_asset_id', filters.assetId)
  }
  if (filters.statuses?.length) {
    query = query.in('status', filters.statuses)
  }

  const { data, error } = await query
  if (error) {
    if (isMissingBorrowSchema(error)) {
      return [] as BorrowRow[]
    }
    throw new AppError('We could not load device borrow requests.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as unknown as BorrowRow[]
}

export async function findBorrowByUuid(uuid: string) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .select(BORROW_SELECT)
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    if (isMissingBorrowSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not load that borrow request.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? null) as unknown as BorrowRow | null
}

export async function findOpenBorrow(assetId: number, rentalId: number) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .select('id, uuid, status, requester_id, lender_id')
    .eq('equipment_asset_id', assetId)
    .eq('rental_id', rentalId)
    .in('status', ['pending', 'approved'])
    .maybeSingle()

  if (error) {
    if (isMissingBorrowSchema(error)) {
      return null
    }
    throw new AppError('We could not load that borrow request.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return data
}

export async function insertBorrow(values: {
  equipment_asset_id: number
  rental_id: number
  requester_id: number
  lender_id: number
}) {
  const { data, error } = await getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .insert({ ...values, status: 'pending' })
    .select('uuid')
    .single()

  if (error || !data) {
    if (isMissingBorrowSchema(error)) {
      missingSchema(error)
    }
    if (error?.code === '23505') {
      throw new AppError('That device is already requested for this booking.', 409, ERROR_CODES.CONFLICT)
    }
    throw new AppError('We could not send that borrow request.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
  return data
}

export async function updateBorrowStatus(uuid: string, status: BorrowStatus) {
  const { error } = await getSupabaseAdminClient()
    .from('commissioner_device_borrows')
    .update({ status, responded_at: new Date().toISOString() })
    .eq('uuid', uuid)

  if (error) {
    if (isMissingBorrowSchema(error)) {
      missingSchema(error)
    }
    throw new AppError('We could not update that borrow request.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function listApprovedBorrowOccupancy() {
  const rows = await listBorrows({ statuses: ['approved'] })
  return rows
}
