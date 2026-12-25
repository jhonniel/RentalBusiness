import { describe, expect, it } from 'vitest'
import {
  PROFILE_AVATAR_CHOICES,
  PROFILE_AVATAR_SETUP_SQL,
  isProfileAvatarChoice,
  profileAvatarSeed,
  storedAvatarChoice,
  storedAvatarChoicePath,
} from '../../utils/avatar'

describe('profile avatars', () => {
  it('accepts only the built-in avatar choices', () => {
    expect(PROFILE_AVATAR_CHOICES).toHaveLength(16)
    expect(isProfileAvatarChoice('jry-01')).toBe(true)
    expect(isProfileAvatarChoice('custom-photo')).toBe(false)
    expect(profileAvatarSeed('jry-16')).toBe('jry-avatar-16')
  })

  it('stores a choice key and ignores uploaded photo paths', () => {
    expect(storedAvatarChoicePath('jry-04')).toBe('choice:jry-04')
    expect(storedAvatarChoice('choice:jry-04')).toBe('jry-04')
    expect(storedAvatarChoice('11111111-1111-1111-1111-111111111111/photo.jpg')).toBeNull()
    expect(PROFILE_AVATAR_SETUP_SQL).toBe('supabase/migrations/20261225160000_profile_avatars.sql')
  })
})
