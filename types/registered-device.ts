import type { EquipmentStatus } from '~/utils/constants'

/** One time a device was on a booking: which customer used it, and when. */
export interface PublicDeviceUsage {
  /** The assignment uuid. */
  uuid: string
  rentalUuid: string
  rentalCode: string
  rentalStatus: string
  customerName: string
  startsOn: string
  endsOn: string
  assignedAt: string
  /** Null while the booking still holds the device. */
  releasedAt: string | null
}

export interface AdminDeviceUsageResponse {
  items: PublicDeviceUsage[]
  page: number
  pageSize: number
  total: number
}

/** A device that was on a booking and has since been released. Kept on the booking as a record. */
export interface PublicRentalDeviceRecord {
  /** The assignment uuid: one record per time the device was put on the booking. */
  uuid: string
  deviceUuid: string
  label: string | null
  assetCode: string
  productName: string
  assignedAt: string
  releasedAt: string
}

export interface PublicRegisteredDevice {
  uuid: string
  publicCode: string
  pageUrl: string
  label: string | null
  assetCode: string
  serialNumber: string | null
  condition: string
  status: EquipmentStatus
  bagPin: string | null
  wifiName: string | null
  wifiPassword: string | null
  bagContents: string[]
  notes: string | null
  usageCount: number
  product: {
    uuid: string
    name: string
    sku: string
    includedAccessories: string[]
  }
  assignment: {
    uuid: string
    rentalUuid: string
    rentalCode: string
    customerName: string
    startsOn: string
    endsOn: string
    assignedAt: string
  } | null
  hosted: {
    commissionerUuid: string
    commissionerName: string
  } | null
  updatedAt: string | null
}

export interface AdminMostRentedDevice {
  uuid: string
  label: string
  productName: string
  rentals: number
}

export interface AdminRegisteredDeviceListResponse {
  items: PublicRegisteredDevice[]
  page: number
  pageSize: number
  total: number
  ready: boolean
  /** Top registered units by lifetime assignment count. */
  mostRented: AdminMostRentedDevice[]
}

/** Public QR scan before booking unlock — no bag pin, Wi‑Fi, or booking secrets. */
export interface PublicDeviceLockedPreview {
  locked: true
  label: string
  productName: string
}

export interface PublicDevicePage {
  locked?: false
  label: string
  assetCode: string
  serialNumber: string | null
  status: EquipmentStatus
  productName: string
  bagPin: string | null
  wifiName: string | null
  wifiPassword: string | null
  bagContents: string[]
  booking: {
    customerName: string
    customerFirstName: string | null
    rentalCode: string
    startsOn: string
    endsOn: string
    returnAt: string | null
  } | null
}

/** Booking-code lookup (Settings main QR) — one or more assigned units for an active rental. */
export interface PublicDeviceLookupResponse {
  devices: PublicDevicePage[]
}
