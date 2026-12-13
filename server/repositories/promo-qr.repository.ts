import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '../../types/database.types'
import type { PromoQrGiveawayEntry } from '../../types/promo-qr'
import type { PromoQrRow, PromoQrVoucherRow } from '../../utils/promo-qr'
import { PROMO_QR_LIMIT, readPromoQrGiveawayPool } from '../../utils/promo-qr'
import { AppError, ERROR_CODES } from '../utils/errors'

type Client = SupabaseClient<Database>

/** A giveaway voucher with its internal id, which never leaves the server. */
export interface PromoQrGiveawayVoucherRow extends PromoQrVoucherRow {
  id: number
}

const PROMO_QR_SELECT_LEGACY = `
  uuid,
  code,
  name,
  badge,
  headline,
  message,
  highlights,
  image_storage_path,
  button_label,
  button_url,
  theme,
  accent_color,
  text_align,
  button_shape,
  show_social_links,
  is_active,
  disabled_at,
  created_at,
  updated_at,
  voucher_id,
  voucher:vouchers!promo_qr_codes_voucher_id_fkey ( uuid, code, name, discount_type, discount_value, status )
`
// Adds the scratch column from 20261208100000_promo_qr_scratch_voucher.sql.
const PROMO_QR_SELECT_SCRATCH = `${PROMO_QR_SELECT_LEGACY.trimEnd()},
  scratch_voucher
`
// Adds the random giveaway columns from 20261208110000_promo_qr_giveaway.sql.
const PROMO_QR_SELECT_GIVEAWAY = `${PROMO_QR_SELECT_SCRATCH.trimEnd()},
  giveaway_pool,
  giveaway_required_link_uuids
`
// Adds the Join Wi-Fi columns from 20261208140000_promo_qr_wifi.sql.
const PROMO_QR_SELECT_WIFI = `${PROMO_QR_SELECT_GIVEAWAY.trimEnd()},
  wifi_ssid,
  wifi_password,
  wifi_security
`
// Adds the voucher logo column from 20261208160000_promo_qr_voucher_logo.sql.
const PROMO_QR_SELECT_VOUCHER_LOGO = `${PROMO_QR_SELECT_WIFI.trimEnd()},
  voucher_logo_storage_path,
  voucher_label
`
// Adds the optional commissioner from 20261213100000_promo_qr_commissioner.sql.
const PROMO_QR_SELECT = `${PROMO_QR_SELECT_VOUCHER_LOGO.trimEnd()},
  commissioner_id,
  commissioner:profiles!promo_qr_codes_commissioner_id_fkey ( uuid, first_name, last_name, referral_code, role )
`

export const PROMO_QR_SETUP_MESSAGE = 'Paste the promotion QR codes SQL in Supabase to turn on promotion QR codes.'
export const PROMO_QR_SCRATCH_SETUP_MESSAGE = 'Paste the promotion QR scratch voucher SQL in Supabase to turn on the scratch giveaway.'
export const PROMO_QR_GIVEAWAY_SETUP_MESSAGE = 'Paste the promotion QR giveaway SQL in Supabase to turn on the random voucher giveaway.'
export const PROMO_QR_STYLES_SETUP_MESSAGE = 'Paste the promotion QR seasonal styles SQL (20261213120000_promo_qr_seasonal_styles.sql) in Supabase to use Valentine, Easter, Halloween, and Summer (and keep Aesthetic through Indie).'
export const PROMO_QR_WIFI_SETUP_MESSAGE = 'Paste the promotion QR Wi-Fi SQL (20261208140000_promo_qr_wifi.sql) in Supabase to turn on the Join Wi-Fi button.'
export const PROMO_QR_VOUCHER_LOGO_SETUP_MESSAGE = 'Paste the promotion QR voucher logo SQL (20261208160000_promo_qr_voucher_logo.sql) in Supabase to upload a voucher logo.'
export const PROMO_QR_COMMISSIONER_SETUP_MESSAGE = 'Paste the promotion QR commissioner SQL (20261213100000_promo_qr_commissioner.sql) in Supabase to link a commissioner to a promotion QR.'

