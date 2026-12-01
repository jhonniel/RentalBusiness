import { isUsableSecret } from '../../utils/env'
import { logger } from '../utils/logger'

export default defineNitroPlugin(() => {
  if (process.env.NODE_ENV !== 'production') {
    return
  }

  const config = useRuntimeConfig()
  const smtpFrom = config.smtpFrom || process.env.SMTP_FROM || process.env.NUXT_SMTP_FROM
  const resendKey = config.resendApiKey || process.env.RESEND_API_KEY || process.env.NUXT_RESEND_API_KEY
  const smtpUser = config.smtpUser || process.env.SMTP_USER || process.env.NUXT_SMTP_USER
  const smtpPass = config.smtpPass || process.env.SMTP_PASS || process.env.NUXT_SMTP_PASS
  const emailReady = isUsableSecret(String(smtpFrom || ''))
    && (
      isUsableSecret(String(resendKey || ''))
      || (isUsableSecret(String(smtpUser || '')) && isUsableSecret(String(smtpPass || '')))
    )

  const missing = [
    ['SUPABASE_SERVICE_ROLE_KEY', config.supabaseServiceRoleKey || process.env.SUPABASE_SERVICE_ROLE_KEY],
    ['CRON_SECRET', config.cronSecret || process.env.CRON_SECRET],
    ['PAYMENT_WEBHOOK_SECRET', config.paymentWebhookSecret || process.env.PAYMENT_WEBHOOK_SECRET],
    ...(!emailReady
      ? [['EMAIL (RESEND_API_KEY or Gmail SMTP_USER/SMTP_PASS + SMTP_FROM)', '']] as const
      : []),
  ]
    .filter(([, value]) => !isUsableSecret(String(value || '')))
    .map(([name]) => name)

  if (missing.length) {
    logger.warn('Production is missing required server secrets.', {
      missing,
    })
  }
})
