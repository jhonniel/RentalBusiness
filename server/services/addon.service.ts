import type { H3Event } from 'h3'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '../../types/database.types'
import type { AdminAddonListResponse, PublicAddon, PublicAddonOffer, RentalAddonQuoteLine, RentalAddonSelection } from '../../types/addon'
import type { AddonBindInput, AddonInput } from '../../utils/addon-validation'
import { STORAGE_BUCKETS } from '../../utils/storage'
import { expandAddonSelections, expandBoundAddonUuids, quoteAddonLine, sumAddonQuoteLines, toPublicAddon, toPublicAddonOffer } from '../../utils/addon'
import { AppError, ERROR_CODES } from '../utils/errors'
import { recordAudit } from '../utils/audit'
import { compressImageForStorage, type UploadPart } from '../utils/image-compress'
import {
  ADDON_BINDINGS_SETUP_MESSAGE,
  addonBindingsReady,
  archiveAddon,
  boundAddonUuidMap,
  createAddon,
  deleteAddonBindingForAddonId,
  deleteRentalAddonItemsByRentalId,
  findAddonByUuid,
  findAddonsByUuids,
  insertAddonBinding,
  insertRentalAddonItem,
  listAddons,
  listLinkedAddonUuidsForProduct,
  listLinkedAddonsForProduct,
  listRentalAddonItems,
  replaceProductAddonLinks,
  updateAddon,
  updateAddonImagePath,
} from '../repositories/addon.repository'

type Client = SupabaseClient<Database>

const ADDON_IMAGE_BUCKET = STORAGE_BUCKETS.addonImages

function supabaseUrl() {
  const config = useRuntimeConfig()
  return config.public.supabaseUrl || process.env.NUXT_PUBLIC_SUPABASE_URL || ''
}

function asPublic(row: Parameters<typeof toPublicAddon>[0]) {
  return toPublicAddon(row, supabaseUrl())
}

export async function getAdminAddons(client: Client): Promise<AdminAddonListResponse> {
  const rows = await listAddons(client, { includeArchived: true })
  if (rows === null) {
    return { items: [], ready: false, bindingsReady: false }
  }
  return {
    items: rows.map(asPublic),
    ready: true,
    bindingsReady: await addonBindingsReady(client),
  }
}

export async function saveAddon(event: H3Event, client: Client, input: AddonInput, uuid?: string) {
  const previous = uuid ? await findAddonByUuid(client, uuid) : null
  if (uuid && !previous) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const row = uuid ? await updateAddon(client, uuid, input) : await createAddon(client, input)
  if (uuid && input.status === 'archived' && row.id) {
    await deleteAddonBindingForAddonId(client, Number(row.id))
  }
  const next = asPublic(uuid && input.status === 'archived' ? { ...row, bound_addon_uuid: null } : row)

  await recordAudit(event, client, {
    action: uuid ? 'addon.update' : 'addon.create',
    entity: 'addons',
    entityId: next.uuid,
    previous: previous ? asPublic(previous) as unknown as Json : undefined,
    next: next as unknown as Json,
  })

  return next
}

export async function archiveAddonByUuid(event: H3Event, client: Client, uuid: string) {
  const previous = await findAddonByUuid(client, uuid)
  if (!previous) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  if (previous.id) {
    await deleteAddonBindingForAddonId(client, Number(previous.id))
  }
  const row = await archiveAddon(client, uuid)
  const next = asPublic({ ...row, bound_addon_uuid: null })

  await recordAudit(event, client, {
    action: 'addon.archive',
    entity: 'addons',
    entityId: uuid,
    previous: asPublic(previous) as unknown as Json,
    next: next as unknown as Json,
  })

  return next
}

export async function uploadAddonImage(
  event: H3Event,
  client: Client,
  uuid: string,
  file: UploadPart,
) {
  const current = await findAddonByUuid(client, uuid)
  if (!current) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const image = await compressImageForStorage(file, {
    label: 'add-on image',
    maxEdge: 1280,
  })
  const storagePath = `${uuid}/${crypto.randomUUID()}.${image.extension}`
  const { error } = await client.storage.from(ADDON_IMAGE_BUCKET).upload(storagePath, image.data, {
    contentType: image.type,
    upsert: false,
  })
  if (error) {
    throw new AppError('We could not upload that add-on image.', 400, ERROR_CODES.VALIDATION_ERROR, { cause: error })
  }

  let row
  try {
    row = await updateAddonImagePath(client, uuid, storagePath)
  }
  catch (caught) {
    await client.storage.from(ADDON_IMAGE_BUCKET).remove([storagePath])
    throw caught
  }

  const previousPath = current.image_storage_path || null
  if (previousPath) {
    await client.storage.from(ADDON_IMAGE_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'addon.image.upload',
    entity: 'addons',
    entityId: uuid,
    previous: { storagePath: previousPath },
    next: { storagePath },
  })

  return asPublic(row)
}

