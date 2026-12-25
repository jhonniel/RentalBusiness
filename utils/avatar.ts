export const PROFILE_AVATAR_SETUP_SQL = 'supabase/migrations/20261225160000_profile_avatars.sql'
export const PROFILE_AVATAR_SETUP_MESSAGE = `Paste ${PROFILE_AVATAR_SETUP_SQL} in Supabase to turn on avatar choices.`
export const PROFILE_AVATAR_CHOICE_PREFIX = 'choice:'

export const PROFILE_AVATAR_CHOICES = [
  { id: 'jry-01', seed: 'jry-avatar-01' },
  { id: 'jry-02', seed: 'jry-avatar-02' },
  { id: 'jry-03', seed: 'jry-avatar-03' },
  { id: 'jry-04', seed: 'jry-avatar-04' },
  { id: 'jry-05', seed: 'jry-avatar-05' },
  { id: 'jry-06', seed: 'jry-avatar-06' },
  { id: 'jry-07', seed: 'jry-avatar-07' },
  { id: 'jry-08', seed: 'jry-avatar-08' },
  { id: 'jry-09', seed: 'jry-avatar-09' },
  { id: 'jry-10', seed: 'jry-avatar-10' },
  { id: 'jry-11', seed: 'jry-avatar-11' },
  { id: 'jry-12', seed: 'jry-avatar-12' },
  { id: 'jry-13', seed: 'jry-avatar-13' },
  { id: 'jry-14', seed: 'jry-avatar-14' },
  { id: 'jry-15', seed: 'jry-avatar-15' },
  { id: 'jry-16', seed: 'jry-avatar-16' },
] as const

export type ProfileAvatarChoiceId = typeof PROFILE_AVATAR_CHOICES[number]['id']

export function isProfileAvatarChoice(value: string | null | undefined): value is ProfileAvatarChoiceId {
  return Boolean(value && PROFILE_AVATAR_CHOICES.some(choice => choice.id === value))
}

export function profileAvatarSeed(choice: string | null | undefined) {
  return PROFILE_AVATAR_CHOICES.find(item => item.id === choice)?.seed ?? null
}

export function storedAvatarChoice(path: string | null | undefined) {
  if (!path?.startsWith(PROFILE_AVATAR_CHOICE_PREFIX)) {
    return null
  }
  const choice = path.slice(PROFILE_AVATAR_CHOICE_PREFIX.length)
  return isProfileAvatarChoice(choice) ? choice : null
}

export function storedAvatarChoicePath(choice: string | null) {
  return choice ? `${PROFILE_AVATAR_CHOICE_PREFIX}${choice}` : null
}
