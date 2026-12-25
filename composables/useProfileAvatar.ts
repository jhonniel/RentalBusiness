const inFlight = new Map<string, Promise<void>>()

export function useProfileAvatar(uuid: MaybeRefOrGetter<string | null | undefined>) {
  const cache = useState<Record<string, string | null>>('profile-avatar-choice-by-uuid', () => ({}))
  const targetUuid = computed(() => {
    const value = toValue(uuid)
    return typeof value === 'string' && value.trim() ? value.trim() : null
  })

  const choice = computed(() => (targetUuid.value ? cache.value[targetUuid.value] ?? null : null))

  function remember(id: string, next: string | null) {
    cache.value = { ...cache.value, [id]: next }
  }

  async function load() {
    const id = targetUuid.value
    if (!id || !import.meta.client) {
      return
    }
    if (Object.prototype.hasOwnProperty.call(cache.value, id)) {
      return
    }
    const pending = inFlight.get(id)
    if (pending) {
      await pending
      return
    }

    const requestFetch = $fetch as (url: string) => Promise<{ choice?: string | null }>
    const request = requestFetch(`/api/profiles/${id}/avatar`)
      .then((payload) => {
        remember(id, payload.choice || null)
      })
      .catch(() => {
        remember(id, null)
      })
      .finally(() => {
        inFlight.delete(id)
      })

    inFlight.set(id, request)
    await request
  }

  watch(targetUuid, () => {
    void load()
  }, { immediate: true })

  return { choice, remember }
}

export function rememberProfileAvatar(uuid: string, choice: string | null) {
  const cache = useState<Record<string, string | null>>('profile-avatar-choice-by-uuid', () => ({}))
  cache.value = { ...cache.value, [uuid]: choice }
}
