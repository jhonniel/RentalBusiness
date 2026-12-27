import { isPublicCacheableApiPath, PUBLIC_CACHE_CONTROL } from '../../utils/public-cache'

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
]

function isPrivatePath(path: string) {
  return PRIVATE_PREFIXES.some(prefix => path === prefix.replace(/\/$/, '') || path.startsWith(prefix))
}

export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('beforeResponse', (event) => {
    const path = event.path || ''
    if (isPublicCacheableApiPath(path) && event.method === 'GET') {
      setHeader(event, 'cache-control', PUBLIC_CACHE_CONTROL)
      return
    }
    if (isPrivatePath(path)) {
      setHeader(event, 'cache-control', 'private, no-store')
    }
  })
})
