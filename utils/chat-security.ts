import { FACEBOOK_URL, INSTAGRAM_URL } from './constants'
import { isSafeRedirectPath } from './auth'

const URL_RE = /https?:\/\/[^\s]+/gi
const SOCIAL_HOSTS = new Set(['facebook.com', 'www.facebook.com', 'm.facebook.com', 'instagram.com', 'www.instagram.com'])

/** Assistant booking replies (waiver URLs, preview) exceed 500; keep aligned with chat history cap. */
export const MAINTENANCE_CHAT_CONTENT_MAX = 4000
export const MAINTENANCE_CHAT_USER_MAX = 1000
export const CHAT_AI_DAILY_LIMIT = 1500
export const CHAT_AI_VISITOR_HOURLY_LIMIT = 60
export const CHAT_AI_HISTORY_CHARS = 1200

function parseUrl(value: string) {
  try {
    return new URL(value)
  }
  catch {
    return null
  }
}

function isShopSocialLink(url: URL) {
  const shopPaths = [FACEBOOK_URL, INSTAGRAM_URL].map(link => new URL(link).pathname.replace(/\/$/, '').toLowerCase())
  const path = url.pathname.replace(/\/$/, '').toLowerCase()
  return url.protocol === 'https:' && SOCIAL_HOSTS.has(url.hostname.toLowerCase()) && shopPaths.includes(path)
}

/** A chat button may open a page on this site or the shop's own social pages. */
export function isTrustedChatLink(value: string, origins: string[]) {
  if (value.startsWith('/')) {
    return isSafeRedirectPath(value)
  }
  const url = parseUrl(value)
  if (!url || url.username || url.password) {
    return false
  }
  if (isShopSocialLink(url)) {
    return true
  }
  return (url.protocol === 'https:' || url.protocol === 'http:')
    && origins.some(origin => parseUrl(origin)?.origin === url.origin)
}

/** Keeps private link tokens out of what is sent to the AI provider. */
export function chatHistoryForAi(content: string) {
  return content
    .replace(URL_RE, (link) => {
      const url = parseUrl(link)
      return url ? `${url.origin}${url.pathname}` : '[link]'
    })
    .slice(0, CHAT_AI_HISTORY_CHARS)
}

/** Removes links the AI wrote that do not belong to the shop. */
export function withoutUntrustedChatLinks(reply: string, origins: string[]) {
  return reply
    .replace(URL_RE, (link) => {
      const href = link.replace(/[.,!?)]+$/, '')
      const trailing = link.slice(href.length)
      const url = parseUrl(href)
      const trusted = url && isTrustedChatLink(href, origins) && !url.search && !url.pathname.startsWith('/waivers/')
      return trusted ? link : trailing
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}
