/**
 * Cloudflare Worker: posts the shop's due recurring expenses once a day.
 *
 * Cloudflare calls `scheduled` on the Cron Trigger in wrangler.toml. The Worker only knocks on the
 * site's own endpoint with the shared cron secret; all the rules (what is due, what gets posted,
 * not posting the same date twice) stay in the app, at `POST /api/cron/recurring-expenses`.
 * The Worker has no database access and no other secret.
 */

export interface Env {
  /** The site, for example https://jryrentals.online. Set in wrangler.toml. */
  SITE_URL: string
  /** Same value as CRON_SECRET on the site. Set with `wrangler secret put CRON_SECRET`; never in wrangler.toml. */
  CRON_SECRET: string
}

interface ScheduledController {
  cron: string
  scheduledTime: number
}

interface ExecutionContext {
  waitUntil: (promise: Promise<unknown>) => void
}

export const RECURRING_EXPENSES_PATH = '/api/cron/recurring-expenses'
export const MAX_ATTEMPTS = 3
export const RETRY_DELAY_MS = 5_000
export const REQUEST_TIMEOUT_MS = 55_000
/** Busy or briefly down: worth another try. Anything else (wrong secret, not configured) is not. */
const RETRY_STATUSES = new Set([429, 500, 502, 504])

type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export function recurringExpensesUrl(siteUrl: string) {
  let url: URL
  try {
    url = new URL(siteUrl)
  }
  catch {
    throw new Error('SITE_URL is not a valid address.')
  }
  if (url.protocol !== 'https:') {
    throw new Error('SITE_URL must start with https://.')
  }
  return new URL(RECURRING_EXPENSES_PATH, url.origin).toString()
}

function usableSecret(secret: string | undefined) {
  const value = String(secret ?? '').trim()
  return value.length > 0 && !value.toLowerCase().includes('placeholder') ? value : null
}

/**
 * Asks the site to post what is due. Retries a few times when the site is busy or unreachable.
 * Throws when it still did not work, so Cloudflare marks the run as failed in its logs.
 */
export async function triggerRecurringExpenses(
  env: Env,
  fetchImpl: FetchLike = (url, init) => fetch(url, init),
  wait: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms)),
) {
  const secret = usableSecret(env.CRON_SECRET)
  if (!secret) {
    throw new Error('CRON_SECRET is not set on this Worker. Run: wrangler secret put CRON_SECRET')
  }
  const url = recurringExpensesUrl(env.SITE_URL)

  let lastProblem = 'no answer'
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const text = (await response.text()).slice(0, 300)
      if (response.ok) {
        return { status: response.status, body: text, attempts: attempt }
      }
      lastProblem = `HTTP ${response.status}`
      if (!RETRY_STATUSES.has(response.status)) {
        break
      }
    }
    catch (error) {
      lastProblem = error instanceof Error ? error.name : 'network error'
    }
    if (attempt < MAX_ATTEMPTS) {
      await wait(RETRY_DELAY_MS * attempt)
    }
  }

  throw new Error(`Recurring expense job did not run (${lastProblem}).`)
}

export default {
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      triggerRecurringExpenses(env).then((result) => {
        console.log('Recurring expenses posted', { cron: controller.cron, attempts: result.attempts, summary: result.body })
      }),
    )
  },
}
