import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { AdminCommission, AdminCommissionerSummary, AdminCommissionsResponse } from '../../types/commission'
import { buildCommissionerRankings, canCollectCommission, isCommissionEarned, summarizeCommissions } from '../../utils/commission'
import { promoQrPath } from '../../utils/promo-qr'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { countLinkedCustomersByCommissioner } from '../repositories/customer-commissioner.repository'
import { listPromoQrsLinkedToCommissioners } from '../repositories/promo-qr.repository'
import { listCommissionerProfiles } from '../repositories/profile.repository'
import { findCommissionExpense, listCommissionExpenses, updateExpenseByUuid } from '../repositories/expense.repository'

type Client = SupabaseClient<Database>

function first<T>(value: T | T[] | null | undefined): T | null {
  if (!value) {
    return null
  }
  return Array.isArray(value) ? value[0] ?? null : value
}

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function promoQrsByCommissionerUuid(
  rows: Awaited<ReturnType<typeof listPromoQrsLinkedToCommissioners>>,
) {
  const origin = siteOrigin()
  const map = new Map<string, AdminCommissionerSummary['promoQrs']>()
  for (const row of rows) {
    const key = row.commissionerUuid.toLowerCase()
    const list = map.get(key) ?? []
    list.push({
      uuid: row.uuid,
      name: row.name,
      code: row.code,
      pageUrl: `${origin}${promoQrPath(row.code)}`,
      isActive: row.isActive,
    })
    map.set(key, list)
  }
  return map
}

export async function listAdminCommissions(client: Client): Promise<AdminCommissionsResponse> {
  const [rows, commissioners, linked, promoRows] = await Promise.all([
    listCommissionExpenses(client),
    listCommissionerProfiles(client),
    countLinkedCustomersByCommissioner(client).catch(() => ({ counts: new Map<string, number>(), available: false })),
    listPromoQrsLinkedToCommissioners(client),
  ])
  const items: AdminCommission[] = rows.flatMap((row) => {
    const rental = first(row.rental)
    const commissioner = first(rental?.commissioner)
    if (!rental || !commissioner || !isCommissionEarned(rental.status)) {
      return []
    }

    const rentalItems = Array.isArray(rental.rental_items) ? rental.rental_items : []
    const equipment = rentalItems
      .map(item => first(item.products)?.name)
      .filter((name): name is string => Boolean(name))
      .join(', ')

    return [{
      uuid: row.uuid,
      amount: Number(row.amount),
      status: row.status === 'paid' ? 'collected' : 'unclaimed',
      earnedOn: row.incurred_on,
      collectedAt: row.status === 'paid' ? row.updated_at : null,
      rental: {
        uuid: rental.uuid,
        code: rental.code,
        pickupAt: rental.pickup_at,
        returnAt: rental.return_at,
        equipment: equipment || 'Equipment',
      },
      commissioner: {
        uuid: commissioner.uuid,
        firstName: commissioner.first_name,
        lastName: commissioner.last_name,
      },
    }]
  })

  const rankings = buildCommissionerRankings(
    commissioners.map(person => ({
      uuid: person.uuid,
      firstName: person.first_name,
      lastName: person.last_name,
    })),
    items,
    linked.counts,
  )

  const promoQrs = promoQrsByCommissionerUuid(promoRows)
  const summaryByUuid = new Map(
    summarizeCommissions(items).map(person => [person.uuid.toLowerCase(), person]),
  )
  for (const person of commissioners) {
    const key = person.uuid.toLowerCase()
    const promo = promoQrs.get(key) ?? []
    const current = summaryByUuid.get(key)
    if (current) {
      current.promoQrs = promo
      continue
    }
    if (!promo.length) {
      continue
    }
    summaryByUuid.set(key, {
      uuid: person.uuid,
      firstName: person.first_name,
      lastName: person.last_name,
      unclaimedAmount: 0,
      collectedAmount: 0,
      unclaimedCount: 0,
      promoQrs: promo,
    })
  }
  const summary = [...summaryByUuid.values()].sort((left, right) => (
    right.unclaimedAmount - left.unclaimedAmount
    || right.collectedAmount - left.collectedAmount
    || `${left.firstName} ${left.lastName}`.localeCompare(`${right.firstName} ${right.lastName}`)
  ))

  return {
    summary,
    unclaimed: items.filter(item => item.status === 'unclaimed'),
    collected: items.filter(item => item.status === 'collected'),
    rankings,
  }
}

export async function collectAdminCommission(event: H3Event, client: Client, uuid: string) {
  const expense = await findCommissionExpense(client, uuid)
  const rental = first(expense?.rental)
  if (!expense) {
    throw new AppError('Commission not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (expense.status === 'paid') {
    throw new AppError('That commission is already marked collected.', 409, ERROR_CODES.CONFLICT)
  }

  if (!canCollectCommission(expense.status, rental?.status)) {
    throw new AppError('A commission can be collected only after the booking is completed.', 409, ERROR_CODES.CONFLICT)
  }

  await updateExpenseByUuid(client, expense.uuid, { status: 'paid' })
  await recordAudit(event, client, {
    action: 'commission.collect',
    entity: 'expenses',
    entityId: expense.uuid,
    previous: { status: expense.status, rentalCode: rental?.code ?? null },
    next: { status: 'paid', amount: Number(expense.amount), rentalCode: rental?.code ?? null },
  })

  return { collected: true, uuid: expense.uuid }
}