export async function removeAddonImage(event: H3Event, client: Client, uuid: string) {
  const current = await findAddonByUuid(client, uuid)
  if (!current) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }

  const previousPath = current.image_storage_path || null
  const row = await updateAddonImagePath(client, uuid, null)
  if (previousPath) {
    await client.storage.from(ADDON_IMAGE_BUCKET).remove([previousPath])
  }

  await recordAudit(event, client, {
    action: 'addon.image.delete',
    entity: 'addons',
    entityId: uuid,
    previous: { storagePath: previousPath },
  })

  return asPublic(row)
}

export async function getProductAddonOffers(
  client: Client,
  productId: number,
  options: { bookableOnly?: boolean } = {},
): Promise<PublicAddonOffer[]> {
  const rows = await listLinkedAddonsForProduct(client, productId, {
    bookableOnly: false,
    exceptRentalId: undefined,
  })
  if (rows === null) {
    return []
  }
  const offers = rows.map(row => toPublicAddonOffer(row, supabaseUrl()))
  if (!options.bookableOnly) {
    return offers
  }
  return offers.filter((offer) => {
    const partner = offer.boundAddonUuid
      ? offers.find(item => item.uuid === offer.boundAddonUuid)
      : null
    if (!offer.bookable) {
      return false
    }
    if (partner && !partner.bookable) {
      return false
    }
    return true
  })
}

