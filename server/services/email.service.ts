import nodemailer from 'nodemailer'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { EmailTemplate } from '../../utils/email'
import { emailPayloadHash } from '../utils/email-hash'
import {
  isSmtpConfigured,
  listSmtpDeliveryConfigsFromRuntime,
  smtpProviderLabel,
  type SmtpConfig,
} from '../../utils/smtp'
import { logger } from '../utils/logger'
import {
  findEmailLogByHash,
  insertEmailLog,
  updateEmailLog,
} from '../repositories/email.repository'

type Client = SupabaseClient<Database>

export interface EmailAttachment {
  filename: string
  content: Buffer
  contentType: string
}

interface SendEmailInput {
  to: string
  template: EmailTemplate
  entityKey: string
  subject: string
  html: string
  attachments?: EmailAttachment[]
}

async function deliverWithSmtp(
  smtp: SmtpConfig,
  input: { to: string, subject: string, html: string, attachments?: EmailAttachment[] },
) {
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass,
    },
  })

  const info = await transporter.sendMail({
    from: smtp.from,
    to: input.to,
    subject: input.subject,
    html: input.html,
    attachments: input.attachments?.map(file => ({
      filename: file.filename,
      content: file.content,
      contentType: file.contentType,
    })),
  })

  const providerId = String(info.messageId || '').trim()
  if (!providerId) {
    throw new Error(`${smtpProviderLabel(smtp.provider)} accepted the message without a provider id.`)
  }

  return providerId
}

/** Try Resend first when configured, then Gmail if Resend fails. */
async function deliverSmtp(input: {
  to: string
  subject: string
  html: string
  attachments?: EmailAttachment[]
}) {
  const chain = listSmtpDeliveryConfigsFromRuntime(useRuntimeConfig()).filter(isSmtpConfigured)
  if (!chain.length) {
    throw new Error('Email SMTP is not configured (Resend or Gmail).')
  }

  let lastError: unknown
  for (const [index, smtp] of chain.entries()) {
    try {
      const providerId = await deliverWithSmtp(smtp, input)
      if (index > 0) {
        logger.warn('Email sent after SMTP failover', {
          provider: smtp.provider,
          attempted: chain.map(item => item.provider),
        })
      }
      return { providerId, provider: smtp.provider }
    }
    catch (error) {
      lastError = error
      const hasFallback = index < chain.length - 1
      logger.warn(hasFallback ? 'SMTP provider failed; trying fallback' : 'SMTP provider failed', {
        provider: smtp.provider,
        errorName: error instanceof Error ? error.name : 'UnknownError',
        message: error instanceof Error ? error.message : undefined,
      })
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Email SMTP delivery failed.')
}

export async function sendTemplatedEmail(client: Client, input: SendEmailInput) {
  const payloadHash = emailPayloadHash(input.template, input.entityKey)
  const existing = await findEmailLogByHash(client, input.template, payloadHash)
  if (existing?.status === 'sent') {
    return existing
  }

  const log = existing ?? await insertEmailLog(client, {
    to_email: input.to,
    template: input.template,
    status: 'queued',
    payload_hash: payloadHash,
  })

  if (!log) {
    return findEmailLogByHash(client, input.template, payloadHash)
  }

  try {
    const { providerId, provider } = await deliverSmtp({
      to: input.to,
      subject: input.subject,
      html: input.html,
      attachments: input.attachments,
    })
    await updateEmailLog(client, log.uuid, {
      status: 'sent',
      provider_id: providerId,
      sent_at: new Date().toISOString(),
    })
    logger.info('Email sent', {
      template: input.template,
      provider,
      attachments: input.attachments?.length ?? 0,
    })
    return { uuid: log.uuid, status: 'sent' as const }
  }
  catch (error) {
    await updateEmailLog(client, log.uuid, { status: 'failed' })
    logger.warn('Email was not sent', {
      template: input.template,
      errorName: error instanceof Error ? error.name : 'UnknownError',
      message: error instanceof Error ? error.message : undefined,
    })
    return { uuid: log.uuid, status: 'failed' as const }
  }
}
