import { isUsableSecret } from './env'

export const RESEND_SMTP_HOST = 'smtp.resend.com'
export const RESEND_SMTP_USER = 'resend'
export const RESEND_SMTP_PORT = 465

export const GMAIL_SMTP_HOST = 'smtp.gmail.com'
export const GMAIL_SMTP_PORT = 587

export type EmailSmtpProvider = 'resend' | 'gmail'
export type EmailSmtpProviderMode = EmailSmtpProvider | 'auto'

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
  provider: EmailSmtpProvider
}

/** Compact classic 16-character Gmail App Passwords; leave Resend `re_…` keys alone. */
function normalizeSmtpPass(rawPass: string) {
  const compactPass = rawPass.replace(/\s+/g, '')
  if (/^[a-z0-9]{16}$/i.test(compactPass)) {
    return compactPass
  }
  return rawPass
}

function normalizeProviderMode(value: unknown): EmailSmtpProviderMode {
  const next = String(value || 'auto').trim().toLowerCase()
  if (next === 'resend' || next === 'gmail' || next === 'auto') {
    return next
  }
  return 'auto'
}

function hostMatchesProvider(host: string, provider: EmailSmtpProvider) {
  const normalized = host.trim().toLowerCase()
  if (!normalized) {
    return true
  }
  if (provider === 'resend') {
    return normalized.includes('resend')
  }
  return normalized.includes('gmail') || !normalized.includes('resend')
}

/** Gmail SMTP only accepts From as the signed-in account (or an allowed alias). */
export function gmailSmtpFrom(from: string, gmailUser: string) {
  const user = gmailUser.trim()
  const configured = from.trim()
  if (!user) {
    return configured
  }
  if (configured.toLowerCase().includes(user.toLowerCase())) {
    return configured
  }
  return `JRY Rentals <${user}>`
}

export function resolveSmtpConfig(source: {
  host?: string | null
  port?: string | number | null
  user?: string | null
  pass?: string | null
  from?: string | null
  provider?: EmailSmtpProvider | null
}): SmtpConfig {
  const provider: EmailSmtpProvider = source.provider === 'gmail' ? 'gmail' : 'resend'
  const pass = normalizeSmtpPass(String(source.pass || '').trim())
  const from = String(source.from || '').trim()

  if (provider === 'gmail') {
    const user = String(source.user || '').trim()
    const host = String(source.host || GMAIL_SMTP_HOST).trim() || GMAIL_SMTP_HOST
    const port = Number(source.port || GMAIL_SMTP_PORT) || GMAIL_SMTP_PORT
    return {
      host,
      port,
      secure: port === 465,
      user,
      pass,
      from: gmailSmtpFrom(from, user),
      provider,
    }
  }

  const user = String(source.user || '').trim() || RESEND_SMTP_USER
  const host = String(source.host || RESEND_SMTP_HOST).trim() || RESEND_SMTP_HOST
  const port = Number(source.port || RESEND_SMTP_PORT) || RESEND_SMTP_PORT
  return {
    host,
    port,
    secure: port === 465,
    user,
    pass,
    from,
    provider,
  }
}

export function isSmtpConfigured(config: Pick<SmtpConfig, 'user' | 'pass' | 'from'>) {
  return isUsableSecret(config.user) && isUsableSecret(config.pass) && isUsableSecret(config.from)
}

export function smtpProviderLabel(provider: EmailSmtpProvider) {
  return provider === 'gmail' ? 'Gmail SMTP' : 'Resend SMTP'
}

