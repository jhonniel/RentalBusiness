import { afterEach, describe, expect, it } from 'vitest'
import {
  GMAIL_SMTP_HOST,
  gmailSmtpFrom,
  isSmtpConfigured,
  listSmtpDeliveryConfigsFromRuntime,
  resolveSmtpConfig,
  resolveSmtpConfigFromRuntime,
  RESEND_SMTP_HOST,
  RESEND_SMTP_USER,
} from '../../utils/smtp'

const envKeys = [
  'EMAIL_PROVIDER',
  'NUXT_EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'NUXT_RESEND_API_KEY',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'NUXT_SMTP_HOST',
  'NUXT_SMTP_PORT',
  'NUXT_SMTP_USER',
  'NUXT_SMTP_PASS',
  'NUXT_SMTP_FROM',
] as const

const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]))

afterEach(() => {
  for (const key of envKeys) {
    const value = originalEnv[key]
    if (value === undefined) {
      delete process.env[key]
    }
    else {
      process.env[key] = value
    }
  }
})

describe('resolveSmtpConfig', () => {
  it('defaults to Resend SMTP on 465', () => {
    const config = resolveSmtpConfig({
      pass: 're_test_key',
      from: 'JRY Rentals <noreply@example.com>',
    })

    expect(config.provider).toBe('resend')
    expect(config.host).toBe(RESEND_SMTP_HOST)
    expect(config.port).toBe(465)
    expect(config.secure).toBe(true)
    expect(config.user).toBe(RESEND_SMTP_USER)
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('supports Gmail on 587', () => {
    const config = resolveSmtpConfig({
      provider: 'gmail',
      user: 'hello@gmail.com',
      pass: 'app-password-value',
      from: 'JRY Rentals <hello@gmail.com>',
    })

    expect(config.provider).toBe('gmail')
    expect(config.host).toBe(GMAIL_SMTP_HOST)
    expect(config.port).toBe(587)
    expect(config.secure).toBe(false)
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('rejects missing credentials', () => {
    expect(isSmtpConfigured(resolveSmtpConfig({}))).toBe(false)
    expect(isSmtpConfigured(resolveSmtpConfig({ user: 'placeholder', pass: 'secret', from: 'a@b.com' }))).toBe(false)
  })
})

describe('resolveSmtpConfigFromRuntime', () => {
  it('prefers Resend in auto mode when both providers are configured', () => {
    for (const key of envKeys) {
      delete process.env[key]
    }

    const config = resolveSmtpConfigFromRuntime({
      emailProvider: 'auto',
      resendApiKey: 're_live_key',
      smtpUser: 'hello@gmail.com',
      smtpPass: 'abcd efgh ijkl mnop',
      smtpFrom: 'JRY Rentals <hello@example.com>',
      smtpHost: 'smtp.gmail.com',
    })

    expect(config.provider).toBe('resend')
    expect(config.host).toBe(RESEND_SMTP_HOST)
    expect(config.pass).toBe('re_live_key')
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('falls back to Gmail in auto mode when Resend is missing', () => {
    for (const key of envKeys) {
      delete process.env[key]
    }

    const config = resolveSmtpConfigFromRuntime({
      emailProvider: 'auto',
      smtpUser: 'hello@gmail.com',
      smtpPass: 'abcd efgh ijkl mnop',
      smtpFrom: 'JRY Rentals <hello@gmail.com>',
    })

    expect(config.provider).toBe('gmail')
    expect(config.host).toBe(GMAIL_SMTP_HOST)
    expect(config.pass).toBe('abcdefghijklmnop')
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('forces Gmail when EMAIL_PROVIDER=gmail', () => {
    for (const key of envKeys) {
      delete process.env[key]
    }

    const config = resolveSmtpConfigFromRuntime({
      emailProvider: 'gmail',
      resendApiKey: 're_live_key',
      smtpUser: 'hello@gmail.com',
      smtpPass: 'app-password-value',
      smtpFrom: 'JRY Rentals <hello@gmail.com>',
    })

    expect(config.provider).toBe('gmail')
    expect(config.user).toBe('hello@gmail.com')
  })

  it('lists Resend then Gmail for send failover when both are ready', () => {
    for (const key of envKeys) {
      delete process.env[key]
    }

    const chain = listSmtpDeliveryConfigsFromRuntime({
      emailProvider: 'auto',
      resendApiKey: 're_live_key',
      smtpUser: 'hello@gmail.com',
      smtpPass: 'app-password-value',
      smtpFrom: 'JRY Rentals <noreply@example.com>',
    })

    expect(chain.map(item => item.provider)).toEqual(['resend', 'gmail'])
    expect(chain[1]?.from).toBe('JRY Rentals <hello@gmail.com>')
  })

  it('rewrites Gmail From to the authenticated mailbox', () => {
    expect(gmailSmtpFrom('JRY Rentals <noreply@example.com>', 'hello@gmail.com'))
      .toBe('JRY Rentals <hello@gmail.com>')
    expect(gmailSmtpFrom('Shop <hello@gmail.com>', 'hello@gmail.com'))
      .toBe('Shop <hello@gmail.com>')
  })
})
