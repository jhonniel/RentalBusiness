import type { AsyncData, NuxtError, UseFetchOptions } from 'nuxt/app'
import {
  isPublicCacheableApiPath,
  publicCacheKey,
  readPublicBrowserCache,
  writePublicBrowserCache,
} from '~/utils/public-cache'

type PublicFetchUrl = string | (() => string) | Ref<string>
type PublicFetchQuery = Record<string, unknown> | Ref<Record<string, unknown>>
type PublicFetchOptions<T> = {
  query?: PublicFetchQuery
  watch?: UseFetchOptions<T>['watch']
  immediate?: boolean
  fatal?: boolean
  default?: () => T
}

function requestPath(url: PublicFetchUrl) {
  if (typeof url === 'function') {
    return url()
  }
  if (typeof url === 'object' && url && 'value' in url) {
    return url.value
  }
  return url
}

function requestQuery(query: PublicFetchQuery | undefined) {
  if (!query) {
    return undefined
  }
  return isRef(query) ? query.value : query
}

function persistPublicFetch(url: PublicFetchUrl, query: PublicFetchQuery | undefined, value: unknown) {
  if (!import.meta.client || value == null) {
    return
  }
  const path = requestPath(url)
  if (!isPublicCacheableApiPath(path)) {
    return
  }
  const key = publicCacheKey(path, requestQuery(query))
  if (readPublicBrowserCache(key) !== null) {
    return
  }
  writePublicBrowserCache(key, value)
}

export function usePublicFetch<T>(
  url: PublicFetchUrl,
  options: PublicFetchOptions<T> = {},
): AsyncData<T | undefined, NuxtError<unknown> | undefined> {
  const result = useFetch(url, {
    ...(options as Record<string, unknown>),
    getCachedData(key, nuxtApp, ctx) {
      if (ctx?.cause === 'refresh:manual') {
        return undefined
      }
      if (nuxtApp.isHydrating) {
        const payload = nuxtApp.payload.data[key] ?? nuxtApp.static.data[key]
        if (payload !== undefined) {
          return payload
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
      if (ctx.response.status >= 400) {
        return
      }
      const path = requestPath(url)
      if (import.meta.client && isPublicCacheableApiPath(path) && ctx.response._data != null) {
        writePublicBrowserCache(publicCacheKey(path, requestQuery(options.query)), ctx.response._data)
      }
    },
  }) as unknown as AsyncData<T | undefined, NuxtError<unknown> | undefined>

  if (import.meta.client) {
    watch([result.data, result.status], ([value, status]) => {
      if (status === 'success') {
        persistPublicFetch(url, options.query, value)
      }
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
