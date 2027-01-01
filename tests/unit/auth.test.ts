import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  changePasswordSchema,
  loginSchema,
  registerAccountSchema,
  registerSchema,
  resendConfirmationSchema,
  updateProfileSchema,
} from '../../utils/auth-validation'
import {
  authCallbackOtpType,
  buildAuthConfirmUrl,
  oauthConfirmUrl,
  extractAuthErrorMessage,
  mapAuthError,
  namesFromUserMetadata,
  profileNamesWithSignInFallback,
  needsPolicyAcceptance,
  policiesFromUserMetadata,
  accountHomePath,
  authPageLocation,
  canPromoteProfile,
  queryRedirectPath,
  resolvePostLoginPath,
  safeRedirectPath,
  toPublicProfile,
} from '../../utils/auth'

describe('auth validation', () => {
  it('accepts a valid registration payload', () => {
    expect(registerSchema.parse({
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
      password: 'securepass',
      confirmPassword: 'securepass',
      termsAccepted: true,
      privacyAcknowledged: true,
    })).toMatchObject({ email: 'ana@example.com', marketingOptIn: false })

    expect(registerSchema.parse({
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
      password: 'securepass',
      confirmPassword: 'securepass',
      termsAccepted: true,
      privacyAcknowledged: true,
      referralCode: '',
    })).toMatchObject({ email: 'ana@example.com', referralCode: '' })

    expect(registerSchema.safeParse({
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
      password: 'securepass',
      confirmPassword: 'securepass',
      termsAccepted: true,
      privacyAcknowledged: false,
    }).success).toBe(false)

    expect(registerAccountSchema.parse({
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
      password: 'securepass',
      termsAccepted: true,
      privacyAcknowledged: true,
    })).toMatchObject({ email: 'ana@example.com', marketingOptIn: false })

    expect(registerAccountSchema.parse({
      firstName: 'Ana',
      lastName: 'Reyes',
      email: 'ana@example.com',
      password: 'securepass',
      termsAccepted: true,
      privacyAcknowledged: true,
      next: '/rentals/new?product=starlink-mini&host=ab2cde',
    }).next).toBe('/rentals/new?product=starlink-mini&host=ab2cde')

    expect(resendConfirmationSchema.parse({
      email: 'ana@example.com',
      next: '/c/ab2cde',
    })).toMatchObject({ email: 'ana@example.com', next: '/c/ab2cde' })
  })

  it('rejects a role field on profile updates', () => {
    const result = updateProfileSchema.safeParse({
      firstName: 'Ana',
      lastName: 'Reyes',
      phone: '09171234567',
      role: 'admin',
    })

    expect(result.success).toBe(false)
  })

  it('rejects a short password', () => {
    expect(loginSchema.safeParse({
      email: 'ana@example.com',
      password: '',
    }).success).toBe(false)
  })

  it('accepts a password change when the new password is confirmed and different', () => {
    expect(changePasswordSchema.parse({
      currentPassword: 'old-secret',
      password: 'new-secret',
      confirmPassword: 'new-secret',
    })).toMatchObject({ password: 'new-secret' })

    expect(changePasswordSchema.safeParse({
      currentPassword: 'old-secret',
      password: 'new-secret',
      confirmPassword: 'other-secret',
    }).success).toBe(false)

    expect(changePasswordSchema.safeParse({
      currentPassword: 'same-secret',
      password: 'same-secret',
      confirmPassword: 'same-secret',
    }).success).toBe(false)
  })
})