export interface PromoQrContent {
  name: string
  badge: string | null
  headline: string
  message: string | null
  highlights: string[]
  buttonLabel: string | null
  buttonUrl: string | null
  /** Ticket stub text when there is no voucher logo. */
  voucherLabel: string | null
  voucherId: number | null
  /** Optional commissioner credited when a booking uses a voucher from this QR. */
  commissionerId: number | null
  scratchVoucher: boolean
  /** Random giveaway vouchers and their chances. Empty: no giveaway. */
  giveawayPool: PromoQrGiveawayEntry[]
  giveawayRequiredLinkUuids: string[]
  /** Join Wi-Fi button. No network name: no button. The password is null for an open network. */
  wifiSsid: string | null
  wifiPassword: string | null
  wifiSecurity: string
  theme: string
  accentColor: string
  textAlign: string
  buttonShape: string
  showSocialLinks: boolean
}

function table(client: Client) {
  return (client as unknown as SupabaseClient).from('promo_qr_codes')
}

export function isMissingPromoQrTable(error: { code?: string } | null) {
  return error?.code === '42P01' || error?.code === 'PGRST205'
}

function isMissingColumn(error: { code?: string } | null) {
  return error?.code === '42703' || error?.code === 'PGRST204'
}

interface QueryResult { data: unknown, error: { code?: string } | null, count?: number | null }

/** Reads work before the newer SQL files are applied: retry without the columns they add. */
async function readWithFallback(run: (select: string) => PromiseLike<QueryResult>) {
  const full = await run(PROMO_QR_SELECT)
  if (!isMissingColumn(full.error)) {
    return {
      ...full,
      scratchReady: true,
      giveawayReady: true,
      wifiReady: true,
      voucherLogoReady: true,
      commissionerReady: true,
    }
  }
  const voucherLogo = await run(PROMO_QR_SELECT_VOUCHER_LOGO)
  if (!isMissingColumn(voucherLogo.error)) {
    return {
      ...voucherLogo,
      scratchReady: true,
      giveawayReady: true,
      wifiReady: true,
      voucherLogoReady: true,
      commissionerReady: false,
    }
  }
  const wifi = await run(PROMO_QR_SELECT_WIFI)
  if (!isMissingColumn(wifi.error)) {
    return {
      ...wifi,
      scratchReady: true,
      giveawayReady: true,
      wifiReady: true,
      voucherLogoReady: false,
      commissionerReady: false,
    }
  }
  const giveaway = await run(PROMO_QR_SELECT_GIVEAWAY)
  if (!isMissingColumn(giveaway.error)) {
    return {
      ...giveaway,
      scratchReady: true,
      giveawayReady: true,
      wifiReady: false,
      voucherLogoReady: false,
      commissionerReady: false,
    }
  }
  const scratch = await run(PROMO_QR_SELECT_SCRATCH)
  if (!isMissingColumn(scratch.error)) {
    return {
      ...scratch,
      scratchReady: true,
      giveawayReady: false,
      wifiReady: false,
      voucherLogoReady: false,
      commissionerReady: false,
    }
  }
  return {
    ...(await run(PROMO_QR_SELECT_LEGACY)),
    scratchReady: false,
    giveawayReady: false,
    wifiReady: false,
    voucherLogoReady: false,
    commissionerReady: false,
  }
}

