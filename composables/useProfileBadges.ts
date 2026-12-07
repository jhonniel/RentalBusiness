import { VERIFIED_TIERS, type VerifiedTier } from '~/utils/customer-badges'

export interface ProfileBadges {
  returningClient: boolean
  verifiedClient: boolean
  /** Colour of the verified badge. Null when the customer is not verified. */
  verifiedTier: VerifiedTier | null
  /** The account is a commissioner. Shown on the avatar. */
  commissioner: boolean
}

/** One request per profile, even when the avatar and the name both ask at the same time. */
const inFlight = new Map<string, Promise<void>>()

/**
 * Resolves badges for a profile uuid: Returning Client or Commissioner (avatar) and verified (name).
 * The signed-in user can load their own; admins can load any customer.
 * Results are cached app-wide so every avatar and name reuses them.
 */
export function useProfileBadges(uuid: MaybeRefOrGetter<string | null | undefined>) {
  const cache = useState<Record<string, ProfileBadges>>('profile-badges-by-uuid', () => ({}))
  const { profile, session, authHeaders, isAdmin } = useAuth()
  const targetUuid = computed(() => {
    const value = toValue(uuid)
    return typeof value === 'string' && value.trim() ? value.trim() : null
  })

  const badges = computed(() => (targetUuid.value ? cache.value[targetUuid.value] : undefined))
  const returningClient = computed(() => Boolean(badges.value?.returningClient))
  const verifiedClient = computed(() => Boolean(badges.value?.verifiedClient))
  const verifiedTier = computed(() => badges.value?.verifiedTier ?? null)
  // The signed-in user's own role is already known, so their badge does not wait for the lookup.
  const commissioner = computed(() => Boolean(badges.value?.commissioner)
    || Boolean(targetUuid.value && profile.value?.uuid === targetUuid.value && profile.value.role === 'commissioner'))

  function ensureLoaded() {
    const id = targetUuid.value
    if (!id || !import.meta.client || !session.value?.access_token) {
      return
    }
    if (cache.value[id] || inFlight.has(id)) {
      return
    }
    if (profile.value?.uuid !== id && !isAdmin.value) {
      return
    }

    const request = $fetch<ProfileBadges>(`/api/profiles/${id}/badges`, { headers: authHeaders() })
      .then((result) => {
        cache.value = {
          ...cache.value,
          [id]: {
            returningClient: Boolean(result.returningClient),
            verifiedClient: Boolean(result.verifiedClient),
            verifiedTier: VERIFIED_TIERS.find(tier => tier === result.verifiedTier) ?? null,
            commissioner: Boolean(result.commissioner),
          },
        }
      })
      .catch(() => {
        // Leave it unloaded so the badges simply stay hidden and a later visit can retry.
      })
      .finally(() => {
        inFlight.delete(id)
      })
    inFlight.set(id, request)
  }

  watch([targetUuid, session, () => profile.value?.uuid, isAdmin], ensureLoaded, { immediate: true })

  return {
    returningClient,
    verifiedClient,
    verifiedTier,
    commissioner,
  }
}
