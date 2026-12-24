import type { SupabaseClient } from '@supabase/supabase-js'
import { AppError, ERROR_CODES } from '../utils/errors'

const PAGE_SIZE = 1000

function isMissingTable(error: { code?: string, message?: string } | null) {
  const message = error?.message || ''
  return error?.code === 'PGRST205'
    || error?.code === '42P01'
    || /could not find the table|does not exist|schema cache/i.test(message)
}

async function listOrderedPage(
  client: SupabaseClient,
  table: string,
  from: number,
  to: number,
  orderBy: 'id' | 'uuid' | 'key' | null,
) {
  let query = client.from(table).select('*').range(from, to)
  if (orderBy) {
    query = query.order(orderBy, { ascending: true })
  }
  return query
}

export async function listBackupTableRows(client: SupabaseClient, table: string) {
  const rows: Array<Record<string, unknown>> = []
  let orderBy: 'id' | 'uuid' | 'key' | null = 'id'
  let offset = 0

  for (;;) {
    let { data, error } = await listOrderedPage(client, table, offset, offset + PAGE_SIZE - 1, orderBy)

    if (error && orderBy === 'id' && /column .*id.* does not exist|Could not find.*['.]id/i.test(error.message || '')) {
      orderBy = 'uuid'
      ;({ data, error } = await listOrderedPage(client, table, offset, offset + PAGE_SIZE - 1, orderBy))
    }

    if (error && orderBy === 'uuid' && /column .*uuid.* does not exist|Could not find.*uuid/i.test(error.message || '')) {
      orderBy = 'key'
      ;({ data, error } = await listOrderedPage(client, table, offset, offset + PAGE_SIZE - 1, orderBy))
    }

    if (error && orderBy === 'key' && /column .*key.* does not exist|Could not find.*key/i.test(error.message || '')) {
      orderBy = null
      ;({ data, error } = await listOrderedPage(client, table, offset, offset + PAGE_SIZE - 1, orderBy))
    }

    if (error) {
      if (isMissingTable(error)) {
        return { skipped: true as const, rows: [] as Array<Record<string, unknown>> }
      }
      throw new AppError('We could not read the database for the backup.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
    }

    const page = (data ?? []) as Array<Record<string, unknown>>
    rows.push(...page)
    if (page.length < PAGE_SIZE) {
      return { skipped: false as const, rows }
    }
    offset += PAGE_SIZE
  }
}

export async function listBackupAuthUsers(client: SupabaseClient) {
  const users: Array<{ id: string, email: string | null }> = []
  let page = 1

  for (;;) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 200 })
    if (error) {
      throw new AppError('We could not read Auth users for the backup.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
    }
    const batch = data.users ?? []
    for (const user of batch) {
      users.push({ id: user.id, email: user.email ?? null })
    }
    if (batch.length < 200) {
      return users
    }
    page += 1
  }
}