/** Writes do the same, unless the admin asked for something the database cannot store yet. */
async function writeWithFallback(
  input: PromoQrContent,
  run: (columns: Record<string, unknown>, select: string) => PromiseLike<QueryResult>,
) {
  const columns = contentColumns(input)
  const scratchColumns = { ...columns, scratch_voucher: input.scratchVoucher }
  const giveawayColumns = {
    ...scratchColumns,
    giveaway_pool: input.giveawayPool,
    giveaway_required_link_uuids: input.giveawayRequiredLinkUuids,
  }
  const wifiColumns = {
    ...giveawayColumns,
    wifi_ssid: input.wifiSsid,
    wifi_password: input.wifiPassword,
    wifi_security: input.wifiSecurity,
  }
  const voucherLogoColumns = {
    ...wifiColumns,
    voucher_label: input.voucherLabel,
  }
  const full = await run({
    ...voucherLogoColumns,
    commissioner_id: input.commissionerId,
  }, PROMO_QR_SELECT)
  if (!isMissingColumn(full.error)) {
    return full
  }
  if (input.commissionerId != null) {
    throw new AppError(PROMO_QR_COMMISSIONER_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: full.error })
  }
  const voucherLogo = await run(voucherLogoColumns, PROMO_QR_SELECT_VOUCHER_LOGO)
  if (!isMissingColumn(voucherLogo.error)) {
    return voucherLogo
  }
  if (input.voucherLabel) {
    throw new AppError(PROMO_QR_VOUCHER_LOGO_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: voucherLogo.error })
  }
  const wifi = await run(wifiColumns, PROMO_QR_SELECT_WIFI)
  if (!isMissingColumn(wifi.error)) {
    return wifi
  }
  if (input.wifiSsid) {
    throw new AppError(PROMO_QR_WIFI_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: wifi.error })
  }
  const giveaway = await run(giveawayColumns, PROMO_QR_SELECT_GIVEAWAY)
  if (!isMissingColumn(giveaway.error)) {
    return giveaway
  }
  if (input.giveawayPool.length) {
    throw new AppError(PROMO_QR_GIVEAWAY_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: giveaway.error })
  }
  const scratch = await run(scratchColumns, PROMO_QR_SELECT_SCRATCH)
  if (!isMissingColumn(scratch.error)) {
    return scratch
  }
  if (input.scratchVoucher) {
    throw new AppError(PROMO_QR_SCRATCH_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: scratch.error })
  }
  return run(columns, PROMO_QR_SELECT_LEGACY)
}

export function isDuplicatePromoQrCode(error: { code?: string } | null) {
  return error?.code === '23505'
}

/** The database still only knows the first four styles. */
function isStyleNotAllowed(error: { code?: string, message?: string } | null) {
  return error?.code === '23514' && Boolean(error.message?.includes('promo_qr_codes_theme_check'))
}

