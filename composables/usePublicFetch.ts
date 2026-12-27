import type { UseFetchOptions } from 'nuxt/app'
import {
  isPublicCacheableApiPath,
  publicCacheKey,
  readPublicBrowserCache,
  writePublicBrowserCache,
} from '~/utils/public-cache'

function requestPath(url: string | (() => string) | Ref<string>) {
  if (typeof url === 'function') {
    return url()
  }
  if (typeof url === 'object' && url && 'value' in url) {
    return url.value
  }
  return url
}

function requestQuery(query: UseFetchOptions<unknown>['query']) {
  if (!query) {
    return undefined
  }
  if (typeof query === 'object' && 'value' in query) {
    return query.value as Record<string, unknown>
  }
  return query as Record<string, unknown>
}

function persistPublicFetch<T>(url: string | (() => string) | Ref<string>, query: UseFetchOptions<T>['query'], value: T | null | undefined) {
  if (!import.meta.client || value == null) {
    return
  }
  const path = requestPath(url)
  if (!isPublicCacheableApiPath(path)) {
    return
  }
  writePublicBrowserCache(publicCacheKey(path, requestQuery(query)), value)
}

export function usePublicFetch<T>(
  url: string | (() => string) | Ref<string>,
  options: UseFetchOptions<T> = {},
) {
  const result = useFetch<T>(url, {
    ...options,
    getCachedData(key, nuxtApp, ctx) {
      if (ctx?.cause === 'refresh:manual') {
        return undefined
      }
      if (nuxtApp.isHydrating) {
        const payload = nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
        if (payload !== undefined) {
          return payload as T
        }
      }
      if (!import.meta.client) {
        return undefined
      }
      const path = requestPath(url)
      if (!isPublicCacheableApiPath(path)) {
        return undefined
      }
      return readPublicBrowserCache<T>(publicCacheKey(path, requestQuery(options.query))) ?? undefined
    },
    onResponse(ctx) {
      options.onResponse?.(ctx)
      if (ctx.response.status >= 400) {
        return
      }
      persistPublicFetch(url, options.query, ctx.response._data as T)
    },
  })

  if (import.meta.client) {
    watch(result.data, (value) => {
      persistPublicFetch(url, options.query, value)
    }, { immediate: true })
  }

  return result
}

export async function fetchPublicCached<T>(url: string) {
  const key = publicCacheKey(url)
  const cached = readPublicBrowserCache<T>(key)
  if (cached !== null) {
    return cached
  }
  const data = await $fetch<T>(url)
  writePublicBrowserCache(key, data)
  return data
}
