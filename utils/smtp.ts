import { isUsableSecret } from './env'

export const RESEND_SMTP_HOST = 'smtp.resend.com'
export const RESEND_SMTP_USER = 'resend'
export const RESEND_SMTP_PORT = 465

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
}

/** Compact classic 16-character Gmail App Passwords; leave Resend `re_…` keys alone. */
function normalizeSmtpPass(rawPass: string) {
  const compactPass = rawPass.replace(/\s+/g, '')
  if (/^[a-z0-9]{16}$/i.test(compactPass)) {
    return compactPass
  }
  return rawPass
}

export function resolveSmtpConfig(source: {
  host?: string | null
  port?: string | number | null
  user?: string | null
  pass?: string | null
  from?: string | null
}): SmtpConfig {
  const pass = normalizeSmtpPass(String(source.pass || '').trim())
  const user = String(source.user || '').trim() || RESEND_SMTP_USER
  const host = String(source.host || RESEND_SMTP_HOST).trim() || RESEND_SMTP_HOST
  const port = Number(source.port || RESEND_SMTP_PORT) || RESEND_SMTP_PORT
  const from = String(source.from || '').trim()

  return {
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from,
  }
}

export function isSmtpConfigured(config: Pick<SmtpConfig, 'user' | 'pass' | 'from'>) {
  return isUsableSecret(config.user) && isUsableSecret(config.pass) && isUsableSecret(config.from)
}

/** Reads Nuxt runtimeConfig + env, preferring `RESEND_API_KEY` for the SMTP password. */
export function resolveSmtpConfigFromRuntime(config: {
  smtpHost?: unknown
  smtpPort?: unknown
  smtpUser?: unknown
  smtpPass?: unknown
  smtpFrom?: unknown
  resendApiKey?: unknown
}) {
  const pass = String(
    config.smtpPass
    || process.env.SMTP_PASS
    || process.env.NUXT_SMTP_PASS
    || config.resendApiKey
    || process.env.RESEND_API_KEY
    || process.env.NUXT_RESEND_API_KEY
    || '',
  )

  return resolveSmtpConfig({
    host: String(config.smtpHost || process.env.SMTP_HOST || process.env.NUXT_SMTP_HOST || RESEND_SMTP_HOST),
    port: config.smtpPort || process.env.SMTP_PORT || process.env.NUXT_SMTP_PORT || RESEND_SMTP_PORT,
    user: String(config.smtpUser || process.env.SMTP_USER || process.env.NUXT_SMTP_USER || RESEND_SMTP_USER),
    pass,
    from: String(config.smtpFrom || process.env.SMTP_FROM || process.env.NUXT_SMTP_FROM || ''),
  })
}
