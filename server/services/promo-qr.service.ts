import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { AdminPromoQr, AdminPromoQrListResponse, PublicPromoQr } from '../../types/promo-qr'
import type { PublicSocialLink } from '../../types/social-link'
import type { PromoQrInput } from '../../utils/promo-qr-validation'
import { calendarDateInZone } from '../../utils/datetime'
import { FEEDBACK_REWARD_SETTING_KEY, readFeedbackRewardSettings } from '../../utils/feedback-reward'
import {
  PROMO_QR_ENDED_MESSAGE,
  PROMO_QR_LIMIT,
  createPromoQrCode,
  isPromoQrVoucherAvailable,
  normalizePromoQrButtonShape,
  normalizePromoQrCode,
  normalizePromoQrTextAlign,
  normalizePromoQrTheme,
  promoQrVoucherBlockReason,
  readPromoQrGiveawayPool,
  readPromoQrRequiredLinkUuids,
  toAdminPromoQr,
  toPublicPromoQr,
  type PromoQrRow,
  type PromoQrStats,
  type PromoQrVoucherRow,
} from '../../utils/promo-qr'
import { DEFAULT_SOCIAL_BUTTON_COLOR, toPublicSocialAdVoucher } from '../../utils/social-link'
import { STORAGE_BUCKETS } from '../../utils/storage'
import { normalizeWifiSecurity } from '../../utils/wifi'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { compressImageForStorage, type UploadPart } from '../utils/image-compress'
import { getSupabaseAdminClient } from '../utils/supabase'
import type { PromoQrContent } from '../repositories/promo-qr.repository'
import { findProfileKeyByUuid } from '../repositories/profile.repository'
import { findSettingByKey } from '../repositories/setting.repository'
import { listSocialLinks } from '../repositories/social-link.repository'
import {
  countPromoQrs,
  createPromoQr,
  findPromoQrByCode,
  findPromoQrByUuid,
  findPromoQrGiveawayVouchers,
  listPromoQrVoucherChoices,
  listPromoQrs,
  updatePromoQr,
  updatePromoQrImagePath,
  updatePromoQrStatus,
  updatePromoQrVoucherLogoPath,
} from '../repositories/promo-qr.repository'
import { loadPromoQrStats } from './promo-qr-stats.service'
import { getPublicSocialLinks, loadSocialPageSettings } from './social-link.service'

type Client = SupabaseClient<Database>

// Promo images share the public Social Media bucket, in their own folder.
const PROMO_QR_BUCKET = STORAGE_BUCKETS.socialAdImages
const PROMO_QR_IMAGE_FOLDER = 'promo-qr'
const CODE_ATTEMPTS = 5

function siteOrigin() {
  const config = useRuntimeConfig()
  return String(config.public.siteUrl || process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/$/, '')
}

function supabasePublicUrl() {
  const config = useRuntimeConfig()
  return String(config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '')
}

/** Admin view of promotions. Giveaway vouchers for all of them are loaded with one query. */
async function toAdminList(
  client: Client,
  rows: PromoQrRow[],
  stats: Map<string, PromoQrStats> | null = null,
): Promise<AdminPromoQr[]> {
  const uuids = rows.flatMap(row => readPromoQrGiveawayPool(row.giveaway_pool).map(entry => entry.voucherUuid))
  const found = await findPromoQrGiveawayVouchers(client, uuids)
  const vouchers = new Map(found.map(voucher => [voucher.uuid.toLowerCase(), voucher]))
  const today = calendarDateInZone()
  return rows.map(row => toAdminPromoQr(row, {
    supabaseUrl: supabasePublicUrl(),
    origin: siteOrigin(),
    vouchers,
    today,
    stats,
  }))
}

async function toAdmin(client: Client, row: PromoQrRow): Promise<AdminPromoQr> {
  const [item] = await toAdminList(client, [row])
  return item!
}

const AUDIT_HIDDEN = '[hidden]'

/** What the audit log keeps of a promotion: everything except the Wi-Fi password itself. */
function auditView(item: AdminPromoQr, passwordChanged?: boolean): Json {
  return {
    ...item,
    wifi: item.wifi
      ? {
          ...item.wifi,
          password: item.wifi.password ? AUDIT_HIDDEN : null,
          ...(passwordChanged === undefined ? {} : { passwordChanged }),
        }
      : null,
  } as unknown as Json
}

