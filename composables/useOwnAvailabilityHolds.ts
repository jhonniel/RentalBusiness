import type { OwnAvailabilityHolds } from '~/types/availability'

export function useOwnAvailabilityHolds(source: () => {
  enabled?: boolean
  productUuid?: string
  productSlug?: string
}) {
  const { isAuthenticated, authHeaders } = useAuth()
  const holds = ref<OwnAvailabilityHolds | null>(null)
  const query = computed(source)
  const canLoad = computed(() => Boolean(
    query.value.enabled
    && isAuthenticated.value
    && (query.value.productUuid || query.value.productSlug),
  ))
  const dates = computed(() => new Set((holds.value?.dates ?? []).map(date => date.slice(0, 10))))

  async function load() {
    if (!canLoad.value) {
      holds.value = null
      return
    }

    try {
      holds.value = await $fetch<OwnAvailabilityHolds>('/api/availability/holds', {
        headers: authHeaders(),
        query: {
          ...(query.value.productUuid ? { productUuid: query.value.productUuid } : {}),
          ...(query.value.productSlug ? { productSlug: query.value.productSlug } : {}),
        },
      })
    }
    catch {
      holds.value = null
    }
  }

  watch([canLoad, query], () => {
    void load()
  }, { immediate: true, deep: true })

  return {
    holds,
    dates,
    canLoad,
    load,
  }
}
