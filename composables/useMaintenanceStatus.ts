import { MAINTENANCE_STATUS_TTL_MS, readMaintenanceStatus } from '~/utils/maintenance-status'

export function useMaintenanceStatus() {
  const status = useState<{ enabled: boolean, expiresAt: number } | null>('maintenance-status', () => null)

  function setMaintenanceEnabled(enabled: boolean) {
    status.value = {
      enabled,
      expiresAt: Date.now() + MAINTENANCE_STATUS_TTL_MS,
    }
  }

  async function isMaintenanceEnabled() {
    const cached = readMaintenanceStatus(status.value)
    if (cached !== null) {
      return cached
    }

    try {
      const result = await $fetch<{ enabled: boolean }>('/api/maintenance', {
        query: { scope: 'status' },
      })
      const enabled = Boolean(result.enabled)
      setMaintenanceEnabled(enabled)
      return enabled
    }
    catch {
      // Fail open if the status endpoint is unavailable.
      return false
    }
  }

  return {
    enabled: computed(() => Boolean(status.value?.enabled)),
    isMaintenanceEnabled,
    setMaintenanceEnabled,
  }
}
