import { describe, expect, it } from 'vitest'
import { isSmtpConfigured, resolveSmtpConfig, RESEND_SMTP_HOST, RESEND_SMTP_USER } from '../../utils/smtp'

describe('resolveSmtpConfig', () => {
  it('defaults to Resend SMTP on 465', () => {
    const config = resolveSmtpConfig({
      pass: 're_test_key',
      from: 'JRY Rentals <noreply@example.com>',
    })

    expect(config.host).toBe(RESEND_SMTP_HOST)
    expect(config.port).toBe(465)
    expect(config.secure).toBe(true)
    expect(config.user).toBe(RESEND_SMTP_USER)
    expect(config.from).toBe('JRY Rentals <noreply@example.com>')
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('uses STARTTLS when port is 587', () => {
    const config = resolveSmtpConfig({
      user: 'resend',
      pass: 're_test_key',
      port: 587,
      from: 'JRY Rentals <noreply@example.com>',
    })

    expect(config.secure).toBe(false)
    expect(isSmtpConfigured(config)).toBe(true)
  })

  it('rejects missing credentials', () => {
    expect(isSmtpConfigured(resolveSmtpConfig({}))).toBe(false)
    expect(isSmtpConfigured(resolveSmtpConfig({ user: 'placeholder', pass: 'secret', from: 'a@b.com' }))).toBe(false)
  })
})
