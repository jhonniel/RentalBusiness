import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ensureBookingCustomer, ensureChatBookingCustomer } from '../../server/services/booking-customer'

const db = vi.hoisted(() => ({
  createUser: vi.fn(),
  generateLink: vi.fn(),
  findProfileByUserId: vi.fn(),
  findProfileIdentity: vi.fn(),
  findProfileAccess: vi.fn(),
  updateOwnProfile: vi.fn(),
}))

vi.mock('../../server/utils/supabase', () => ({
  getSupabaseAdminClient: () => ({ auth: { admin: { createUser: db.createUser, generateLink: db.generateLink } } }),
}))
vi.mock('../../server/repositories/profile.repository', () => ({
  findProfileByUserId: db.findProfileByUserId,
  findProfileIdentity: db.findProfileIdentity,
  findProfileIdentityByUuid: vi.fn(),
  findProfileAccess: db.findProfileAccess,
  updateOwnProfile: db.updateOwnProfile,
}))

const client = {} as Parameters<typeof ensureChatBookingCustomer>[0]
const input = { email: 'ana@example.com', firstName: 'Other', lastName: 'Name', phone: '09170000000' }

describe('booking customer protection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { siteUrl: 'https://jryrentals.online' } }))
    db.createUser.mockResolvedValue({ data: { user: null }, error: { code: 'email_exists', message: 'already registered' } })
    db.generateLink.mockResolvedValue({ data: { user: { id: 'user-1' }, properties: { action_link: 'https://example.com' } }, error: null })
    db.findProfileIdentity.mockResolvedValue({ id: 7 })
    db.findProfileAccess.mockResolvedValue({ id: 7, deleted: false })
    db.findProfileByUserId.mockResolvedValue({ role: 'customer', first_name: 'Ana', last_name: 'Cruz', phone: null })
  })

  it('keeps an existing customer name from chat and fills only empty fields', async () => {
    await ensureChatBookingCustomer(client, input)
    expect(db.updateOwnProfile).toHaveBeenCalledWith(client, 'user-1', { firstName: 'Ana', lastName: 'Cruz', phone: '09170000000' })
  })

  it('never changes an admin profile', async () => {
    db.findProfileByUserId.mockResolvedValue({ role: 'admin', first_name: 'Shop', last_name: 'Owner', phone: null })
    await expect(ensureChatBookingCustomer(client, input)).rejects.toThrow()
    await expect(ensureBookingCustomer(client, input)).rejects.toThrow()
    expect(db.updateOwnProfile).not.toHaveBeenCalled()
  })

  it('keeps existing details for commissioner bookings', async () => {
    await ensureBookingCustomer(client, input, { keepExistingContact: true })
    expect(db.updateOwnProfile).toHaveBeenCalledWith(client, 'user-1', expect.objectContaining({ firstName: 'Ana' }))
  })

  it('still lets the shop update details', async () => {
    await ensureBookingCustomer(client, input)
    expect(db.updateOwnProfile).toHaveBeenCalledWith(client, 'user-1', expect.objectContaining({ firstName: 'Other' }))
  })
})
