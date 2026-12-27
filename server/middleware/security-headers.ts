import { isPublicCacheableApiPath, PUBLIC_CACHE_CONTROL } from '../../utils/public-cache'

const SECURITY_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  'permissions-policy': 'camera=(self), microphone=(), geolocation=()',
  'content-security-policy': [
    'default-src \'self\'',
    'base-uri \'self\'',
    'form-action \'self\'',
    'frame-ancestors \'none\'',
    'frame-src \'self\' blob: https://www.googletagmanager.com',
    'object-src \'self\' blob:',
    'script-src \'self\' \'unsafe-inline\' \'unsafe-eval\' https://www.googletagmanager.com',
    'style-src \'self\' \'unsafe-inline\'',
    'img-src \'self\' data: blob: https:',
    'font-src \'self\' data:',
    'connect-src \'self\' https://*.supabase.co wss://*.supabase.co https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com',
  ].join('; '),
}

const PRIVATE_PREFIXES = [
  '/api/',
  '/admin',
  '/dashboard',
  '/my-rentals',
  '/profile',
  '/notifications',
  '/rentals/',
  '/receipts/',
  '/payments/',
  '/waivers/',
  '/maintenance',
]

export default defineEventHandler((event) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    setHeader(event, name, value)
  }

  const path = event.path || ''
  if (isPublicCacheableApiPath(path) && event.method === 'GET') {
    setHeader(event, 'cache-control', PUBLIC_CACHE_CONTROL)
    return
  }
  if (PRIVATE_PREFIXES.some(prefix => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))) {
    setHeader(event, 'cache-control', 'private, no-store')
  }
})
