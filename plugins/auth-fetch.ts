function isLocalPath(value: string) {
  return value.startsWith('/') && !value.startsWith('//')
}

export default defineNuxtPlugin({
  name: 'auth-fetch',
  dependsOn: ['supabase'],
  setup() {
    // The server shares one $fetch across visitors, so a session is never attached to it there.
    if (import.meta.server) {
      return
    }

    const session = useSupabaseSession()

    globalThis.$fetch = $fetch.create({
      onRequest({ request, options }) {
        const token = session.value?.access_token
        if (!token) {
          return
        }

        const target = typeof request === 'string' ? request : request.url
        const base = options.baseURL ? String(options.baseURL) : ''
        if (!isLocalPath(target) || (base && !isLocalPath(base))) {
          return
        }

        const headers = new Headers(options.headers as HeadersInit | undefined)
        if (!headers.has('Authorization')) {
          headers.set('Authorization', `Bearer ${token}`)
        }
        options.headers = headers
      },
    })
  },
})
