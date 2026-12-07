import type { PromoQrGiveawayResult, PublicPromoQr } from '~/types/promo-qr'
import type { PublicSocialAdVoucher } from '~/types/social-link'
import {
  PROMO_QR_GIVEAWAY_EMPTY_MESSAGE,
  PROMO_QR_OPENED_LINKS_STORAGE_KEY,
  promoQrRequiredLinksOpened,
} from '~/utils/promo-qr'
import { SOCIAL_GIVEAWAY_VISITOR_STORAGE_KEY } from '~/utils/social-giveaway'

/**
 * checking: asking the server whether this visitor already has a voucher.
 * ready: waiting for the visitor (open the buttons, or tap to try again).
 * drawing: the server is picking a voucher. drawn: `voucher` is set.
 * unavailable: nothing can be handed out right now.
 */
export type PromoGiveawayStatus = 'idle' | 'checking' | 'ready' | 'drawing' | 'drawn' | 'unavailable'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Random voucher giveaway on a promotion page. The server picks the voucher and remembers it
 * for this visitor; this only tracks which "follow us" buttons were opened and asks for the voucher.
 */
export function usePromoGiveaway(promo: Ref<PublicPromoQr | null | undefined>) {
  const status = ref<PromoGiveawayStatus>('idle')
  const voucher = ref<PublicSocialAdVoucher | null>(null)
  const openedLinkUuids = ref<string[]>([])
  const message = ref('')

  const giveaway = computed(() => promo.value?.giveaway ?? null)
  const code = computed(() => promo.value?.code ?? '')
  const requiredUuids = computed(() => (giveaway.value?.requiredLinks ?? []).map(link => link.uuid))
  const allOpened = computed(() => promoQrRequiredLinksOpened(requiredUuids.value, openedLinkUuids.value))

  // Kept for the tab when storage is blocked (private browsing).
  let memoryVisitorId = ''

  /** A random id for this browser. It carries no personal data; it only finds the same voucher again. */
  function visitorId() {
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

  function readOpened() {
    try {
      const stored = JSON.parse(sessionStorage.getItem(PROMO_QR_OPENED_LINKS_STORAGE_KEY) || '{}') as Record<string, unknown>
      const list = stored?.[code.value]
      return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string' && UUID_RE.test(item)) : []
    }
    catch {
      return []
    }
  }

  function saveOpened() {
    try {
      // Only this promotion is kept, so the list stays small.
      sessionStorage.setItem(PROMO_QR_OPENED_LINKS_STORAGE_KEY, JSON.stringify({ [code.value]: openedLinkUuids.value }))
    }
    catch {
      // Storage can be blocked; the opened buttons are still remembered while the page stays open.
    }
  }

  function errorText(caught: unknown, fallback: string) {
    const data = typeof caught === 'object' && caught && 'data' in caught
      ? (caught as { data?: { message?: string } }).data
      : null
    return data?.message || fallback
  }

  function apply(result: PromoQrGiveawayResult) {
    if (result.status === 'drawn' && result.voucher) {
      voucher.value = result.voucher
      status.value = 'drawn'
      return
    }
    if (result.status === 'unavailable') {
      message.value = result.message || PROMO_QR_GIVEAWAY_EMPTY_MESSAGE
      status.value = 'unavailable'
      return
    }
    status.value = 'ready'
  }

  function markOpened(uuid: string) {
    if (!requiredUuids.value.includes(uuid) || openedLinkUuids.value.includes(uuid)) {
      return
    }
    openedLinkUuids.value = [...openedLinkUuids.value, uuid]
    saveOpened()
  }

  async function draw() {
    if (!giveaway.value || status.value === 'drawing' || status.value === 'drawn' || !allOpened.value) {
      return
    }
    message.value = ''
    status.value = 'drawing'
    try {
      apply(await $fetch<PromoQrGiveawayResult>(`/api/promo/${code.value}/giveaway`, {
        method: 'POST',
        body: { visitorId: visitorId(), openedLinkUuids: openedLinkUuids.value },
      }))
    }
    catch (caught) {
      message.value = errorText(caught, 'We could not get your voucher. Please try again.')
      status.value = 'ready'
    }
  }

  async function start() {
    if (!giveaway.value || status.value !== 'idle') {
      return
    }
    openedLinkUuids.value = readOpened()
    status.value = 'checking'
    try {
      apply(await $fetch<PromoQrGiveawayResult>(`/api/promo/${code.value}/giveaway`, {
        query: { visitorId: visitorId() },
      }))
    }
    catch (caught) {
      message.value = errorText(caught, 'We could not check your voucher. Please try again.')
      status.value = 'ready'
      return
    }
    // No rule to meet, or it was met before a reload: the voucher is drawn right away.
    // (`apply` moved the status on, which the type checker cannot see through the call.)
    if ((status.value as PromoGiveawayStatus) === 'ready' && allOpened.value) {
      await draw()
    }
  }

  /** Coming back from Facebook or Instagram: once every button was opened, the voucher is drawn. */
  function onVisible() {
    if (document.visibilityState === 'visible' && status.value === 'ready' && allOpened.value && requiredUuids.value.length) {
      void draw()
    }
  }

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisible)
    void start()
  })
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible)
  })

  return { status, voucher, openedLinkUuids, allOpened, message, markOpened, draw }
}
