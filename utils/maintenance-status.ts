export const MAINTENANCE_STATUS_TTL_MS = 30_000

export function readMaintenanceStatus(
  entry: { enabled: boolean, expiresAt: number } | null | undefined,
  now = Date.now(),
): boolean | null {
  if (!entry || entry.expiresAt <= now) {
    return null
  }
  return entry.enabled
}
