import { describe, expect, it } from 'vitest'
import { MAINTENANCE_STATUS_TTL_MS, readMaintenanceStatus } from '../../utils/maintenance-status'

describe('maintenance status cache', () => {
  it('reuses a fresh status and drops an expired one', () => {
    const now = 1_000
    const entry = { enabled: false, expiresAt: now + MAINTENANCE_STATUS_TTL_MS }

    expect(readMaintenanceStatus(entry, now)).toBe(false)
    expect(readMaintenanceStatus({ ...entry, enabled: true }, now)).toBe(true)
    expect(readMaintenanceStatus(entry, entry.expiresAt)).toBeNull()
    expect(readMaintenanceStatus(null, now)).toBeNull()
  })
})
