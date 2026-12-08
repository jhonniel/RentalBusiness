import { describe, expect, it } from 'vitest'
import {
  MAX_ATTEMPTS,
  RECURRING_EXPENSES_PATH,
  recurringExpensesUrl,
  triggerRecurringExpenses,
} from '../../cloudflare/recurring-expenses/src/index'

const env = { SITE_URL: 'https://jryrentals.online', CRON_SECRET: 'cron-secret-for-tests' }

function fakeSite(answers: Array<number | 'network'>) {
  const calls: Array<{ url: string, init: RequestInit }> = []
  const waits: number[] = []
  const fetchImpl = async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)]!
    if (answer === 'network') {
      throw new TypeError('fetch failed')
    }
    return new Response(answer < 400 ? '{"job":"recurring-expenses","posted":2}' : 'nope', { status: answer })
  }
  async function wait(ms: number) {
    waits.push(ms)
  }
  return { calls, waits, fetchImpl, wait }
}

describe('Cloudflare recurring expense job', () => {
  it('builds the site address from SITE_URL and only allows https', () => {
    expect(recurringExpensesUrl('https://jryrentals.online')).toBe(`https://jryrentals.online${RECURRING_EXPENSES_PATH}`)
    expect(recurringExpensesUrl('https://jryrentals.online/some/page?x=1')).toBe(`https://jryrentals.online${RECURRING_EXPENSES_PATH}`)
    expect(() => recurringExpensesUrl('http://jryrentals.online')).toThrow('https')
    expect(() => recurringExpensesUrl('not a url')).toThrow('SITE_URL')
  })

  it('posts to the site with the secret in the Authorization header, never in the address', async () => {
    const site = fakeSite([200])
    const result = await triggerRecurringExpenses(env, site.fetchImpl, site.wait)
    expect(result).toMatchObject({ status: 200, attempts: 1 })
    expect(site.calls).toHaveLength(1)
    expect(site.calls[0]!.url).toBe('https://jryrentals.online/api/cron/recurring-expenses')
    expect(site.calls[0]!.url).not.toContain('cron-secret-for-tests')
    expect(site.calls[0]!.init.method).toBe('POST')
    expect(site.calls[0]!.init.headers).toEqual({ Authorization: 'Bearer cron-secret-for-tests' })
  })

  it('refuses to run without a real secret, and says so without printing it', async () => {
    for (const CRON_SECRET of ['', '   ', 'placeholder-secret']) {
      const site = fakeSite([200])
      await expect(triggerRecurringExpenses({ ...env, CRON_SECRET }, site.fetchImpl, site.wait)).rejects.toThrow('CRON_SECRET')
      expect(site.calls).toHaveLength(0)
    }
  })

  it('tries again when the site is busy or unreachable, then succeeds', async () => {
    const site = fakeSite([502, 'network', 200])
    const result = await triggerRecurringExpenses(env, site.fetchImpl, site.wait)
    expect(result.attempts).toBe(3)
    // It waits longer after each miss.
    expect(site.waits).toEqual([5_000, 10_000])
  })

  it('gives up after the last try and fails loudly', async () => {
    const site = fakeSite([500])
    await expect(triggerRecurringExpenses(env, site.fetchImpl, site.wait)).rejects.toThrow('HTTP 500')
    expect(site.calls).toHaveLength(MAX_ATTEMPTS)

    const offline = fakeSite(['network'])
    await expect(triggerRecurringExpenses(env, offline.fetchImpl, offline.wait)).rejects.toThrow('did not run')
  })

  it('does not retry a wrong secret or a site that is not set up', async () => {
    for (const status of [401, 503, 404]) {
      const site = fakeSite([status])
      await expect(triggerRecurringExpenses(env, site.fetchImpl, site.wait)).rejects.toThrow(`HTTP ${status}`)
      expect(site.calls).toHaveLength(1)
    }
  })
})
