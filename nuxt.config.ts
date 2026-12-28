// https://nuxt.com/docs/api/configuration/nuxt-config
import { dirname, resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isPrivilegedSupabaseKey, supabaseModuleKey, supabaseModuleUrl } from './utils/supabase-config'
import { supportErrorHandler } from './server/utils/support-error-handler'

const rootDir = dirname(fileURLToPath(import.meta.url))

const publicSupabaseUrl = process.env.NUXT_PUBLIC_SUPABASE_URL || ''
const configuredSupabaseKey = process.env.NUXT_PUBLIC_SUPABASE_ANON_KEY
  || process.env.NUXT_PUBLIC_SUPABASE_KEY
  || ''
if (isPrivilegedSupabaseKey(configuredSupabaseKey)) {
  throw new Error('NUXT_PUBLIC_SUPABASE_ANON_KEY holds a secret Supabase key. Use the anon or publishable key instead.')
}
const publicSupabaseKey = configuredSupabaseKey

export default defineNuxtConfig({

  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@vueuse/nuxt',
    '@nuxtjs/supabase',
  ],

  components: [
    {
      path: '~/components',
      pathPrefix: false,
    },
  ],
  devtools: { enabled: process.env.NODE_ENV !== 'production' },

  app: {
    head: {
      htmlAttrs: {
        lang: 'en-PH',
      },
      charset: 'utf-8',
      viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
      meta: [
        { name: 'theme-color', content: '#0f1c17' },
        { name: 'format-detection', content: 'telephone=no' },
        { name: 'description', content: 'Rent / Create / Explore. Starlink Mini, drones, cameras, speakers, and camping gear in Davao City. Book online with JRY Rentals.' },
        { property: 'og:site_name', content: 'JRY Rentals' },
      ],
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: 'any' },
        { rel: 'icon', type: 'image/png', sizes: '32x32', href: '/favicon-32.png' },
        { rel: 'icon', type: 'image/png', sizes: '16x16', href: '/favicon-16.png' },
        { rel: 'apple-touch-icon', sizes: '180x180', href: '/apple-touch-icon.png' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&display=swap' },
      ],
    },
    pageTransition: {
      name: 'page',
      mode: 'out-in',
    },
  },

  css: ['~/assets/css/main.css'],

  colorMode: {
    preference: 'light',
    fallback: 'light',
    storageKey: 'lumen-color-mode',
  },

  runtimeConfig: {
    supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
    emailProvider: process.env.EMAIL_PROVIDER || process.env.NUXT_EMAIL_PROVIDER || 'auto',
    resendApiKey: process.env.RESEND_API_KEY || process.env.NUXT_RESEND_API_KEY || '',
    smtpHost: process.env.SMTP_HOST || process.env.NUXT_SMTP_HOST || '',
    smtpPort: process.env.SMTP_PORT || process.env.NUXT_SMTP_PORT || '',
    smtpUser: process.env.SMTP_USER || process.env.NUXT_SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || process.env.NUXT_SMTP_PASS || '',
    smtpFrom: process.env.SMTP_FROM || process.env.NUXT_SMTP_FROM || 'JRY Rentals <noreply@jryrentals.online>',
    paymentProviderKey: process.env.PAYMENT_PROVIDER_KEY || '',
    paymentWebhookSecret: process.env.PAYMENT_WEBHOOK_SECRET || '',
    cronSecret: process.env.CRON_SECRET || process.env.NUXT_CRON_SECRET || '',
    groqApiKey: process.env.GROQ_API_KEY || process.env.NUXT_GROQ_API_KEY || '',
    groqBaseUrl: process.env.GROQ_BASE_URL || process.env.NUXT_GROQ_BASE_URL || 'https://api.groq.com/openai/v1',
    groqModel: process.env.GROQ_MODEL || process.env.NUXT_GROQ_MODEL || 'openai/gpt-oss-20b',
    public: {
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || 'http://localhost:3000',
      // Ownership codes for Google Search Console and Bing Webmaster Tools (public, shown on the home page).
      googleSiteVerification: process.env.NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION || '',
      bingSiteVerification: process.env.NUXT_PUBLIC_BING_SITE_VERIFICATION || '',
      /** Google Tag Manager container id (loads after Cookie Policy accept). */
      gtmId: process.env.NUXT_PUBLIC_GTM_ID || 'GTM-T99S8FFS',
      supabaseUrl: publicSupabaseUrl,
      supabaseAnonKey: publicSupabaseKey,
    },
  },

  routeRules: {
    '/': { swr: false },
    '/products': { swr: false },
    '/products/**': { swr: false },
    '/about': { swr: 3600 },
    '/privacy': { swr: 3600 },
    '/terms': { swr: 3600 },
    '/cookies': { swr: 3600 },
    '/api/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/products': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/products/**': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/categories': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/advertise': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/faqs': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/api/feedback/showcase': { headers: { 'cache-control': 'public, max-age=30, stale-while-revalidate=60', 'x-robots-tag': 'noindex, nofollow' } },
    '/admin/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/dashboard': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/my-rentals': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/profile': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/notifications': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/rentals/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/waivers/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/receipts/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/payments/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/maintenance': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/confirm': { ssr: false, headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/accept-policies': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/join-referral': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/invite/**': { headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/login': { headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/register': { headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/forgot-password': { headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/verify-email': { headers: { 'x-robots-tag': 'noindex, nofollow' } },
    '/feedback/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/commissioner/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/c/**': { headers: { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' } },
    '/reset-password': { ssr: false, headers: { 'x-robots-tag': 'noindex, nofollow' } },
  },

  sourcemap: { client: false },

  experimental: {
    typedPages: true,
  },
  compatibilityDate: '2025-07-15',

  nitro: {
    devErrorHandler: supportErrorHandler,
    compressPublicAssets: true,
    externals: {
      external: ['sharp', 'tesseract.js'],
    },
    serverAssets: [
      {
        baseName: 'legal',
        dir: resolvePath(rootDir, 'supabase'),
        pattern: '*-jry-v1.txt',
      },
    ],
  },

  typescript: {
    strict: true,
  },

  hooks: {
    // Assigned after Nitro clones its config, so the dev error page stays in this process.
    'nitro:init'(nitro) {
      nitro.options.devErrorHandler = supportErrorHandler
    },
  },

  eslint: {
    config: {
      stylistic: true,
    },
  },

  icon: {
    clientBundle: {
      scan: true,
      sizeLimitKb: 256,
    },
  },

  supabase: {
    redirect: false,
    redirectOptions: {
      login: '/login',
      callback: '/confirm',
      exclude: [],
      saveRedirectToCookie: false,
    },
    cookieOptions: {
      maxAge: 60 * 60 * 24 * 7,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    },
    types: '~/types/database.types.ts',
    url: supabaseModuleUrl(publicSupabaseUrl),
    key: supabaseModuleKey(publicSupabaseKey),
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY
      || process.env.NUXT_SUPABASE_SERVICE_ROLE_KEY,
    secretKey: process.env.SUPABASE_SERVICE_ROLE_KEY
      || process.env.NUXT_SUPABASE_SECRET_KEY
      || process.env.NUXT_SUPABASE_SERVICE_ROLE_KEY,
  },
})
