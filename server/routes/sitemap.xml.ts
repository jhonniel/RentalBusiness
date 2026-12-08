import { listCategories } from '../repositories/category.repository'
import { listSitemapProducts } from '../repositories/product.repository'
import { getPublicSupabaseClient, isSupabaseConfigured } from '../utils/supabase'
import { canonicalOrigin, publicSitemapPaths, renderSitemap, siteCanonical, sitemapCategorySlugs } from '../../utils/seo'

export default defineEventHandler(async (event) => {
  const origin = canonicalOrigin(String(useRuntimeConfig().public.siteUrl || ''))
  const urls: Array<{ loc: string, lastmod?: string | null }> = publicSitemapPaths().map(path => ({ loc: siteCanonical(origin, path) }))

  if (isSupabaseConfigured()) {
    try {
      const client = await getPublicSupabaseClient(event)
      const [products, categories] = await Promise.all([
        listSitemapProducts(client),
        listCategories(client).catch(() => []),
      ])
      // Categories with nothing to rent are left out, so search engines are not sent to empty pages.
      for (const slug of sitemapCategorySlugs(categories, products)) {
        urls.push({ loc: siteCanonical(origin, `/products?category=${encodeURIComponent(slug)}`) })
      }
      for (const product of products) {
        urls.push({
          loc: siteCanonical(origin, `/products/${product.slug}`),
          lastmod: product.updated_at,
        })
      }
    }
    catch {
      // Public catalog is optional for the sitemap; static routes still publish.
    }
  }

  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  return renderSitemap(urls)
})