function failure(message: string, error: { code?: string, message?: string } | null): never {
  if (isMissingPromoQrTable(error)) {
    throw new AppError(PROMO_QR_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (isStyleNotAllowed(error)) {
    throw new AppError(PROMO_QR_STYLES_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  throw new AppError(message, 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
}

function contentColumns(input: PromoQrContent) {
  return {
    name: input.name,
    badge: input.badge,
    headline: input.headline,
    message: input.message,
    highlights: input.highlights,
    button_label: input.buttonLabel,
    button_url: input.buttonUrl,
    voucher_id: input.voucherId,
    theme: input.theme,
    accent_color: input.accentColor,
    text_align: input.textAlign,
    button_shape: input.buttonShape,
    show_social_links: input.showSocialLinks,
  }
}

/** Newest first. Null means the table has not been created yet. */
export async function listPromoQrs(
  client: Client,
): Promise<{
  rows: PromoQrRow[]
  scratchReady: boolean
  giveawayReady: boolean
  wifiReady: boolean
  voucherLogoReady: boolean
  commissionerReady: boolean
} | null> {
  const {
    data,
    error,
    scratchReady,
    giveawayReady,
    wifiReady,
    voucherLogoReady,
    commissionerReady,
  } = await readWithFallback(select => table(client)
    .select(select)
    .order('created_at', { ascending: false })
    .limit(PROMO_QR_LIMIT))
  if (isMissingPromoQrTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load the promotion QR codes.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return {
    rows: (data ?? []) as unknown as PromoQrRow[],
    scratchReady,
    giveawayReady,
    wifiReady,
    voucherLogoReady,
    commissionerReady,
  }
}

const GIVEAWAY_VOUCHER_SELECT = 'id, uuid, code, name, discount_type, discount_value, status, ends_on, max_redemptions, redeemed_count, owner_profile_id'
const PROMO_QR_VOUCHER_CHOICE_LIMIT = 200

/** Active vouchers with no owner, newest first: what the admin can choose from for a promotion. */
export async function listPromoQrVoucherChoices(client: Client): Promise<PromoQrVoucherRow[]> {
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('vouchers')
    .select('uuid, code, name, discount_type, discount_value, status, owner_profile_id')
    .eq('status', 'active')
    .is('owner_profile_id', null)
    .order('created_at', { ascending: false })
    .limit(PROMO_QR_VOUCHER_CHOICE_LIMIT)
  if (error) {
    throw new AppError('We could not load the vouchers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as unknown as PromoQrVoucherRow[]
}

/** Vouchers named in promotions, whatever their status. One query for any number of promotions. */
export async function findPromoQrGiveawayVouchers(client: Client, uuids: string[]): Promise<PromoQrGiveawayVoucherRow[]> {
  const unique = [...new Set(uuids)]
  if (!unique.length) {
    return []
  }
  const { data, error } = await (client as unknown as SupabaseClient)
    .from('vouchers')
    .select(GIVEAWAY_VOUCHER_SELECT)
    .in('uuid', unique)
  if (error) {
    throw new AppError('We could not load the giveaway vouchers.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data ?? []) as unknown as PromoQrGiveawayVoucherRow[]
}

export async function countPromoQrs(client: Client) {
  const { count, error } = await table(client).select('uuid', { count: 'exact', head: true })
  if (error) {
    failure('We could not check the promotion QR codes.', error)
  }
  return count ?? 0
}

export async function findPromoQrByUuid(client: Client, uuid: string): Promise<PromoQrRow | null> {
  const { data, error } = await readWithFallback(select => table(client).select(select).eq('uuid', uuid).maybeSingle())
  if (error) {
    failure('We could not load that promotion QR code.', error)
  }
  return (data as unknown as PromoQrRow | null) ?? null
}

/** Public lookup by the code printed in the QR. Null when the code or the table does not exist. */
export async function findPromoQrByCode(client: Client, code: string): Promise<PromoQrRow | null> {
  const { data, error } = await readWithFallback(select => table(client).select(select).eq('code', code).maybeSingle())
  if (isMissingPromoQrTable(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not load that promotion.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }
  return (data as unknown as PromoQrRow | null) ?? null
}

/** Returns null when the generated code is already taken, so the caller can try another one. */
export async function createPromoQr(client: Client, code: string, input: PromoQrContent): Promise<PromoQrRow | null> {
  const { data, error } = await writeWithFallback(input, (columns, select) => table(client)
    .insert({ code, ...columns })
    .select(select)
    .single())
  if (isDuplicatePromoQrCode(error)) {
    return null
  }
  if (error || !data) {
    failure('We could not create that promotion QR code.', error)
  }
  return data as unknown as PromoQrRow
}

/** Updates the page content and style only. The code is never part of an update. */
export async function updatePromoQr(client: Client, uuid: string, input: PromoQrContent) {
  const { data, error } = await writeWithFallback(input, (columns, select) => table(client)
    .update(columns)
    .eq('uuid', uuid)
    .select(select)
    .maybeSingle())
  if (error) {
    failure('We could not update that promotion QR code.', error)
  }
  if (!data) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as PromoQrRow
}

export async function updatePromoQrStatus(client: Client, uuid: string, isActive: boolean) {
  const { data, error } = await readWithFallback(select => table(client)
    .update({
      is_active: isActive,
      disabled_at: isActive ? null : new Date().toISOString(),
    })
    .eq('uuid', uuid)
    .select(select)
    .maybeSingle())
  if (error) {
    failure('We could not update that promotion QR code.', error)
  }
  if (!data) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as PromoQrRow
}

export async function updatePromoQrImagePath(client: Client, uuid: string, storagePath: string | null) {
  const { data, error } = await readWithFallback(select => table(client)
    .update({ image_storage_path: storagePath })
    .eq('uuid', uuid)
    .select(select)
    .maybeSingle())
  if (error) {
    failure('We could not update that promotion image.', error)
  }
  if (!data) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as PromoQrRow
}

export async function updatePromoQrVoucherLogoPath(client: Client, uuid: string, storagePath: string | null) {
  const { data, error } = await table(client)
    .update({ voucher_logo_storage_path: storagePath })
    .eq('uuid', uuid)
    .select(PROMO_QR_SELECT)
    .maybeSingle()
  if (isMissingColumn(error)) {
    throw new AppError(PROMO_QR_VOUCHER_LOGO_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT, { cause: error })
  }
  if (error) {
    failure('We could not update that voucher logo.', error)
  }
  if (!data) {
    throw new AppError('Promotion QR code not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  return data as unknown as PromoQrRow
}

/** Compact promotion row for commissioner lists (admin + commissioner portal). */
export interface CommissionerPromoQrRow {
  uuid: string
  name: string
  code: string
  isActive: boolean
  commissionerUuid: string
}

/**
 * Promotion QRs that name a commissioner. Empty when the commissioner SQL is not applied.
 * Includes disabled QRs so the shop still sees the link assignment.
 */
export async function listPromoQrsLinkedToCommissioners(client: Client): Promise<CommissionerPromoQrRow[]> {
  const { data, error } = await table(client)
    .select(`
      uuid,
      name,
      code,
      is_active,
      commissioner:profiles!promo_qr_codes_commissioner_id_fkey ( uuid )
    `)
    .not('commissioner_id', 'is', null)
    .order('created_at', { ascending: false })
    .limit(PROMO_QR_LIMIT)

  if (isMissingPromoQrTable(error) || isMissingColumn(error)) {
    return []
  }
  if (error) {
    throw new AppError('We could not load promotion QR commissioners.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  return ((data ?? []) as Array<{
    uuid: string
    name: string
    code: string
    is_active: boolean
    commissioner?: { uuid: string } | { uuid: string }[] | null
  }>).flatMap((row) => {
    const person = Array.isArray(row.commissioner) ? row.commissioner[0] : row.commissioner
    if (!person?.uuid) {
      return []
    }
    return [{
      uuid: row.uuid,
      name: row.name,
      code: row.code,
      isActive: Boolean(row.is_active),
      commissionerUuid: person.uuid,
    }]
  })
}

/**
 * Commissioner uuid for an active promotion that hands out this voucher
 * (direct voucher or giveaway pool). Newest match wins. Null when none or SQL not applied.
 */
export async function findCommissionerUuidForPromoVoucher(
  client: Client,
  voucher: { id: number, uuid: string },
): Promise<string | null> {
  const { data, error } = await table(client)
    .select(`
      voucher_id,
      giveaway_pool,
      updated_at,
      commissioner:profiles!promo_qr_codes_commissioner_id_fkey ( uuid, role )
    `)
    .eq('is_active', true)
    .not('commissioner_id', 'is', null)
    .order('updated_at', { ascending: false })
    .limit(PROMO_QR_LIMIT)

  if (isMissingPromoQrTable(error) || isMissingColumn(error)) {
    return null
  }
  if (error) {
    throw new AppError('We could not check the promotion QR commissioner.', 500, ERROR_CODES.INTERNAL_ERROR, { cause: error })
  }

  const voucherUuid = String(voucher.uuid).toLowerCase()
  for (const row of (data ?? []) as Array<{
    voucher_id?: number | null
    giveaway_pool?: unknown
    commissioner?: { uuid: string, role?: string | null } | { uuid: string, role?: string | null }[] | null
  }>) {
    const person = Array.isArray(row.commissioner) ? row.commissioner[0] : row.commissioner
    if (!person?.uuid || person.role !== 'commissioner') {
      continue
    }
    if (Number(row.voucher_id) === Number(voucher.id)) {
      return person.uuid
    }
    const inPool = readPromoQrGiveawayPool(row.giveaway_pool)
      .some(entry => entry.voucherUuid === voucherUuid)
    if (inPool) {
      return person.uuid
    }
  }
  return null
}