describe('auth helpers', () => {
  it('blocks open redirects', () => {
    expect(safeRedirectPath('https://evil.example')).toBe('/dashboard')
    expect(safeRedirectPath('//evil.example')).toBe('/dashboard')
    expect(safeRedirectPath('/profile')).toBe('/profile')
  })

  it('routes administrators to the operations console after sign-in', () => {
    expect(accountHomePath('admin')).toBe('/admin')
    expect(accountHomePath('customer')).toBe('/dashboard')
    expect(accountHomePath('commissioner')).toBe('/commissioner')
    expect(resolvePostLoginPath(undefined, 'admin')).toBe('/admin')
    expect(resolvePostLoginPath('/dashboard', 'admin')).toBe('/admin')
    expect(resolvePostLoginPath('/products', 'admin')).toBe('/products')
    expect(resolvePostLoginPath('/dashboard', 'customer')).toBe('/dashboard')
    expect(resolvePostLoginPath('/dashboard', 'commissioner')).toBe('/commissioner')
    expect(resolvePostLoginPath('/my-rentals', 'commissioner')).toBe('/my-rentals')
  })

  it('keeps non-admin accounts out of admin pages after sign-in', () => {
    expect(resolvePostLoginPath('/admin', 'customer')).toBe('/dashboard')
    expect(resolvePostLoginPath('/admin/rentals?page=2', 'customer')).toBe('/dashboard')
    expect(resolvePostLoginPath('/admin/rentals', 'commissioner')).toBe('/commissioner')
    expect(resolvePostLoginPath('/admin/rentals', 'admin')).toBe('/admin/rentals')
    expect(resolvePostLoginPath('/products', 'customer')).toBe('/products')
    expect(resolvePostLoginPath('/c/ab2cde', 'customer')).toBe('/c/ab2cde')
    expect(resolvePostLoginPath('/rentals/new?product=starlink-mini&host=ab2cde', 'customer'))
      .toBe('/rentals/new?product=starlink-mini&host=ab2cde')
  })

  it('lets an admin promote only another customer', () => {
    expect(canPromoteProfile('admin-1', { uuid: 'cust-1', role: 'customer' })).toBe(true)
    expect(canPromoteProfile('admin-1', { uuid: 'admin-1', role: 'customer' })).toBe(false)
    expect(canPromoteProfile('admin-1', { uuid: 'admin-2', role: 'admin' })).toBe(false)
  })

  it('hides provider error details', () => {
    expect(mapAuthError('Invalid login credentials')).toBe('Email or password is incorrect.')
    expect(mapAuthError('Too many attempts. Please wait and try again.')).toBe(
      'Too many attempts. Please wait and try again.',
    )
    expect(mapAuthError('Too many sign-in attempts. Please wait 5 minutes and try again.')).toBe(
      'Too many attempts. Please wait and try again.',
    )
    expect(mapAuthError('relation "secret" does not exist')).toBe(
      'Contact the JRY Rentals for support, or message us on Facebook.',
    )
    expect(extractAuthErrorMessage('{"code":400,"error_code":"validation_failed","msg":"Unsupported provider: provider is not enabled"}'))
      .toBe('Unsupported provider: provider is not enabled')
    expect(mapAuthError('Unsupported provider: provider is not enabled')).toContain('Google sign-in is not enabled')
    expect(namesFromUserMetadata({ given_name: 'Ana', family_name: 'Reyes' })).toEqual({
      firstName: 'Ana',
      lastName: 'Reyes',
    })
    expect(namesFromUserMetadata({ full_name: 'Ana Reyes' })).toEqual({
      firstName: 'Ana',
      lastName: 'Reyes',
    })
    expect(profileNamesWithSignInFallback(
      { firstName: '', lastName: '' },
      { full_name: 'Ana Reyes' },
    )).toEqual({
      firstName: 'Ana',
      lastName: 'Reyes',
    })
    expect(profileNamesWithSignInFallback(
      { firstName: 'Saved', lastName: 'Name' },
      { full_name: 'Ana Reyes' },
    )).toEqual({
      firstName: 'Saved',
      lastName: 'Name',
    })
    expect(needsPolicyAcceptance(null)).toBe(false)
    expect(needsPolicyAcceptance({ termsVersion: null, privacyPolicyVersion: 'JRY-PRIVACY-v1.0' })).toBe(true)
    expect(needsPolicyAcceptance({ termsVersion: 'JRY-TC-v1.0', privacyPolicyVersion: 'JRY-PRIVACY-v1.0' })).toBe(false)
    expect(authCallbackOtpType('recovery')).toBe('recovery')
    expect(authCallbackOtpType('unknown')).toBe('signup')
    expect(buildAuthConfirmUrl('http://localhost:3000', 'token-1', 'signup'))
      .toBe('http://localhost:3000/confirm?token_hash=token-1&type=signup')
    expect(buildAuthConfirmUrl('http://localhost:3000', 'token-2', 'recovery', '/reset-password'))
      .toBe('http://localhost:3000/confirm?token_hash=token-2&type=recovery&next=%2Freset-password')
    expect(buildAuthConfirmUrl(
      'http://localhost:3000',
      'token-3',
      'signup',
      '/rentals/new?product=starlink-mini&host=ab2cde',
    )).toBe('http://localhost:3000/confirm?token_hash=token-3&type=signup&next=%2Frentals%2Fnew%3Fproduct%3Dstarlink-mini%26host%3Dab2cde')
    expect(buildAuthConfirmUrl('http://localhost:3000', 'token-4', 'signup', 'https://evil.example'))
      .toBe('http://localhost:3000/confirm?token_hash=token-4&type=signup')
    expect(queryRedirectPath(['/c/ab2cde'])).toBe('/c/ab2cde')
    expect(queryRedirectPath('//evil.example')).toBeUndefined()
    expect(authPageLocation('/register', '/c/ab2cde')).toEqual({
      path: '/register',
      query: { redirect: '/c/ab2cde' },
    })
    expect(authPageLocation('/login', 'https://evil.example')).toEqual({ path: '/login' })
    expect(oauthConfirmUrl('https://jryrentals.vercel.app')).toMatch(/\/confirm$/)
    expect(extractAuthErrorMessage({
      data: { message: 'An account with this email already exists.' },
    })).toBe('An account with this email already exists.')
    expect(policiesFromUserMetadata({
      terms_version: 'JRY-TC-v1.0',
      privacy_policy_version: 'JRY-PRIVACY-v1.0',
      marketing_opt_in: 'true',
    })).toEqual({
      termsAccepted: true,
      privacyAcknowledged: true,
      marketingOptIn: true,
    })
    expect(mapAuthError('invalid flow state, no valid flow state found')).toContain('same browser')
    expect(mapAuthError('An account with this email already exists.')).toBe(
      'An account with this email already exists.',
    )
  })

  it('never includes the internal profile id in public payloads', () => {
    const profile = toPublicProfile({
      id: 99,
      uuid: '11111111-1111-1111-1111-111111111111',
      user_id: 'user-1',
      role: 'customer',
      first_name: 'Ana',
      last_name: 'Reyes',
      phone: null,
    }, 'ana@example.com', true)

    expect(profile).not.toHaveProperty('id')
    expect(profile).not.toHaveProperty('user_id')
    expect(profile.uuid).toBe('11111111-1111-1111-1111-111111111111')
    expect(profile.avatarChoice).toBeNull()
  })
})

describe('profiles RLS migration', () => {
  const sql = readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20260913170000_profiles_and_rls.sql'),
    'utf8',
  )

  it('enables and forces row level security', () => {
    expect(sql).toContain('enable row level security')
    expect(sql).toContain('force row level security')
  })

  it('prevents clients from changing role, user_id, or uuid', () => {
    expect(sql).toContain('role cannot be changed')
    expect(sql).toContain('grant update (first_name, last_name, phone, updated_at)')
    expect(sql).toContain('default \'customer\'')
  })

  it('creates ownership and admin read policies', () => {
    expect(sql).toContain('profiles_select_own')
    expect(sql).toContain('profiles_update_own')
    expect(sql).toContain('profiles_select_admin')
    expect(sql).toContain('user_id = auth.uid()')
  })
})
