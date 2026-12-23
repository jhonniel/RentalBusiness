export interface AvailabilityResponse {
  product: {
    uuid: string
    slug: string
    name: string
    sku: string
  }
  startsOn: string
  endsOn: string
  pickupTime: string
  pickupAt: string
  returnAt: string
  capacity: number
  booked: number
  available: number
  requested: number
  canFulfill: boolean
}

export interface AvailabilityCalendar {
  product: {
    uuid: string
    slug: string
    name: string
    sku: string
  }
  from: string
  to: string
  quantity: number
  capacity: number
  unavailableDates: string[]
  bookedDates: string[]
  /** Asia/Manila days the daily sale is still on. Empty when the daily sale is off or the daily price is hidden. */
  dailySaleDates: string[]
  /** Asia/Manila days the hourly sale is still on. Empty when hourly rental or the hourly sale is off. */
  hourlySaleDates: string[]
  occupyingWindows: {
    pickupAt: string
    returnAt: string
    quantity: number
  }[]
}

export interface OwnAvailabilityHolds {
  product: {
    uuid: string
    slug: string
    name: string
  }
  from: string
  to: string
  dates: string[]
}

export interface PublicBlockedDate {
  uuid: string
  startsOn: string
  endsOn: string
  reason: string | null
  productUuid: string
  productName: string
}
