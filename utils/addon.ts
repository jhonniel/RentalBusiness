import type { AddonOfferGroup, AddonStatus, PublicAddon, PublicAddonOffer, PublicRentalAddonItem, RentalAddonQuoteLine } from '~/types/addon'
import { fromMinorUnits, toMinorUnits } from './currency'
import { STORAGE_BUCKETS, publicStorageUrl } from './storage'

export interface AddonRow {
  id?: number
  uuid: string
  name: string
  description: string
  unit_price: number
  quantity: number
  bookable: boolean
  status: AddonStatus
  image_storage_path?: string | null
  updated_at?: string | null
  held_quantity?: number | null
  available?: number | null
  bound_addon_uuid?: string | null
}

export interface RentalAddonItemRow {
  uuid: string
  quantity: number
  unit_price: number
  line_total: number
  bound_addon_uuid?: string | null
  addons: {
    uuid: string
    name: string
    image_storage_path?: string | null
    unit_price?: number | null
  } | {
    uuid: string
    name: string
    image_storage_path?: string | null
    unit_price?: number | null
  }[] | null
}

export function publicAddonImageUrl(supabaseUrl: string, storagePath: string): string {
  return publicStorageUrl(supabaseUrl, STORAGE_BUCKETS.addonImages, storagePath)
}

export function quoteAddonLine(input: {
  unitPrice: number
  quantity: number
}) {
  const quantity = Math.max(1, Math.trunc(input.quantity))
  const unitPrice = Math.max(0, Number(input.unitPrice))
  // Flat fee for the whole booking — not multiplied by days or hours.
  const lineTotal = fromMinorUnits(toMinorUnits(unitPrice) * quantity)
  return {
    unitPrice,
    quantity,
    lineTotal,
  }
}

export function toPublicAddon(row: AddonRow, supabaseUrl = ''): PublicAddon {
  const quantity = Number(row.quantity)
  const held = Math.max(0, Number(row.held_quantity ?? 0))
  const available = row.available === null || row.available === undefined
    ? Math.max(0, quantity - held)
    : Math.max(0, Number(row.available))
  const path = row.image_storage_path || null
  return {
    uuid: row.uuid,
    name: row.name,
    description: row.description ?? '',
    unitPrice: Number(row.unit_price),
    quantity,
    heldQuantity: held,
    available,
    bookable: Boolean(row.bookable),
    status: row.status === 'archived' ? 'archived' : 'active',
    imageUrl: path && supabaseUrl ? publicAddonImageUrl(supabaseUrl, path) : null,
    updatedAt: row.updated_at ?? null,
    boundAddonUuid: row.bound_addon_uuid ?? null,
  }
}

export function toPublicAddonOffer(row: AddonRow, supabaseUrl = ''): PublicAddonOffer {
  const addon = toPublicAddon(row, supabaseUrl)
  return {
    uuid: addon.uuid,
    name: addon.name,
    description: addon.description,
    unitPrice: addon.unitPrice,
    available: addon.available,
    bookable: addon.bookable,
    imageUrl: addon.imageUrl,
    boundAddonUuid: addon.boundAddonUuid,
  }
}

export function toPublicRentalAddonItem(row: RentalAddonItemRow, supabaseUrl = ''): PublicRentalAddonItem {
  const addon = Array.isArray(row.addons) ? row.addons[0] : row.addons
  if (!addon) {
    throw new Error('Rental add-on item is missing an add-on.')
  }
  const path = addon.image_storage_path || null
  return {
    uuid: row.uuid,
    quantity: Number(row.quantity),
    unitPrice: Number(row.unit_price),
    lineTotal: Number(row.line_total),
    boundAddonUuid: row.bound_addon_uuid ?? null,
    addon: {
      uuid: addon.uuid,
      name: addon.name,
      imageUrl: path && supabaseUrl ? publicAddonImageUrl(supabaseUrl, path) : null,
      catalogUnitPrice: addon.unit_price === null || addon.unit_price === undefined
        ? undefined
        : Number(addon.unit_price),
    },
  }
}

export function sumAddonQuoteLines(lines: RentalAddonQuoteLine[]) {
  return fromMinorUnits(lines.reduce((sum, line) => sum + toMinorUnits(line.lineTotal), 0))
}

export function addonGroupName(members: Array<{ name: string }>) {
  return members.map(member => member.name).join(' + ')
}

export function groupAddonOffers(offers: PublicAddonOffer[]): AddonOfferGroup[] {
  const byUuid = new Map(offers.map(offer => [offer.uuid, offer]))
  const used = new Set<string>()
  const groups: AddonOfferGroup[] = []

  for (const offer of offers) {
    if (used.has(offer.uuid)) {
      continue
    }
    const partnerUuid = offer.boundAddonUuid || null
    const partner = partnerUuid ? byUuid.get(partnerUuid) : undefined
    if (partner && (partner.boundAddonUuid || null) === offer.uuid) {
      const members = [offer, partner].sort((left, right) => left.name.localeCompare(right.name))
      used.add(offer.uuid)
      used.add(partner.uuid)
      groups.push({
        key: members.map(member => member.uuid).join(':'),
        members,
        unitPrice: fromMinorUnits(members.reduce((sum, member) => sum + toMinorUnits(member.unitPrice), 0)),
        available: Math.min(...members.map(member => member.available)),
        bookable: members.every(member => member.bookable),
      })
      continue
    }
    used.add(offer.uuid)
    groups.push({
      key: offer.uuid,
      members: [offer],
      unitPrice: offer.unitPrice,
      available: offer.available,
      bookable: offer.bookable,
    })
  }

  return groups
}

