import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import { PROFILE_AVATAR_SETUP_MESSAGE } from '../../utils/avatar'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export function isMissingAvatarColumn(error: { code?: string, message?: string } | null) {
  return Boolean(error && (error.code === '42703' || error.code === 'PGRST204') && /avatar_path/.test(error.message || ''))
}

export async function findAvatarPathByUuid(client: Client, uuid: string) {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('profiles')
    .select('avatar_path, deleted_at')
    .eq('uuid', uuid)
    .maybeSingle()

  if (isMissingAvatarColumn(error)) {
    return 'missing' as const
  }
  if (error) {
    throw new AppError('We could not load that avatar.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  const row = data as { avatar_path: string | null, deleted_at: string | null } | null
  if (!row || row.deleted_at) {
    return null
  }
  return row.avatar_path
}

export async function findOwnAvatarPath(client: Client, userId: string) {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('profiles')
    .select('uuid, avatar_path')
    .eq('user_id', userId)
    .maybeSingle()

  if (isMissingAvatarColumn(error)) {
    throw new AppError(PROFILE_AVATAR_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error || !data) {
    throw new AppError('Your profile is not available yet.', 404, ERROR_CODES.NOT_FOUND, { cause: error })
  }

  return data as { uuid: string, avatar_path: string | null }
}

export async function saveOwnAvatarPath(client: Client, userId: string, avatarPath: string | null) {
  const { error } = await (client as unknown as SupabaseClient)
    .from('profiles')
    .update({ avatar_path: avatarPath })
    .eq('user_id', userId)

  if (isMissingAvatarColumn(error)) {
    throw new AppError(PROFILE_AVATAR_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error) {
    throw new AppError('We could not save that avatar.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
}