export async function bindAddons(event: H3Event, client: Client, input: AddonBindInput) {
  if (!(await addonBindingsReady(client))) {
    throw new AppError(ADDON_BINDINGS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const [left, right] = await Promise.all([
    findAddonByUuid(client, input.addonUuid),
    findAddonByUuid(client, input.boundAddonUuid),
  ])
  if (!left || !right) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (left.status !== 'active' || right.status !== 'active') {
    throw new AppError('Bind two active add-ons.', 400, ERROR_CODES.VALIDATION_ERROR)
  }
  if (!left.id || !right.id) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (left.bound_addon_uuid || right.bound_addon_uuid) {
    throw new AppError('Each add-on can belong to only one pair. Unbind it first.', 409, ERROR_CODES.CONFLICT)
  }

  const lowId = Math.min(Number(left.id), Number(right.id))
  const highId = Math.max(Number(left.id), Number(right.id))
  await insertAddonBinding(client, lowId, highId)

  const nextLeft = asPublic((await findAddonByUuid(client, left.uuid))!)
  const nextRight = asPublic((await findAddonByUuid(client, right.uuid))!)

  await recordAudit(event, client, {
    action: 'addon.bind',
    entity: 'addons',
    entityId: left.uuid,
    next: { addonUuid: left.uuid, boundAddonUuid: right.uuid } as unknown as Json,
  })

  return { items: [nextLeft, nextRight] }
}

export async function unbindAddonByUuid(event: H3Event, client: Client, uuid: string) {
  if (!(await addonBindingsReady(client))) {
    throw new AppError(ADDON_BINDINGS_SETUP_MESSAGE, 409, ERROR_CODES.CONFLICT)
  }

  const current = await findAddonByUuid(client, uuid)
  if (!current?.id) {
    throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
  }
  if (!current.bound_addon_uuid) {
    throw new AppError('That add-on is not bound.', 400, ERROR_CODES.VALIDATION_ERROR)
  }

  const partnerUuid = current.bound_addon_uuid
  await deleteAddonBindingForAddonId(client, Number(current.id))

  await recordAudit(event, client, {
    action: 'addon.unbind',
    entity: 'addons',
    entityId: uuid,
    previous: { addonUuid: uuid, boundAddonUuid: partnerUuid } as unknown as Json,
  })

  const next = asPublic((await findAddonByUuid(client, uuid))!)
  return next
}

export async function getProductLinkedAddonUuids(client: Client, productId: number): Promise<string[]> {
  const linked = (await listLinkedAddonUuidsForProduct(client, productId)) ?? []
  return expandBoundAddonUuids(linked, await boundAddonUuidMap(client))
}

export async function setProductAddonLinks(
  event: H3Event,
  client: Client,
  product: { id: number, uuid: string },
  addonUuids: string[],
) {
  const linked = await replaceProductAddonLinks(client, product.id, addonUuids)
  await recordAudit(event, client, {
    action: 'product.addons',
    entity: 'products',
    entityId: product.uuid,
    next: { addonUuids: linked } as unknown as Json,
  })
  return linked
}

export async function quoteSelectedAddons(
  client: Client,
  productId: number,
  selections: RentalAddonSelection[],
  options: { exceptRentalId?: number, retainUuids?: string[], allowComplimentary?: boolean } = {},
): Promise<{ lines: RentalAddonQuoteLine[], total: number }> {
  if (!selections.length) {
    return { lines: [], total: 0 }
  }

  const retain = new Set(options.retainUuids ?? [])
  const linked = await listLinkedAddonsForProduct(client, productId, {
    bookableOnly: false,
    exceptRentalId: options.exceptRentalId,
  })
  if (linked === null) {
    throw new AppError(ADDON_SETUP_FROM_REPO(), 409, ERROR_CODES.CONFLICT)
  }

  const linkedUuids = new Set(linked.map(row => row.uuid))
  const byUuid = new Map(linked.map(row => [row.uuid, row]))

  const retainedMissing = selections
    .map(selection => selection.uuid)
    .filter(uuid => retain.has(uuid) && !byUuid.has(uuid))
  if (retainedMissing.length) {
    const rows = await findAddonsByUuids(client, retainedMissing, {
      exceptRentalId: options.exceptRentalId,
    })
    for (const row of rows) {
      byUuid.set(row.uuid, row)
    }
  }

  const boundByUuid = await boundAddonUuidMap(client)
  for (const row of byUuid.values()) {
    if (row.bound_addon_uuid) {
      boundByUuid.set(row.uuid, row.bound_addon_uuid)
    }
  }
  const expandedSelections = expandAddonSelections(selections, boundByUuid, options.retainUuids ?? [])
  const missingExpanded = expandedSelections
    .map(selection => selection.uuid)
    .filter(uuid => !byUuid.has(uuid))
  if (missingExpanded.length) {
    const rows = await findAddonsByUuids(client, missingExpanded, {
      exceptRentalId: options.exceptRentalId,
    })
    for (const row of rows) {
      byUuid.set(row.uuid, row)
    }
  }

  const seen = new Set<string>()
  const lines: RentalAddonQuoteLine[] = []

  for (const selection of expandedSelections) {
    if (seen.has(selection.uuid)) {
      throw new AppError('Each add-on can only be selected once.', 400, ERROR_CODES.VALIDATION_ERROR)
    }
    seen.add(selection.uuid)

    const addon = byUuid.get(selection.uuid)
    const kept = retain.has(selection.uuid)
    if (!addon || addon.status !== 'active') {
      throw new AppError('That add-on is not available on this kit.', 409, ERROR_CODES.CONFLICT)
    }
    const partnerLinked = Boolean(addon.bound_addon_uuid && linkedUuids.has(addon.bound_addon_uuid))
    if (!kept && ((!linkedUuids.has(addon.uuid) && !partnerLinked) || !addon.bookable)) {
      throw new AppError('That add-on is not available on this kit.', 409, ERROR_CODES.CONFLICT)
    }

    const available = Number(addon.available ?? 0)
    if (selection.quantity > available) {
      throw new AppError(
        available < 1
          ? `${addon.name} is not available right now.`
          : `Only ${available} of ${addon.name} left.`,
        409,
        ERROR_CODES.CONFLICT,
      )
    }

    const complimentary = Boolean(options.allowComplimentary && selection.complimentary)
    const priced = quoteAddonLine({
      unitPrice: complimentary ? 0 : Number(addon.unit_price),
      quantity: selection.quantity,
    })

    lines.push({
      uuid: addon.uuid,
      name: addon.name,
      quantity: priced.quantity,
      unitPrice: priced.unitPrice,
      lineTotal: priced.lineTotal,
      available,
      boundAddonUuid: addon.bound_addon_uuid ?? null,
    })
  }

  return { lines, total: sumAddonQuoteLines(lines) }
}

function ADDON_SETUP_FROM_REPO() {
  return 'Paste the product add-ons SQL in Supabase to turn on add-ons.'
}

export async function persistRentalAddonLines(
  client: Client,
  rentalId: number,
  lines: RentalAddonQuoteLine[],
) {
  if (!lines.length) {
    return
  }

  const rows = await findAddonsByUuids(client, lines.map(line => line.uuid))
  const byUuid = new Map(rows.map(row => [row.uuid, row]))

  for (const line of lines) {
    const addon = byUuid.get(line.uuid)
    if (!addon?.id) {
      throw new AppError('Add-on not found.', 404, ERROR_CODES.NOT_FOUND)
    }
    await insertRentalAddonItem(client, {
      rental_id: rentalId,
      addon_id: Number(addon.id),
      quantity: line.quantity,
      unit_price: line.unitPrice,
      line_total: line.lineTotal,
    })
  }
}

export async function replaceRentalAddonLines(
  client: Client,
  rentalId: number,
  lines: RentalAddonQuoteLine[],
) {
  await deleteRentalAddonItemsByRentalId(client, rentalId)
  await persistRentalAddonLines(client, rentalId, lines)
}

export async function retainedAddonUuidsForRental(client: Client, rentalId: number): Promise<string[]> {
  const items = await listRentalAddonItems(client, rentalId)
  return items.map((item) => {
    const addon = Array.isArray(item.addons) ? item.addons[0] : item.addons
    return addon?.uuid
  }).filter((uuid): uuid is string => Boolean(uuid))
}

export async function listActiveAddonsForAdminSelect(client: Client): Promise<PublicAddon[]> {
  const rows = await listAddons(client, { includeArchived: false })
  return (rows ?? []).map(asPublic)
}
