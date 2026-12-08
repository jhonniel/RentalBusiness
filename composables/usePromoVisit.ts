import type { PublicPromoQr } from '~/types/promo-qr'
import { SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY } from '~/utils/social-giveaway'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Kept for the tab when storage is blocked (private browsing).
let memoryVisitorId = ''

/**
 * A random id for this browser, shared by the giveaways and the visit count.
 * It carries no personal data; it only tells one browser from another.
 */
export function promoVisitorId() {
  try {
    let id = localStorage.getItem(SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY)
    if (!id || !UUID_RE.test(id)) {
      id = crypto.randomUUID()
      localStorage.setItem(SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY, id)
    }
    return id
  }
  catch {
    memoryVisitorId ||= crypto.randomUUID()
    return memoryVisitorId
  }
}

/**
 * Tells the server that a promotion page was opened, so the shop can see how many people scanned the QR.
 * Sent from the browser only, so link previews and search robots are not counted.
 * A signed-in administrator checking the page is not counted either.
 */
export function usePromoVisit(promo: Ref<PublicPromoQr | null | undefined>) {
  const { isAdmin } = useAuth()

  onMounted(() => {
    const code = promo.value?.code
    if (!code || isAdmin.value) {
      return
    }
    // Counting must never get in the visitor's way: a failure is ignored.
    void $fetch(`/api/promo/${code}/visit`, {
      method: 'POST',
      body: { visitorId: promoVisitorId() },
    }).catch(() => {})
  })
}
