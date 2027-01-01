import type { SupabaseClient } from '@supabase/supabase-js'
import type { ProfileRow } from '../../types/auth'
import type { Database } from '../../types/database.types'
import { isUuid } from '../../utils/slug'
import { AppError, ERROR_CODES } from '../utils/errors'

type TypedClient = SupabaseClient<Database>

export async function findProfileIdentity(
  client: TypedClient,
  userId: string,
) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, user_id')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    throw new AppError(
      'We could not load your profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export async function findProfileById(
  client: TypedClient,
  id: number,
) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, user_id, first_name, last_name, phone')
    .eq('id', id)
    .maybeSingle()

  if (error) {
    throw new AppError(
      'We could not load that profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export async function findProfileIdentityByUuid(
  client: TypedClient,
  uuid: string,
) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, user_id, role')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError(
      'We could not load that profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export async function findProfileByUuid(
  client: TypedClient,
  uuid: string,
) {
  const { data, error } = await client
    .from('profiles')
    .select('uuid, user_id, role, first_name, last_name, phone, created_at')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError(
      'We could not load that profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export async function findProfileKeyByUuid(client: TypedClient, uuid: string) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, role, first_name, last_name')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    throw new AppError(
      'We could not load that profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export function isMissingDeletedColumn(error: { code?: string, message?: string } | null) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204') && /deleted_at/.test(error.message || ''))
}

export async function findProfileAccess(client: TypedClient, userId: string) {
  const { data, error } = await client
    .from('profiles')
    .select('id, deleted_at')
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data) {
    return { id: null, deleted: false }
  }

  const row = data as { id?: number | null, deleted_at?: string | null }
  return {
    id: row.id ?? null,
    deleted: Boolean(row.deleted_at),
  }
}