function smtpCandidatesFromRuntime(config: {
  emailProvider?: unknown
  smtpHost?: unknown
  smtpPort?: unknown
  smtpUser?: unknown
  smtpPass?: unknown
  smtpFrom?: unknown
  resendApiKey?: unknown
}) {
  const mode = normalizeProviderMode(config.emailProvider || process.env.EMAIL_PROVIDER || process.env.NUXT_EMAIL_PROVIDER)
  const from = String(config.smtpFrom || process.env.SMTP_FROM || process.env.NUXT_SMTP_FROM || '').trim()
  const explicitHost = String(config.smtpHost || process.env.SMTP_HOST || process.env.NUXT_SMTP_HOST || '').trim()
  const explicitPortRaw = config.smtpPort || process.env.SMTP_PORT || process.env.NUXT_SMTP_PORT || ''
  const explicitPort = String(explicitPortRaw).trim()
  const explicitUser = String(config.smtpUser || process.env.SMTP_USER || process.env.NUXT_SMTP_USER || '').trim()
  const smtpPass = String(config.smtpPass || process.env.SMTP_PASS || process.env.NUXT_SMTP_PASS || '').trim()
  const resendKey = String(
    config.resendApiKey
    || process.env.RESEND_API_KEY
    || process.env.NUXT_RESEND_API_KEY
    || '',
  ).trim()

  const resendPass = resendKey || (explicitUser === RESEND_SMTP_USER || !explicitUser ? smtpPass : '')
  const gmailUser = explicitUser === RESEND_SMTP_USER ? '' : explicitUser
  const resendHost = hostMatchesProvider(explicitHost, 'resend') ? (explicitHost || RESEND_SMTP_HOST) : RESEND_SMTP_HOST
  const gmailHost = hostMatchesProvider(explicitHost, 'gmail') ? (explicitHost || GMAIL_SMTP_HOST) : GMAIL_SMTP_HOST
  const resendPort = hostMatchesProvider(explicitHost, 'resend') && explicitPort
    ? explicitPort
    : RESEND_SMTP_PORT
  const gmailPort = hostMatchesProvider(explicitHost, 'gmail') && explicitPort
    ? explicitPort
    : GMAIL_SMTP_PORT

  const resend = resolveSmtpConfig({
    provider: 'resend',
    host: resendHost,
    port: resendPort,
    user: explicitUser === RESEND_SMTP_USER || !explicitUser ? (explicitUser || RESEND_SMTP_USER) : RESEND_SMTP_USER,
    pass: resendPass,
    from,
  })
  const gmail = resolveSmtpConfig({
    provider: 'gmail',
    host: gmailHost,
    port: gmailPort,
    user: gmailUser,
    pass: smtpPass,
    from,
  })

  return {
    mode,
    resend,
    gmail,
    resendReady: isSmtpConfigured(resend),
    gmailReady: isSmtpConfigured(gmail),
    resendKey,
    explicitHost,
  }
}

/**
 * Ordered delivery chain. When Resend and Gmail are both configured, Resend is tried first
 * and Gmail is the failover (unless `EMAIL_PROVIDER=gmail`).
 */
export function listSmtpDeliveryConfigsFromRuntime(config: {
  emailProvider?: unknown
  smtpHost?: unknown
  smtpPort?: unknown
  smtpUser?: unknown
  smtpPass?: unknown
  smtpFrom?: unknown
  resendApiKey?: unknown
}): SmtpConfig[] {
  const { mode, resend, gmail, resendReady, gmailReady, resendKey, explicitHost } = smtpCandidatesFromRuntime(config)

  if (mode === 'gmail') {
    return gmailReady ? [gmail] : []
  }

  const chain: SmtpConfig[] = []
  if (resendReady) {
    chain.push(resend)
  }
  if (gmailReady) {
    chain.push(gmail)
  }
  if (chain.length) {
    return chain
  }

  if (mode === 'resend' || isUsableSecret(resendKey) || explicitHost.toLowerCase().includes('resend')) {
    return [resend]
  }
  return [gmail]
}

/**
 * Primary SMTP config for health / readiness (first entry in the delivery chain).
 */
export function resolveSmtpConfigFromRuntime(config: {
  emailProvider?: unknown
  smtpHost?: unknown
  smtpPort?: unknown
  smtpUser?: unknown
  smtpPass?: unknown
  smtpFrom?: unknown
  resendApiKey?: unknown
}) {
  const chain = listSmtpDeliveryConfigsFromRuntime(config)
  return chain[0] ?? resolveSmtpConfig({ provider: 'gmail', from: '' })
}
