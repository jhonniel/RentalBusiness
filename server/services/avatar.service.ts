import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import {
  isProfileAvatarChoice,
  storedAvatarChoice,
  storedAvatarChoicePath,
} from '../../utils/avatar'
import {
  findAvatarPathByUuid,
  findOwnAvatarPath,
  saveOwnAvatarPath,
} from '../repositories/avatar.repository'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

export function avatarChoiceFromPath(path: string | null | undefined) {
  return storedAvatarChoice(path)
}

export async function getPublicAvatar(client: Client, uuid: string) {
  const path = await findAvatarPathByUuid(client, uuid)
  if (path === 'missing' || !path) {
    return { choice: null }
  }
  return { choice: storedAvatarChoice(path) }
}

export async function saveOwnAvatarChoice(
  client: Client,
  userId: string,
  choice: string | null,
) {
  if (choice !== null && !isProfileAvatarChoice(choice)) {
    throw new AppError('Choose one of the profile avatars.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  await findOwnAvatarPath(client, userId)
  await saveOwnAvatarPath(client, userId, storedAvatarChoicePath(choice))
  return { choice }
}
