import { canonicalOrigin, robotsTxt } from '../../utils/seo'

export default defineEventHandler((event) => {
  const origin = canonicalOrigin(String(useRuntimeConfig().public.siteUrl || ''))
  setHeader(event, 'content-type', 'text/plain; charset=utf-8')
  return robotsTxt(origin)
})
