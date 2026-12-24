export type AddonStatus = 'active' | 'archived'

export interface PublicAddon {
  uuid: string
  name: string
  description: string
  unitPrice: number
  quantity: number
  heldQuantity: number
  available: number
  bookable: boolean
  status: AddonStatus
  imageUrl: string | null
  updatedAt: string | null
  /** Partner add-on uuid when this item is bound into a pair. */
  boundAddonUuid: string | null
}

export interface PublicAddonOffer {
  uuid: string
  name: string
  description: string
  unitPrice: number
  available: number
  bookable: boolean
  imageUrl: string | null
  boundAddonUuid?: string | null
}

export interface PublicRentalAddonItem {
  uuid: string
  quantity: number
  unitPrice: number
  lineTotal: number
  boundAddonUuid?: string | null
  addon: {
    uuid: string
    name: string
    imageUrl: string | null
    /** Catalog price when the line was saved; used to keep a complimentary booking free. */
    catalogUnitPrice?: number
  }
}

export interface AdminAddonListResponse {
  items: PublicAddon[]
  ready: boolean
  bindingsReady: boolean
}

export interface AddonOfferGroup {
  key: string
  members: PublicAddonOffer[]
  unitPrice: number
  available: number
  bookable: boolean
}

export interface RentalAddonSelection {
  uuid: string
  quantity: number
  /** Admin-only: waive the catalog fee on this booking line. Customers cannot send this. */
  complimentary?: boolean
}

export interface RentalAddonQuoteLine {
  uuid: string
  name: string
  quantity: number
  unitPrice: number
  lineTotal: number
  available: number
  boundAddonUuid?: string | null
}