export async function findProfileForDeletion(client: TypedClient, uuid: string) {
  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, user_id, role, first_name, last_name, deleted_at')
    .eq('uuid', uuid)
    .maybeSingle()

  if (error) {
    if (isMissingDeletedColumn(error)) {
      throw new AppError('Paste the profile delete SQL in Supabase before deleting an account.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not load that account.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data
}

export async function countActiveAdmins(client: TypedClient) {
  const { count, error } = await client
    .from('profiles')
    .select('uuid', { count: 'exact', head: true })
    .eq('role', 'admin')
    .is('deleted_at', null)

  if (error) {
    throw new AppError('We could not count system users.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return count ?? 0
}

export async function markProfileDeleted(client: TypedClient, uuid: string, deletedBy: number) {
  const { error } = await client
    .from('profiles')
    .update({ deleted_at: new Date().toISOString(), deleted_by: deletedBy })
    .eq('uuid', uuid)
    .is('deleted_at', null)

  if (error) {
    throw new AppError('We could not delete that account.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function listDeletedProfiles(client: TypedClient) {
  const { data, error } = await client
    .from('profiles')
    .select('uuid, user_id, role, first_name, last_name, phone, deleted_at')
    .not('deleted_at', 'is', null)
    .order('deleted_at', { ascending: false })

  if (error) {
    if (isMissingDeletedColumn(error)) {
      return []
    }
    throw new AppError('We could not load deleted accounts.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return data ?? []
}

export async function markProfileRestored(client: TypedClient, uuid: string) {
  const { error } = await client
    .from('profiles')
    .update({ deleted_at: null, deleted_by: null })
    .eq('uuid', uuid)
    .not('deleted_at', 'is', null)

  if (error) {
    if (isMissingDeletedColumn(error)) {
      throw new AppError('Paste the profile delete SQL in Supabase before restoring an account.', 409, ERROR_CODES.CONFLICT, { cause: error })
    }
    throw new AppError('We could not restore that account.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }
}

export async function listAdminProfiles(client: TypedClient) {
  const query = (activeOnly: boolean) => {
    let builder = client
      .from('profiles')
      .select('uuid, user_id, first_name, last_name, created_at')
      .eq('role', 'admin')
      .order('created_at', { ascending: true })
    if (activeOnly) {
      builder = builder.is('deleted_at', null)
    }
    return builder
  }
  let { data, error } = await query(true)
  if (isMissingDeletedColumn(error)) {
    ({ data, error } = await query(false))
  }

  if (error) {
    throw new AppError(
      'We could not load system users.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data ?? []
}

export async function findActiveCommissionerByReferralToken(client: TypedClient, token: string) {
  const value = token.trim()
  if (!value) {
    return null
  }

  let builder = client
    .from('profiles')
    .select('id, uuid, role, first_name, last_name, referral_code, deleted_at')
    .eq('role', 'commissioner')
    .is('deleted_at', null)

  if (isUuid(value)) {
    builder = builder.eq('uuid', value)
  }
  else {
    builder = builder.eq('referral_code', value.toLowerCase())
  }

  const { data, error } = await builder.maybeSingle()

  if (error) {
    if (isMissingReferralCodeColumn(error)) {
      throw new AppError(
        'Paste the commissioner referral code SQL in Supabase before using booking links.',
        409,
        ERROR_CODES.CONFLICT,
        { cause: error },
      )
    }
    throw new AppError(
      'We could not load that commissioner link.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

export function isMissingReferralCodeColumn(error: { code?: string, message?: string } | null) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204') && /referral_code/.test(error.message || ''))
}

export function isMissingAvatarPathColumn(error: { code?: string, message?: string } | null) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204') && /avatar_path/.test(error.message || ''))
}

export async function listCommissionerProfiles(client: TypedClient) {
  const query = (activeOnly: boolean, withReferralCode: boolean) => {
    let builder = client
      .from('profiles')
      .select(withReferralCode
        ? 'uuid, user_id, first_name, last_name, referral_code, created_at'
        : 'uuid, user_id, first_name, last_name, created_at')
      .eq('role', 'commissioner')
      .order('created_at', { ascending: true })
    if (activeOnly) {
      builder = builder.is('deleted_at', null)
    }
    return builder
  }
  let { data, error } = await query(true, true)
  if (isMissingReferralCodeColumn(error)) {
    ({ data, error } = await query(true, false))
  }
  if (isMissingDeletedColumn(error)) {
    ({ data, error } = await query(false, true))
    if (isMissingReferralCodeColumn(error)) {
      ({ data, error } = await query(false, false))
    }
  }

  if (error) {
    throw new AppError(
      'We could not load commissioners.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data ?? []
}

export async function promoteProfileToAdmin(client: TypedClient, uuid: string) {
  const { error } = await client.rpc('promote_profile_to_admin', {
    p_profile_uuid: uuid,
  })

  if (error) {
    throw new AppError(
      'We could not make that customer a system user.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }
}

export async function promoteProfileToCommissioner(client: TypedClient, uuid: string) {
  const { error } = await client.rpc('promote_profile_to_commissioner', {
    p_profile_uuid: uuid,
  })

  if (error) {
    throw new AppError(
      'We could not make that customer a commissioner.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }
}

export async function findProfileByUserId(
  client: TypedClient,
  userId: string,
): Promise<ProfileRow | null> {
  const selectWithReferral = 'uuid, user_id, role, first_name, last_name, phone, privacy_policy_version, privacy_accepted_at, terms_version, terms_accepted_at, marketing_opt_in, referral_code'
  const selectWithoutReferral = 'uuid, user_id, role, first_name, last_name, phone, privacy_policy_version, privacy_accepted_at, terms_version, terms_accepted_at, marketing_opt_in'
  const selectWithAvatar = `${selectWithReferral}, avatar_path`

  let { data, error } = await client
    .from('profiles')
    .select(selectWithAvatar)
    .eq('user_id', userId)
    .maybeSingle()

  if (isMissingAvatarPathColumn(error)) {
    ({ data, error } = await client
      .from('profiles')
      .select(selectWithReferral)
      .eq('user_id', userId)
      .maybeSingle())
  }

  if (isMissingReferralCodeColumn(error)) {
    ({ data, error } = await client
      .from('profiles')
      .select(selectWithoutReferral)
      .eq('user_id', userId)
      .maybeSingle())
  }

  if (error) {
    throw new AppError(
      'We could not load your profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data
}

/** Write Google or other sign-in names only into profile name fields that are still blank. */
export async function fillEmptyProfileNames(
  client: TypedClient,
  userId: string,
  names: { firstName: string, lastName: string },
) {
  const values: Database['public']['Tables']['profiles']['Update'] = {}
  if (names.firstName) {
    values.first_name = names.firstName
  }
  if (names.lastName) {
    values.last_name = names.lastName
  }
  if (!values.first_name && !values.last_name) {
    return
  }

  const { error } = await client
    .from('profiles')
    .update(values)
    .eq('user_id', userId)

  if (error) {
    throw new AppError(
      'We could not update your profile.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }
}

export async function updateOwnProfile(
  client: TypedClient,
  userId: string,
  input: {
    firstName: string
    lastName: string
    phone: string | null
    marketingOptIn?: boolean
    privacyPolicyVersion?: string | null
    privacyAcceptedAt?: string | null
    termsVersion?: string | null
    termsAcceptedAt?: string | null
    marketingOptedAt?: string | null
  },
): Promise<ProfileRow> {
  const values: Database['public']['Tables']['profiles']['Update'] = {
    first_name: input.firstName,
    last_name: input.lastName,
    phone: input.phone,
  }

  if (input.marketingOptIn !== undefined) {
    values.marketing_opt_in = input.marketingOptIn
    values.marketing_opted_at = input.marketingOptedAt ?? new Date().toISOString()
  }

  if (input.privacyPolicyVersion) {
    values.privacy_policy_version = input.privacyPolicyVersion
    values.privacy_accepted_at = input.privacyAcceptedAt ?? new Date().toISOString()
  }

  if (input.termsVersion) {
    values.terms_version = input.termsVersion
    values.terms_accepted_at = input.termsAcceptedAt ?? new Date().toISOString()
  }

  const selectWithReferral = 'uuid, user_id, role, first_name, last_name, phone, privacy_policy_version, privacy_accepted_at, terms_version, terms_accepted_at, marketing_opt_in, referral_code'
  const selectWithoutReferral = 'uuid, user_id, role, first_name, last_name, phone, privacy_policy_version, privacy_accepted_at, terms_version, terms_accepted_at, marketing_opt_in'
  const selectWithAvatar = `${selectWithReferral}, avatar_path`

  let { data, error } = await client
    .from('profiles')
    .update(values)
    .eq('user_id', userId)
    .select(selectWithAvatar)
    .single()

  if (isMissingAvatarPathColumn(error)) {
    ({ data, error } = await client
      .from('profiles')
      .update(values)
      .eq('user_id', userId)
      .select(selectWithReferral)
      .single())
  }

  if (isMissingReferralCodeColumn(error)) {
    ({ data, error } = await client
      .from('profiles')
      .update(values)
      .eq('user_id', userId)
      .select(selectWithoutReferral)
      .single())
  }

  if (error || !data) {
    throw new AppError(
      'We could not update your profile.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }

  return data
}

export async function stampPrivacyAcknowledgment(
  client: TypedClient,
  profileId: number,
  version: string,
) {
  const { error } = await client
    .from('profiles')
    .update({
      privacy_policy_version: version,
      privacy_accepted_at: new Date().toISOString(),
    })
    .eq('id', profileId)

  if (error) {
    throw new AppError(
      'We could not record that privacy acknowledgment.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }
}

export async function stampTermsAcceptance(
  client: TypedClient,
  profileId: number,
  version: string,
) {
  const { error } = await client
    .from('profiles')
    .update({
      terms_version: version,
      terms_accepted_at: new Date().toISOString(),
    })
    .eq('id', profileId)

  if (error) {
    throw new AppError(
      'We could not record that Terms acceptance.',
      400,
      ERROR_CODES.VALIDATION_ERROR,
      { cause: error },
    )
  }
}

export async function listProfileActors(client: TypedClient, ids: number[]) {
  if (!ids.length) {
    return []
  }

  const { data, error } = await client
    .from('profiles')
    .select('id, uuid, first_name, last_name')
    .in('id', ids)

  if (error) {
    throw new AppError(
      'We could not load audit actors.',
      500,
      ERROR_CODES.INTERNAL_ERROR,
      { cause: error },
    )
  }

  return data ?? []
}
