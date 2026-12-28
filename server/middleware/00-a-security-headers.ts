import { isPublicCacheableApiPath, PUBLIC_CACHE_CONTROL } from '../../utils/public-cache'
import { loggablePath } from '../../utils/request-security'

const isProduction = process.env.NODE_ENV === 'production'
const isHttpsSite = isProduction && (Boolean(process.env.VERCEL) || String(process.env.NUXT_PUBLIC_SITE_URL || '').startsWith('https://'))

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), browsing-topics=()',
  'cross-origin-opener-policy': 'same-origin-allow-popups',
  'x-permitted-cross-domain-policies': 'none',
  'content-security-policy': [
    'default-src \'self\'',
    'base-uri \'self\'',
    'form-action \'self\'',
    'frame-ancestors \'none\'',
    'frame-src \'self\' blob: https://www.googletagmanager.com',
    'object-src \'self\' blob:',
    `script-src 'self' 'unsafe-inline'${isProduction ? '' : ' \'unsafe-eval\''} https://www.googletagmanager.com`,
    'script-src-attr \'none\'',
    'style-src \'self\' \'unsafe-inline\'',
    'img-src \'self\' data: blob: https:',
    'media-src \'self\' blob:',
    'worker-src \'self\' blob:',
    'font-src \'self\' data:',
    'connect-src \'self\' https://*.supabase.co wss://*.supabase.co https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com',
    ...(isHttpsSite ? ['upgrade-insecure-requests'] : []),
  ].join('; '),
  ...(isHttpsSite ? { 'strict-transport-security': 'max-age=31536000; includeSubDomains' } : {}),
}

const PRIVATE_PREFIXES = [
  '/api/',
  '/admin',
  '/commissioner',
  '/dashboard',
  '/my-rentals',
  '/profile',
  '/notifications',
  '/rentals/',
  '/receipts/',
  '/payments/',
  '/waivers/',
  '/feedback/',
  '/reset-password',
  '/confirm',
  '/maintenance',
]

const TOKEN_PREFIXES = ['/waivers/', '/feedback/', '/confirm', '/reset-password']

export default defineEventHandler((event) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    setHeader(event, name, value)
  }

  const path = loggablePath(event.path)
  if (TOKEN_PREFIXES.some(prefix => path.startsWith(prefix))) {
    setHeader(event, 'referrer-policy', 'strict-origin')
  }
  if (path.startsWith('/api/')) {
    setHeader(event, 'cross-origin-resource-policy', 'same-origin')
  }
  if (isPublicCacheableApiPath(path) && event.method === 'GET') {
    setHeader(event, 'cache-control', PUBLIC_CACHE_CONTROL)
    return
  }
  if (PRIVATE_PREFIXES.some(prefix => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))) {
    setHeader(event, 'cache-control', 'private, no-store')
  }
})
