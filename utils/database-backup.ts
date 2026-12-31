/** Public tables dumped for the weekly SQL backup, parents before children. */
export const DATABASE_BACKUP_TABLES = [
  'profiles',
  'referral_wallets',
  'product_categories',
  'products',
  'product_images',
  'product_daily_sales',
  'product_price_history',
  'addons',
  'addon_bindings',
  'product_addon_links',
  'equipment_assets',
  'product_blocked_dates',
  'waiver_versions',
  'payment_methods',
  'vouchers',
  'customer_referrals',
  'faqs',
  'social_links',
  'social_ads',
  'device_lookup_ads',
  'landing_popup_ads',
  'landing_popup_ad_images',
  'promo_qr_codes',
  'settings',
  'business_profiles',
  'site_maintenance',
  'maintenance_images',
  'rental_requests',
  'commissioner_device_borrows',
  'referral_wallet_entries',
  'rental_items',
  'rental_addon_items',
  'rental_asset_assignments',
  'rental_status_history',
  'rental_extensions',
  'rental_late_fees',
  'rental_waiver_invites',
  'rental_identity_verifications',
  'waiver_acceptances',
  'rental_feedback_requests',
  'voucher_redemptions',
  'payment_transactions',
  'receipts',
  'expenses',
  'recurring_expenses',
  'expense_occurrences',
  'notifications',
  'email_logs',
  'audit_logs',
  'site_visits',
  'promo_qr_visits',
  'promo_qr_draws',
  'social_giveaway_wins',
  'social_giveaway_attempts',
] as const

export const DATABASE_BACKUP_SETTING = 'database_backup'
export const DATABASE_BACKUP_DAYS = 7
export const DATABASE_BACKUP_MAX_BYTES = 20 * 1024 * 1024

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/

export function databaseBackupFilename(asOf: string) {
  return `jry-rentals-backup-${asOf}.sql`
}

export function sqlIdentifier(name: string) {
  if (!IDENTIFIER.test(name)) {
    throw new Error('Backup column names must be plain identifiers.')
  }
  return name
}

export function sqlLiteral(value: unknown): string {
  if (value === null || value === undefined) {
    return 'NULL'
  }
  if (typeof value === 'boolean') {
    return value ? 'TRUE' : 'FALSE'
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL'
  }
  if (typeof value === 'bigint') {
    return value.toString()
  }
  if (value instanceof Date) {
    return `'${value.toISOString().replace(/'/g, '\'\'')}'`
  }
  if (Array.isArray(value) || (typeof value === 'object')) {
    return `'${JSON.stringify(value).replace(/'/g, '\'\'')}'::jsonb`
  }
  return `'${String(value).replace(/'/g, '\'\'')}'`
}

export function sqlInsert(table: string, row: Record<string, unknown>) {
  const columns = Object.keys(row).sort()
  if (!columns.length) {
    return ''
  }
  const names = columns.map(sqlIdentifier).join(', ')
  const values = columns.map(column => sqlLiteral(row[column])).join(', ')
  return `INSERT INTO public.${sqlIdentifier(table)} (${names}) VALUES (${values});`
}

export function buildDatabaseBackupSql(input: {
  asOf: string
  generatedAt: string
  tables: Array<{ name: string, rows: Array<Record<string, unknown>>, skipped?: boolean }>
  authUsers?: Array<{ id: string, email: string | null }>
}) {
  const lines = [
    '-- JRY Rentals database backup',
    `-- Generated at ${input.generatedAt}`,
    `-- Asia/Manila date ${input.asOf}`,
    '-- This file contains customer records. Keep it private.',
    '-- Schema is not included. Apply supabase/migrations before restoring data.',
    '-- Storage files and Auth passwords are not included.',
    '-- Restore onto an empty database after the migrations, or clear the tables first.',
    '',
    'BEGIN;',
    '',
  ]

  for (const table of input.tables) {
    lines.push(`-- ${table.name}: ${table.skipped ? 'not on this database' : `${table.rows.length} row(s)`}`)
    if (!table.skipped) {
      for (const row of table.rows) {
        const statement = sqlInsert(table.name, row)
        if (statement) {
          lines.push(statement)
        }
      }
      if (table.rows.some(row => row.id !== undefined && row.id !== null)) {
        lines.push(
          `SELECT setval(pg_get_serial_sequence('public.${sqlIdentifier(table.name)}', 'id'), COALESCE((SELECT MAX(id) FROM public.${sqlIdentifier(table.name)}), 1), true);`,
        )
      }
    }
    lines.push('')
  }

  if (input.authUsers?.length) {
    lines.push('-- Auth users (id and email only; passwords are not exported)')
    for (const user of input.authUsers) {
      lines.push(`-- ${user.id} ${user.email || ''}`)
    }
    lines.push('')
  }

  lines.push('COMMIT;', '')
  return lines.join('\n')
}
