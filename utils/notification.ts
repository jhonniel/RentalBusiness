import { formatBusinessDateTime } from './datetime'
import { isRentalCode } from './rental'

const ISO_TIMESTAMP = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})/g

export function customerNotificationHref(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return null
  }

  const page = (metadata as { page?: unknown }).page
  if (page === 'profile') {
    return '/profile'
  }
  if (page === 'commissioner-equipment') {
    return '/commissioner/equipment'
  }

  const rentalCode = (metadata as { rentalCode?: unknown }).rentalCode
  if (page === 'commissioner-booking' && typeof rentalCode === 'string' && isRentalCode(rentalCode)) {
    return `/commissioner/bookings/${rentalCode}`
  }
  if (typeof rentalCode !== 'string' || !isRentalCode(rentalCode)) {
    return null
  }

  return `/rentals/${rentalCode}`
}

export function notificationDedupeKey(parts: Array<string | null | undefined>) {
  return parts.map(part => String(part || '').trim()).filter(Boolean).join(':')
}

/** Older reminder notices stored UTC instants. Show those in Asia/Manila. */
export function displayNotificationBody(body: string) {
  return body.replace(ISO_TIMESTAMP, (value, offset: number) => {
    try {
      const formatted = formatBusinessDateTime(value)
      const before = body.slice(Math.max(0, offset - 12), offset)
      if (/today at\s*$/i.test(before)) {
        const time = formatted.split(', ').at(-1)
        return time || formatted
      }
      return formatted
    }
    catch {
      return value
    }
  })
}

export function notificationIcon(type: string) {
  const value = type.toLowerCase()
  if (value.includes('late') || value.includes('overdue')) {
    return 'i-lucide-alarm-clock'
  }
  if (value.includes('return')) {
    return 'i-lucide-undo-2'
  }
  if (value.includes('pickup')) {
    return 'i-lucide-package'
  }
  if (value.includes('payment') || value.includes('paid')) {
    return 'i-lucide-wallet'
  }
  if (value.includes('archiv') || value.includes('cancel') || value.includes('expired') || value.includes('reject')) {
    return 'i-lucide-archive'
  }
  if (value.includes('approv')) {
    return 'i-lucide-badge-check'
  }
  if (value.includes('confirm')) {
    return 'i-lucide-calendar-check'
  }
  if (value.includes('received') || value.includes('submit')) {
    return 'i-lucide-inbox'
  }
  if (value.includes('referral') || value.includes('invite')) {
    return 'i-lucide-user-plus'
  }
  return 'i-lucide-bell'
}
