import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import { customerNotificationHref, notificationDedupeKey } from '../../utils/notification'
import { findNotificationByDedupe, insertNotification, listNotifications, markNotificationRead } from '../repositories/notification.repository'

type Client = SupabaseClient<Database>

export function toPublicNotification(row: {
  uuid: string
  type: string
  title: string
  body: string
  read_at: string | null
  created_at: string
  metadata?: Json | null
}) {
  return {
    uuid: row.uuid,
    type: row.type,
    title: row.title,
    body: row.body,
    href: customerNotificationHref(row.metadata),
    readAt: row.read_at,
    createdAt: row.created_at,
  }
}

export async function notifyCustomer(
  client: Client,
  input: {
    recipientId: number
    type: string
    title: string
    body: string
    rentalUuid?: string | null
    rentalCode?: string | null
    dedupeKey?: string | null
  },
) {
  const dedupeKey = input.dedupeKey || notificationDedupeKey([input.type, input.rentalUuid])
  if (dedupeKey) {
    const existing = await findNotificationByDedupe(client, input.recipientId, dedupeKey)
    if (existing) {
      return existing
    }
  }

  await insertNotification(client, {
    recipient_id: input.recipientId,
    type: input.type,
    title: input.title,
    body: input.body,
    metadata: {
      rentalUuid: input.rentalUuid || null,
      rentalCode: input.rentalCode || null,
      dedupeKey,
    },
  })
}

export async function listOwnNotifications(client: Client, query: { page: number, pageSize: number }) {
  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listNotifications(client, from, from + query.pageSize - 1)
  return {
    items: rows.map(toPublicNotification),
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function readOwnNotification(client: Client, uuid: string) {
  const row = await markNotificationRead(client, uuid)
  return toPublicNotification(row)
}
