import { describe, expect, it, vi } from 'vitest'
import { chatHistoryForAi, isTrustedChatLink, withoutUntrustedChatLinks } from '../../utils/chat-security'
import { maintenanceChatInputSchema } from '../../utils/maintenance-chat-validation'
import { hasUsableSupabaseConfig, isPrivilegedSupabaseKey, supabaseModuleKey, SUPABASE_MODULE_FALLBACK_KEY } from '../../utils/supabase-config'
import { isSessionClient, markSessionClient } from '../../server/utils/session-client'

const rpc = vi.fn()
vi.mock('../../server/utils/supabase', () => ({ getSupabaseAdminClient: () => ({ rpc }) }))

const { assertSharedRateLimit, takeSharedRateLimit } = await import('../../server/services/rate-limit.service')

const origin = 'https://jryrentals.online'

function jwt(role: string) {
  return `header.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`
}

describe('chat security', () => {
  it('trusts only this site and the shop social pages', () => {
    expect(isTrustedChatLink('/products', [origin])).toBe(true)
    expect(isTrustedChatLink(`${origin}/waivers/sign/abc?token=1`, [origin])).toBe(true)
    expect(isTrustedChatLink('https://www.facebook.com/jryrentals/', [origin])).toBe(true)
    expect(isTrustedChatLink('https://jryrentals.example.com/waivers/sign/abc', [origin])).toBe(false)
    expect(isTrustedChatLink('https://www.facebook.com/someone-else', [origin])).toBe(false)
    expect(isTrustedChatLink('//example.com', [origin])).toBe(false)
    expect(isTrustedChatLink('javascript:alert(1)', [origin])).toBe(false)
  })

  it('drops untrusted links from AI replies', () => {
    expect(withoutUntrustedChatLinks('Pay at https://example.com/pay now.', [origin])).toBe('Pay at now.')
    expect(withoutUntrustedChatLinks('Message https://www.facebook.com/jryrentals/.', [origin])).toContain('facebook.com/jryrentals')
  })

  it('keeps link tokens away from the AI provider', () => {
    expect(chatHistoryForAi(`Sign ${origin}/waivers/sign/abc?token=secret`)).not.toContain('secret')
  })

  it('limits visitor message length', () => {
    expect(maintenanceChatInputSchema.safeParse({ messages: [{ role: 'user', content: 'x'.repeat(1001) }] }).success).toBe(false)
  })
})

describe('supabase keys', () => {
  it('refuses to publish privileged keys', () => {
    expect(isPrivilegedSupabaseKey(jwt('service_role'))).toBe(true)
    expect(isPrivilegedSupabaseKey('sb_secret_abc')).toBe(true)
    expect(isPrivilegedSupabaseKey(jwt('anon'))).toBe(false)
    expect(supabaseModuleKey(jwt('service_role'))).toBe(SUPABASE_MODULE_FALLBACK_KEY)
    expect(hasUsableSupabaseConfig('https://abc.supabase.co', jwt('service_role'))).toBe(false)
  })

  it('marks session clients', () => {
    expect(isSessionClient(markSessionClient({}))).toBe(true)
    expect(isSessionClient({})).toBe(false)
  })
})

describe('shared rate limit', () => {
  it('uses the shared counter and falls back to memory', async () => {
    rpc.mockResolvedValueOnce({ data: false, error: null })
    await expect(assertSharedRateLimit('a', 1, 60_000)).rejects.toMatchObject({ statusCode: 429 })
    expect(rpc.mock.calls[0]?.[1].p_key_hash).toMatch(/^[a-f0-9]{64}$/)

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'missing' } })
    expect(await takeSharedRateLimit('b', 1, 60_000)).toBe(true)
    expect(await takeSharedRateLimit('b', 1, 60_000)).toBe(false)
  })
})