export function groupAddonQuoteLines(lines: RentalAddonQuoteLine[]) {
  const byUuid = new Map(lines.map(line => [line.uuid, line]))
  const used = new Set<string>()
  const groups: Array<{ key: string, name: string, lineTotal: number }> = []

  for (const line of lines) {
    if (used.has(line.uuid)) {
      continue
    }
    const partner = line.boundAddonUuid ? byUuid.get(line.boundAddonUuid) : undefined
    if (partner && (partner.boundAddonUuid || null) === line.uuid) {
      const members = [line, partner].sort((left, right) => left.name.localeCompare(right.name))
      used.add(line.uuid)
      used.add(partner.uuid)
      groups.push({
        key: members.map(member => member.uuid).join(':'),
        name: addonGroupName(members),
        lineTotal: fromMinorUnits(members.reduce((sum, member) => sum + toMinorUnits(member.lineTotal), 0)),
      })
      continue
    }
    used.add(line.uuid)
    groups.push({
      key: line.uuid,
      name: line.name,
      lineTotal: line.lineTotal,
    })
  }

  return groups
}

export function expandBoundAddonUuids(
  uuids: string[],
  boundByUuid: Map<string, string | null | undefined>,
) {
  const next = new Set(uuids)
  for (const uuid of uuids) {
    const partner = boundByUuid.get(uuid)
    if (partner) {
      next.add(partner)
    }
  }
  return [...next]
}

export function expandAddonSelections<T extends { uuid: string, quantity: number, complimentary?: boolean }>(
  selections: T[],
  boundByUuid: Map<string, string | null | undefined>,
  retainUuids: string[] = [],
) {
  const retain = new Set(retainUuids)
  const selected = new Set(selections.map(selection => selection.uuid))
  const keepingHistoricalSolo = retain.size > 0 && selections.every(selection => retain.has(selection.uuid))
  const next = [...selections]

  for (const selection of selections) {
    const partner = boundByUuid.get(selection.uuid)
    if (!partner || selected.has(partner)) {
      continue
    }
    if (keepingHistoricalSolo && retain.has(selection.uuid) && !retain.has(partner)) {
      continue
    }
    next.push({ ...selection, uuid: partner })
    selected.add(partner)
  }

  return next
}

export function groupBoundCatalogItems<T extends { uuid: string, name: string, boundAddonUuid?: string | null }>(
  items: T[],
) {
  const byUuid = new Map(items.map(item => [item.uuid, item]))
  const used = new Set<string>()
  const groups: Array<{ key: string, members: T[] }> = []

  for (const item of items) {
    if (used.has(item.uuid)) {
      continue
    }
    const partnerUuid = item.boundAddonUuid || null
    const partner = partnerUuid ? byUuid.get(partnerUuid) : undefined
    if (partner && (partner.boundAddonUuid || null) === item.uuid) {
      const members = [item, partner].sort((left, right) => left.name.localeCompare(right.name))
      used.add(item.uuid)
      used.add(partner.uuid)
      groups.push({
        key: members.map(member => member.uuid).join(':'),
        members,
      })
      continue
    }
    used.add(item.uuid)
    groups.push({
      key: item.uuid,
      members: [item],
    })
  }

  return groups
}

export function bookableAddonOffers(offers: PublicAddonOffer[]) {
  return groupAddonOffers(offers)
    .filter(group => group.bookable)
    .flatMap(group => group.members)
}

export function groupRentalAddonItems(items: PublicRentalAddonItem[]) {
  const byUuid = new Map(items.map(item => [item.addon.uuid, item]))
  const used = new Set<string>()
  const groups: Array<{
    key: string
    name: string
    items: PublicRentalAddonItem[]
    lineTotal: number
    quantity: number
  }> = []

  for (const item of items) {
    if (used.has(item.addon.uuid)) {
      continue
    }
    const partner = item.boundAddonUuid ? byUuid.get(item.boundAddonUuid) : undefined
    if (partner && (partner.boundAddonUuid || null) === item.addon.uuid) {
      const members = [item, partner].sort((left, right) => left.addon.name.localeCompare(right.addon.name))
      used.add(item.addon.uuid)
      used.add(partner.addon.uuid)
      groups.push({
        key: members.map(member => member.uuid).join(':'),
        name: addonGroupName(members.map(member => member.addon)),
        items: members,
        lineTotal: fromMinorUnits(members.reduce((sum, member) => sum + toMinorUnits(member.lineTotal), 0)),
        quantity: Math.min(...members.map(member => member.quantity)),
      })
      continue
    }
    used.add(item.addon.uuid)
    groups.push({
      key: item.uuid,
      name: item.addon.name,
      items: [item],
      lineTotal: item.lineTotal,
      quantity: item.quantity,
    })
  }

  return groups
}
