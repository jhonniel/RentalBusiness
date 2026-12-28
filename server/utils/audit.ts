import type { SupabaseClient } from '@supabase/supabase-js'
import type { H3Event } from 'h3'
import type { Database, Json } from '../../types/database.types'
import { insertAuditLog } from '../repositories/audit.repository'
import { logger } from './logger'
import { requestPublicIp } from './public-ip'
import { getSupabaseAdminClient } from './supabase'

export async function recordAudit(
  event: H3Event,
  client: SupabaseClient<Database>,
  input: {
    action: string
    entity: string
    entityId: string
    previous?: Json
    next?: Json
  },
) {
  const ip = requestPublicIp(event)
  let written: boolean
  try {
    const admin = getSupabaseAdminClient()
    const context = event.context as { authProfileId?: number | null }
    written = await insertAuditLog(admin, {
      actor_id: client === admin ? null : context.authProfileId ?? null,
      action: input.action,
      entity: input.entity,
      entity_id: input.entityId,
      previous_value: input.previous ?? null,
      new_value: input.next ?? null,
      ip_address: ip ?? null,
      metadata: {},
    })
  }
  catch {
    written = false
  }

  if (!written) {
    logger.warn('Audit log was not written', {
      action: input.action,
      entity: input.entity,
    })
  }
}
