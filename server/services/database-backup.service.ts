import type { SupabaseClient } from '@supabase/supabase-js'
import { BUSINESS_EMAIL } from '../../utils/constants'
import {
  DATABASE_BACKUP_MAX_BYTES,
  DATABASE_BACKUP_SETTING,
  DATABASE_BACKUP_TABLES,
  buildDatabaseBackupSql,
  databaseBackupFilename,
} from '../../utils/database-backup'
import { calendarDateInZone } from '../../utils/datetime'
import { EMAIL_TEMPLATES } from '../../utils/email'
import { databaseBackupEmail } from '../../utils/email-templates'
import { isDatabaseBackupDue } from '../../utils/cron'
import { AppError, ERROR_CODES } from '../utils/errors'
import { logger } from '../utils/logger'
import { getSupabaseAdminClient } from '../utils/supabase'
import { listBackupAuthUsers, listBackupTableRows } from '../repositories/database-backup.repository'
import { findSettingByKey, upsertSetting } from '../repositories/setting.repository'
import { sendTemplatedEmail } from './email.service'

function lastBackupOn(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }
  const lastSentOn = (value as { lastSentOn?: unknown }).lastSentOn
  return typeof lastSentOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastSentOn)
    ? lastSentOn
    : null
}

export async function sendWeeklyDatabaseBackup(today = calendarDateInZone()) {
  const client = getSupabaseAdminClient() as unknown as SupabaseClient
  const setting = await findSettingByKey(getSupabaseAdminClient(), DATABASE_BACKUP_SETTING)
  const lastSentOn = lastBackupOn(setting?.value)

  if (!isDatabaseBackupDue(today, lastSentOn)) {
    logger.info('Weekly database backup skipped', { asOf: today, lastSentOn })
    return { job: 'database-backup', asOf: today, sent: false, skipped: 1, lastSentOn }
  }

  const tables = []
  let rowCount = 0
  for (const name of DATABASE_BACKUP_TABLES) {
    const result = await listBackupTableRows(client, name)
    tables.push({ name, rows: result.rows, skipped: result.skipped })
    rowCount += result.rows.length
  }

  let authUsers: Array<{ id: string, email: string | null }> = []
  try {
    authUsers = await listBackupAuthUsers(client)
  }
  catch (error) {
    logger.warn('Weekly database backup skipped Auth users', {
      errorName: error instanceof Error ? error.name : 'UnknownError',
    })
  }

  const filename = databaseBackupFilename(today)
  const sql = buildDatabaseBackupSql({
    asOf: today,
    generatedAt: new Date().toISOString(),
    tables,
    authUsers,
  })
  const content = Buffer.from(sql, 'utf8')
  if (content.byteLength > DATABASE_BACKUP_MAX_BYTES) {
    throw new AppError('The database backup is too large to email.', 500, ERROR_CODES.INTERNAL_ERROR)
  }

  const dumpedTables = tables.filter(table => !table.skipped).length
  const message = databaseBackupEmail({
    asOf: today,
    filename,
    tableCount: dumpedTables,
    rowCount,
  })
  const sent = await sendTemplatedEmail(getSupabaseAdminClient(), {
    to: BUSINESS_EMAIL,
    template: EMAIL_TEMPLATES.DATABASE_BACKUP,
    entityKey: today,
    subject: message.subject,
    html: message.html,
    attachments: [{
      filename,
      content,
      contentType: 'application/sql',
    }],
  })

  if (sent?.status !== 'sent') {
    throw new AppError('The database backup email was not sent.', 500, ERROR_CODES.INTERNAL_ERROR)
  }

  await upsertSetting(getSupabaseAdminClient(), DATABASE_BACKUP_SETTING, { lastSentOn: today })
  logger.info('Weekly database backup sent', {
    asOf: today,
    tables: dumpedTables,
    rows: rowCount,
    bytes: content.byteLength,
  })
  return {
    job: 'database-backup',
    asOf: today,
    sent: true,
    skipped: 0,
    lastSentOn: today,
    tables: dumpedTables,
    rows: rowCount,
    bytes: content.byteLength,
  }
}
