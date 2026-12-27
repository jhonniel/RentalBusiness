import { describe, expect, it } from 'vitest'
import {
  DATABASE_BACKUP_TABLES,
  buildDatabaseBackupSql,
  databaseBackupFilename,
  sqlInsert,
  sqlLiteral,
} from '../../utils/database-backup'
import { isDatabaseBackupDue } from '../../utils/cron'
import { databaseBackupEmail } from '../../utils/email-templates'

describe('weekly database backup', () => {
  it('escapes SQL values and writes insert statements', () => {
    expect(sqlLiteral('O\'Reilly')).toBe('\'O\'\'Reilly\'')
    expect(sqlLiteral(null)).toBe('NULL')
    expect(sqlLiteral(true)).toBe('TRUE')
    expect(sqlLiteral({ note: 'it\'s' })).toBe('\'{"note":"it\'\'s"}\'::jsonb')
    expect(sqlInsert('products', { name: 'Starlink Mini', daily_price: 1000 })).toBe(
      'INSERT INTO public.products (daily_price, name) VALUES (1000, \'Starlink Mini\');',
    )
  })

  it('builds a private SQL backup file for the shop date', () => {
    expect(databaseBackupFilename('2026-12-24')).toBe('jry-rentals-backup-2026-12-24.sql')
    const sql = buildDatabaseBackupSql({
      asOf: '2026-12-24',
      generatedAt: '2026-12-23T16:00:00.000Z',
      tables: [{
        name: 'products',
        rows: [{ id: 1, name: 'Starlink Mini' }],
      }],
      authUsers: [{ id: 'user-1', email: 'shop@example.com' }],
    })
    expect(sql).toContain('INSERT INTO public.products (id, name) VALUES (1, \'Starlink Mini\');')
    expect(sql).toContain('Keep it private')
    expect(sql).toContain('-- user-1 shop@example.com')
    expect(sql).toContain('COMMIT;')
  })

  it('sends the backup once a week', () => {
    expect(isDatabaseBackupDue('2026-12-24')).toBe(true)
    expect(isDatabaseBackupDue('2026-12-24', '2026-12-24')).toBe(false)
    expect(isDatabaseBackupDue('2026-12-30', '2026-12-24')).toBe(false)
    expect(isDatabaseBackupDue('2026-12-31', '2026-12-24')).toBe(true)
  })

  it('emails the SQL file name without putting dump rows in the message', () => {
    const message = databaseBackupEmail({
      asOf: '2026-12-24',
      filename: 'jry-rentals-backup-2026-12-24.sql',
      tableCount: 12,
      rowCount: 40,
    })
    expect(message.subject).toContain('weekly database backup 2026-12-24')
    expect(message.html).toContain('jry-rentals-backup-2026-12-24.sql')
    expect(message.html).not.toContain('INSERT INTO')
  })

  it('includes add-on pair bindings after the add-on catalog', () => {
    expect(DATABASE_BACKUP_TABLES.indexOf('addon_bindings')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('addons'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('product_addon_links')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('addon_bindings'),
    )
  })

  it('dumps customer referrals after vouchers', () => {
    expect(DATABASE_BACKUP_TABLES.indexOf('customer_referrals')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('vouchers'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('customer_referrals')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('profiles'),
    )
  })

  it('dumps referral wallets after profiles and ledger rows after rentals', () => {
    expect(DATABASE_BACKUP_TABLES.indexOf('referral_wallets')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('profiles'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('referral_wallet_entries')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('referral_wallets'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('referral_wallet_entries')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('customer_referrals'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('landing_popup_ad_images')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('landing_popup_ads'),
    )
    expect(DATABASE_BACKUP_TABLES.indexOf('referral_wallet_entries')).toBeGreaterThan(
      DATABASE_BACKUP_TABLES.indexOf('rental_requests'),
    )
  })
})
