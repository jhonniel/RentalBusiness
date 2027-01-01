import { sanitizeSearchTerm } from '../../utils/request-security'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { H3Event } from 'h3'
import type { Database } from '../../types/database.types'
import type { CommissionerPromoQrLink } from '../../types/notification'
import { canPromoteProfile } from '../../utils/auth'
import type { RentalStatus } from '../../utils/constants'
import { customerBadgesFromStatuses } from '../../utils/customer-badges'
import { promoQrPath } from '../../utils/promo-qr'
import { accountEmails } from '../utils/account-email'
import { isPlaceholderBookingEmail } from '../utils/placeholder-booking-email'
import { countOpenRentalsForProfile, listCustomers } from '../repositories/customer.repository'
import { listLinkedCommissioners, setLinkedCommissioner } from '../repositories/customer-commissioner.repository'
import { listPromoQrsLinkedToCommissioners } from '../repositories/promo-qr.repository'
import { listBookingStatusesByCustomerIds } from '../repositories/rental.repository'
import {
  countActiveAdmins,
  findProfileByUuid,
  findProfileForDeletion,
  findProfileKeyByUuid,
  listAdminProfiles,
  listDeletedProfiles,
  markProfileDeleted,
  markProfileRestored,
  listCommissionerProfiles,
  promoteProfileToAdmin,
  promoteProfileToCommissioner,
} from '../repositories/profile.repository'
import { recordAudit } from '../utils/audit'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

function sanitizeSearch(value?: string) {
  return sanitizeSearchTerm(value)
}

function rentalCount(value: unknown) {
  if (Array.isArray(value) && value[0] && typeof value[0] === 'object' && 'count' in value[0]) {
    return Number(value[0].count) || 0
  }
  return 0
}

export async function listAdminCustomers(client: Client, query: {
  search?: string
  page: number
  pageSize: number
}) {
  const from = (query.page - 1) * query.pageSize
  const { rows, total } = await listCustomers(client, {
    search: sanitizeSearch(query.search),
    from,
    to: from + query.pageSize - 1,
  })
  const [emails, links, bookingStatuses] = await Promise.all([
    accountEmails(rows.map(row => row.user_id)),
    listLinkedCommissioners(client, rows.map(row => row.uuid)).catch(() => ({ linked: new Map(), available: false })),
    // Badges are a nice-to-have here: the list still loads without them.
    listBookingStatusesByCustomerIds(client, rows.map(row => row.id)).catch(() => new Map<number, RentalStatus[]>()),
  ])

  return {
    items: rows.map((row) => {
      const email = emails.get(row.user_id) || null
      const walkIn = isPlaceholderBookingEmail(email)
      const commissioner = links.linked.get(row.uuid)
      const badges = customerBadgesFromStatuses(bookingStatuses.get(row.id))
      return {
        uuid: row.uuid,
        firstName: row.first_name,
        lastName: row.last_name,
        email: walkIn ? null : email,
        walkIn,
        phone: row.phone,
        returningClient: badges.returningClient,
        verifiedClient: badges.verifiedClient,
        verifiedTier: badges.verifiedTier,
        rentalCount: rentalCount(row.rental_requests),
        createdAt: row.created_at,
        linkedCommissioner: commissioner
          ? { uuid: commissioner.uuid, firstName: commissioner.first_name, lastName: commissioner.last_name }
          : null,
      }
    }),
    commissionerLinksAvailable: links.available,
    page: query.page,
    pageSize: query.pageSize,
    total,
  }
}

