import { isRentalCode } from './rental'

export function customerNotificationHref(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null
  }

  const rentalCode = (metadata as { rentalCode?: unknown }).rentalCode
  if (typeof rentalCode !== 'string' || !isRentalCode(rentalCode)) {
    return null
  }

  return `/rentals/${rentalCode}`
}

export function notificationDedupeKey(parts: Array<string | null | undefined>) {
  return parts.map(part => String(part || '').trim()).filter(Boolean).join(':')
}