/** The voucher the shop gives as a feedback thank-you. It is for feedback only. */
async function feedbackRewardVoucherUuid(client: Client) {
  const setting = await findSettingByKey(client, FEEDBACK_REWARD_SETTING_KEY)
  return readFeedbackRewardSettings(setting?.value).voucherUuid
}

/** A promotion cannot hand out feedback vouchers or a code that belongs to one customer. */
async function assertVouchersAllowed(client: Client, vouchers: PromoQrVoucherRow[]) {
  const feedbackUuid = await feedbackRewardVoucherUuid(client)
  for (const voucher of vouchers) {
    const reason = promoQrVoucherBlockReason(voucher, feedbackUuid)
    if (reason) {
      throw new AppError(reason, 422, ERROR_CODES.VALIDATION_ERROR)
    }
  }
}

/** Active vouchers the admin may put on a promotion, newest first. */
async function listAllowedVouchers(client: Client) {
  const [rows, feedbackUuid] = await Promise.all([
    listPromoQrVoucherChoices(client),
    feedbackRewardVoucherUuid(client),
  ])
  return rows
    .filter(voucher => !promoQrVoucherBlockReason(voucher, feedbackUuid))
    .map(voucher => toPublicSocialAdVoucher(voucher))
}

/** Every giveaway voucher must exist. Their ids stay on the server; the list keeps public uuids. */
async function resolveGiveawayPool(client: Client, input: PromoQrInput) {
  const pool = readPromoQrGiveawayPool(input.giveawayVouchers)
  if (!pool.length) {
    return []
  }
  const found = await findPromoQrGiveawayVouchers(client, pool.map(entry => entry.voucherUuid))
  const known = new Set(found.map(voucher => voucher.uuid.toLowerCase()))
  if (pool.some(entry => !known.has(entry.voucherUuid))) {
    throw new AppError('Choose existing vouchers for the giveaway.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  await assertVouchersAllowed(client, found)
  return pool
}

/** The "follow us" rule can only name buttons that exist on Social Media. */
async function resolveRequiredLinks(client: Client, input: PromoQrInput) {
  const uuids = readPromoQrRequiredLinkUuids(input.giveawayRequiredLinkUuids)
  if (!uuids.length) {
    return []
  }
  const links = await listSocialLinks(client, false)
  const known = new Set((links ?? []).map(link => String(link.uuid).toLowerCase()))
  if (uuids.some(uuid => !known.has(uuid))) {
    throw new AppError('Choose social buttons that exist on Social Media.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  return uuids
}

async function resolveVoucherId(client: Client, voucherUuid: string | null) {
  if (!voucherUuid) {
    return null
  }
  const [voucher] = await findPromoQrGiveawayVouchers(client, [voucherUuid])
  if (!voucher) {
    throw new AppError('Choose an existing voucher.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  await assertVouchersAllowed(client, [voucher])
  return Number(voucher.id)
}

async function resolveCommissionerId(client: Client, commissionerUuid: string | null) {
  if (!commissionerUuid) {
    return null
  }
  const commissioner = await findProfileKeyByUuid(client, commissionerUuid)
  if (!commissioner || commissioner.role !== 'commissioner') {
    throw new AppError('Choose a commissioner.', 422, ERROR_CODES.VALIDATION_ERROR)
  }
  return commissioner.id
}

async function contentFrom(client: Client, input: PromoQrInput): Promise<PromoQrContent> {
  const giveawayPool = await resolveGiveawayPool(client, input)
  // A random giveaway replaces the single voucher; the two never show together.
  const voucherId = giveawayPool.length ? null : await resolveVoucherId(client, input.voucherUuid)
  const wifiSecurity = normalizeWifiSecurity(input.wifiSecurity)
  return {
    name: input.name,
    badge: input.badge,
    voucherLabel: input.voucherLabel,
    headline: input.headline,
    message: input.message,
    highlights: input.highlights,
    buttonLabel: input.buttonLabel,
    buttonUrl: input.buttonUrl,
    voucherId,
    commissionerId: await resolveCommissionerId(client, input.commissionerUuid),
    // The scratch giveaway only means something when there is a voucher to reveal.
    scratchVoucher: input.scratchVoucher && voucherId !== null,
    giveawayPool,
    giveawayRequiredLinkUuids: giveawayPool.length ? await resolveRequiredLinks(client, input) : [],
    wifiSsid: input.wifiSsid,
    // An open network has no password, and a password without a network name is never kept.
    wifiPassword: input.wifiSsid && wifiSecurity !== 'open' ? input.wifiPassword : null,
    wifiSecurity: input.wifiSsid ? wifiSecurity : 'wpa',
    theme: normalizePromoQrTheme(input.theme),
    accentColor: input.accentColor.toLowerCase(),
    textAlign: normalizePromoQrTextAlign(input.textAlign),
    buttonShape: normalizePromoQrButtonShape(input.buttonShape),
    showSocialLinks: input.showSocialLinks,
  }
}

async function requirePromoQr(client: Client, uuid: string) {
  const row = await findPromoQrByUuid(client, uuid)
  if (!row) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return row
}

export async function getAdminPromoQrs(client: Client): Promise<AdminPromoQrListResponse> {
  const [list, vouchers, stats] = await Promise.all([
    listPromoQrs(client),
    listAllowedVouchers(client),
    loadPromoQrStats(client),
  ])
  return {
    ready: list !== null,
    vouchers,
    scratchReady: list?.scratchReady ?? false,
    giveawayReady: list?.giveawayReady ?? false,
    statsReady: stats !== null,
    wifiReady: list?.wifiReady ?? false,
    voucherLogoReady: list?.voucherLogoReady ?? false,
    commissionerReady: list?.commissionerReady ?? false,
    limit: PROMO_QR_LIMIT,
    items: await toAdminList(client, list?.rows ?? [], stats),
  }
}

/** Every new promotion QR gets its own code. That code is never changed or reused. */
export async function createAdminPromoQr(event: H3Event, client: Client, input: PromoQrInput) {
  if (await countPromoQrs(client) >= PROMO_QR_LIMIT) {
    throw new AppError(
      `You can keep up to ${PROMO_QR_LIMIT} promotion QR codes. Edit one you no longer use instead of creating a new one.`,
      409,
      ERROR_CODES.CONFLICT,
    )
  }

  const content = await contentFrom(client, input)
  let row = null
  for (let attempt = 0; attempt < CODE_ATTEMPTS && !row; attempt += 1) {
    row = await createPromoQr(client, createPromoQrCode(), content)
  }
  if (!row) {
    throw new AppError('We could not create a unique QR code. Please try again.', 409, ERROR_CODES.CONFLICT)
  }

  const next = await toAdmin(client, row)
  await recordAudit(event, client, {
    action: 'promo_qr.create',
    entity: 'promo_qr_codes',
    entityId: next.uuid,
    next: auditView(next),
  })
  return next
}

/** Changes what the page shows. The QR code and its link stay exactly the same. */
export async function updateAdminPromoQr(event: H3Event, client: Client, uuid: string, input: PromoQrInput) {
  const previous = await requirePromoQr(client, uuid)
  const row = await updatePromoQr(client, uuid, await contentFrom(client, input))
  const next = await toAdmin(client, row)
  const before = await toAdmin(client, previous)
  await recordAudit(event, client, {
    action: 'promo_qr.update',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: auditView(before),
    // The log says whether the password was changed, never what it is.
    next: auditView(next, (before.wifi?.password ?? null) !== (next.wifi?.password ?? null)),
  })
  return next
}

/** Disabling keeps the row and its code; the public page then says the promotion has ended. */
export async function setAdminPromoQrStatus(event: H3Event, client: Client, uuid: string, isActive: boolean) {
  const previous = await requirePromoQr(client, uuid)
  if (previous.is_active === isActive) {
    return toAdmin(client, previous)
  }
  const row = await updatePromoQrStatus(client, uuid, isActive)
  await recordAudit(event, client, {
    action: isActive ? 'promo_qr.enable' : 'promo_qr.disable',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: { isActive: previous.is_active, code: previous.code },
    next: { isActive, code: row.code },
  })
  return toAdmin(client, row)
}

export async function uploadPromoQrImage(event: H3Event, client: Client, uuid: string, file: UploadPart) {
  const current = await requirePromoQr(client, uuid)
  const image = await compressImageForStorage(file, {
    label: 'promotion image',
    maxEdge: 1600,
  })
  const storagePath = `${PROMO_QR_IMAGE_FOLDER}/${uuid}/${crypto.randomUUID()}.${image.extension}`
  const { error } = await client.storage.from(PROMO_QR_BUCKET).upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })
  if (error) {
    throw new AppError('We could not upload that promotion image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  let row
  try {
    row = await updatePromoQrImagePath(client, uuid, storagePath)
  }
  catch (caught) {
    await client.storage.from(PROMO_QR_BUCKET).remove([storagePath])
    throw caught
  }

  const previousPath = current.image_storage_path || null
  if (previousPath) {
    await client.storage.from(PROMO_QR_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'promo_qr.image.upload',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: { storagePath: previousPath },
    next: { storagePath },
  })
  return toAdmin(client, row)
}

export async function removePromoQrImage(event: H3Event, client: Client, uuid: string) {
  const current = await requirePromoQr(client, uuid)
  const previousPath = current.image_storage_path || null
  if (!previousPath) {
    throw new AppError('This promotion has no image.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const row = await updatePromoQrImagePath(client, uuid, null)
  await client.storage.from(PROMO_QR_BUCKET).remove([previousPath])

  await recordAudit(event, client, {
    action: 'promo_qr.image.delete',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: { storagePath: previousPath },
  })
  return toAdmin(client, row)
}

export async function uploadPromoQrVoucherLogo(event: H3Event, client: Client, uuid: string, file: UploadPart) {
  const current = await requirePromoQr(client, uuid)
  const image = await compressImageForStorage(file, {
    label: 'voucher logo',
    maxEdge: 800,
  })
  const storagePath = `${PROMO_QR_IMAGE_FOLDER}/${uuid}/voucher-logo/${crypto.randomUUID()}.${image.extension}`
  const { error } = await client.storage.from(PROMO_QR_BUCKET).upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })
  if (error) {
    throw new AppError('We could not upload that voucher logo.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  let row
  try {
    row = await updatePromoQrVoucherLogoPath(client, uuid, storagePath)
  }
  catch (caught) {
    await client.storage.from(PROMO_QR_BUCKET).remove([storagePath])
    throw caught
  }

  const previousPath = current.voucher_logo_storage_path || null
  if (previousPath) {
    await client.storage.from(PROMO_QR_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'promo_qr.voucher_logo.upload',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: { storagePath: previousPath },
    next: { storagePath },
  })
  return toAdmin(client, row)
}

export async function removePromoQrVoucherLogo(event: H3Event, client: Client, uuid: string) {
  const current = await requirePromoQr(client, uuid)
  const previousPath = current.voucher_logo_storage_path || null
  if (!previousPath) {
    throw new AppError('This promotion has no voucher logo.', 422, ERROR_CODES.VALIDATION_ERROR)
  }

  const row = await updatePromoQrVoucherLogoPath(client, uuid, null)
  await client.storage.from(PROMO_QR_BUCKET).remove([previousPath])

  await recordAudit(event, client, {
    action: 'promo_qr.voucher_logo.delete',
    entity: 'promo_qr_codes',
    entityId: uuid,
    previous: { storagePath: previousPath },
  })
  return toAdmin(client, row)
}

/** Public promotion page. Unknown codes are 404; a disabled code answers 410 "promotion ended". */
export async function getPublicPromoQr(code: string): Promise<PublicPromoQr> {
  const admin = getSupabaseAdminClient()
  const row = await findPromoQrByCode(admin, normalizePromoQrCode(code))
  if (!row) {
    throw new AppError('Promotion not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!row.is_active) {
    throw new AppError(PROMO_QR_ENDED_MESSAGE, 410, ERROR_CODES.NOT_FOUND)
  }

  // A giveaway only shows while at least one of its vouchers can still be handed out.
  const pool = readPromoQrGiveawayPool(row.giveaway_pool)
  let giveawayOpen = false
  if (pool.length) {
    const today = calendarDateInZone()
    const vouchers = await findPromoQrGiveawayVouchers(admin, pool.map(entry => entry.voucherUuid))
    giveawayOpen = vouchers.some(voucher => isPromoQrVoucherAvailable(voucher, today))
  }
  const followRule = giveawayOpen && readPromoQrRequiredLinkUuids(row.giveaway_required_link_uuids).length > 0

  let links: PublicSocialLink[] = []
  let buttonColor = DEFAULT_SOCIAL_BUTTON_COLOR
  if (row.show_social_links || followRule) {
    const [socialLinks, page] = await Promise.all([
      getPublicSocialLinks().catch(() => [] as PublicSocialLink[]),
      loadSocialPageSettings(admin),
    ])
    links = socialLinks
    buttonColor = page.buttonColor
  }

  return toPublicPromoQr(row, supabasePublicUrl(), { links, buttonColor, giveawayOpen })
}