export async function listAdminSystemUsers(client: Client) {
  const rows = await listAdminProfiles(client)
  const emails = await accountEmails(rows.map(row => row.user_id))

  return rows.map(row => ({
    uuid: row.uuid,
    firstName: row.first_name,
    lastName: row.last_name,
    email: emails.get(row.user_id) || null,
    createdAt: row.created_at,
  }))
}

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function promoLinksByCommissioner(
  rows: Awaited<ReturnType<typeof listPromoQrsLinkedToCommissioners>>,
): Map<string, CommissionerPromoQrLink[]> {
  const origin = siteOrigin()
  const map = new Map<string, CommissionerPromoQrLink[]>()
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

export async function listAdminCommissioners(client: Client) {
  const [rows, promoRows] = await Promise.all([
    listCommissionerProfiles(client),
    listPromoQrsLinkedToCommissioners(client),
  ])
  const emails = await accountEmails(rows.map(row => row.user_id))
  const promoQrs = promoLinksByCommissioner(promoRows)

  return rows.map(row => ({
    uuid: row.uuid,
    firstName: row.first_name,
    lastName: row.last_name,
    email: emails.get(row.user_id) || null,
    createdAt: row.created_at,
    referralCode: 'referral_code' in row ? (row.referral_code as string | null) : null,
    promoQrs: promoQrs.get(row.uuid.toLowerCase()) ?? [],
  }))
}

export async function promoteAdminCustomer(
  event: H3Event,
  client: Client,
  actorUuid: string,
  profileUuid: string,
) {
  const target = await findProfileByUuid(client, profileUuid)

  if (!target) {
    throw new AppError('Customer not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!canPromoteProfile(actorUuid, target)) {
    throw new AppError(
      target.role === 'admin'
        ? 'That account is already a system user.'
        : 'You cannot change that account.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  await promoteProfileToAdmin(client, target.uuid)
  await recordAudit(event, client, {
    action: 'profile.promote_admin',
    entity: 'profiles',
    entityId: target.uuid,
    previous: { role: target.role },
    next: { role: 'admin' },
  })

  return {
    uuid: target.uuid,
    firstName: target.first_name,
    lastName: target.last_name,
    role: 'admin' as const,
  }
}

export async function deleteAdminProfile(
  event: H3Event,
  client: Client,
  actor: { uuid: string, profileId: number },
  profileUuid: string,
) {
  const target = await findProfileForDeletion(client, profileUuid)
  if (!target || target.deleted_at) {
    throw new AppError('Account not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (target.uuid === actor.uuid) {
    throw new AppError('You cannot delete your own account.', 409, ERROR_CODES.CONFLICT)
  }

  if (target.role === 'admin' && await countActiveAdmins(client) <= 1) {
    throw new AppError('Keep at least one system user.', 409, ERROR_CODES.CONFLICT)
  }

  const openRentals = await countOpenRentalsForProfile(client, target.id)
  if (openRentals > 0) {
    throw new AppError(
      `This account still has ${openRentals} open booking${openRentals === 1 ? '' : 's'}. Cancel or finish ${openRentals === 1 ? 'it' : 'them'} first.`,
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const ban = await client.auth.admin.updateUserById(target.user_id, { ban_duration: '876000h' })
  if (ban.error) {
    throw new AppError('We could not disable that sign-in.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: ban.error })
  }

  await markProfileDeleted(client, target.uuid, actor.profileId)
  await recordAudit(event, client, {
    action: 'profile.delete',
    entity: 'profiles',
    entityId: target.uuid,
    previous: {
      role: target.role,
      firstName: target.first_name,
      lastName: target.last_name,
    },
    next: { deleted: true },
  })

  return { deleted: true, uuid: target.uuid }
}

export async function listAdminDeletedAccounts(client: Client) {
  const rows = await listDeletedProfiles(client)
  const emails = await accountEmails(rows.map(row => row.user_id))

  return rows.map((row) => {
    const email = emails.get(row.user_id) || null
    const walkIn = isPlaceholderBookingEmail(email)
    return {
      uuid: row.uuid,
      role: row.role,
      firstName: row.first_name,
      lastName: row.last_name,
      email: walkIn ? null : email,
      walkIn,
      phone: row.phone,
      deletedAt: row.deleted_at,
    }
  })
}

export async function restoreAdminProfile(
  event: H3Event,
  client: Client,
  profileUuid: string,
) {
  const target = await findProfileForDeletion(client, profileUuid)
  if (!target || !target.deleted_at) {
    throw new AppError('Account not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (target.user_id) {
    const unban = await client.auth.admin.updateUserById(target.user_id, { ban_duration: 'none' })
    if (unban.error) {
      throw new AppError('We could not restore that sign-in.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: unban.error })
    }
  }

  await markProfileRestored(client, target.uuid)
  await recordAudit(event, client, {
    action: 'profile.restore',
    entity: 'profiles',
    entityId: target.uuid,
    previous: {
      deleted: true,
      role: target.role,
      firstName: target.first_name,
      lastName: target.last_name,
    },
    next: { deleted: false, role: target.role },
  })

  return { restored: true, uuid: target.uuid, role: target.role }
}

export async function linkCustomerCommissioner(
  event: H3Event,
  client: Client,
  actorProfileId: number,
  customerUuid: string,
  commissionerUuid: string,
) {
  const customer = await findProfileKeyByUuid(client, customerUuid)
  if (!customer || customer.role !== 'customer') {
    throw new AppError('Customer not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const commissioner = commissionerUuid ? await findProfileKeyByUuid(client, commissionerUuid) : null
  if (commissionerUuid && (!commissioner || commissioner.role !== 'commissioner')) {
    throw new AppError('Choose a commissioner.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const before = (await listLinkedCommissioners(client, [customer.uuid])).linked.get(customer.uuid) ?? null
  await setLinkedCommissioner(client, customer.uuid, {
    commissionerId: commissioner?.id ?? null,
    linkedBy: actorProfileId,
  })
  await recordAudit(event, client, {
    action: commissioner ? 'profile.commissioner_link' : 'profile.commissioner_unlink',
    entity: 'profiles',
    entityId: customer.uuid,
    previous: { commissionerUuid: before?.uuid ?? null },
    next: { commissionerUuid: commissioner?.uuid ?? null },
  })

  return {
    uuid: customer.uuid,
    linkedCommissioner: commissioner
      ? { uuid: commissioner.uuid, firstName: commissioner.first_name, lastName: commissioner.last_name }
      : null,
  }
}

export async function promoteCommissionerCustomer(
  event: H3Event,
  client: Client,
  actorUuid: string,
  profileUuid: string,
) {
  const target = await findProfileByUuid(client, profileUuid)

  if (!target) {
    throw new AppError('Customer not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (!canPromoteProfile(actorUuid, target)) {
    throw new AppError(
      target.role === 'commissioner'
        ? 'That account is already a commissioner.'
        : 'You cannot change that account.',
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  await promoteProfileToCommissioner(client, target.uuid)
  await recordAudit(event, client, {
    action: 'profile.promote_commissioner',
    entity: 'profiles',
    entityId: target.uuid,
    previous: { role: target.role },
    next: { role: 'commissioner' },
  })

  return {
    uuid: target.uuid,
    firstName: target.first_name,
    lastName: target.last_name,
    role: 'commissioner' as const,
  }
}
