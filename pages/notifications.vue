<script setup lang="ts">
import type { NotificationListResponse, PublicNotification } from '~/types/notification'
import { useSignInRedirect } from '~/composables/useSignInRedirect'
import { formatBusinessDateTime } from '~/utils/datetime'
import { displayNotificationBody, notificationIcon } from '~/utils/notification'

definePageMeta({
  layout: 'account',
  middleware: 'auth',
})

useSiteMeta({
  title: 'Notifications',
  path: '/notifications',
})

const { data, error, pending, refresh } = await useFetch<NotificationListResponse>('/api/notifications', {
  key: 'account-notifications',
  query: { pageSize: 20 },
})

const hasData = computed(() => Boolean(data.value))
const remote = useRemoteState(error, pending, hasData)
useSignInRedirect(error)

const items = computed(() => data.value?.items ?? [])
const unreadCount = computed(() => items.value.filter(item => !item.readAt).length)

async function markRead(item: PublicNotification) {
  if (item.readAt) {
    return
  }

  try {
    await $fetch(`/api/notifications/${item.uuid}/read`, { method: 'POST' })
    await refresh()
  }
  catch {
    // Keep the list visible; the next refresh will show unread state.
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-1 flex-col">
    <section class="flex min-w-0 flex-1 flex-col px-3 py-4 sm:px-6 sm:py-6 lg:px-8">
      <header class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-[#5c6a64]">
            Account
          </p>
          <h1 class="mt-1 text-2xl font-semibold tracking-tight break-words text-[#12201a] sm:text-3xl">
            Notifications
          </h1>
          <p class="mt-1 text-sm text-[#5c6a64]">
            Booking confirmations, pickup and return reminders, and late-fee notices.
          </p>
        </div>
        <span
          v-if="unreadCount"
          class="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800"
        >
          <UIcon
            name="i-lucide-bell"
            class="size-3.5"
          />
          {{ unreadCount }} unread
        </span>
      </header>

      <CatalogNotice
        v-if="remote.unavailable"
        class="mt-6"
        title="Notifications are not connected"
        description="Add live Supabase credentials to load messages."
      />

      <CatalogNotice
        v-else-if="remote.failed"
        class="mt-6"
        tone="alert"
        title="Notifications could not load"
        description="Try again in a moment. Account updates will appear here when the request succeeds."
      >
        <UButton
          color="neutral"
          variant="outline"
          :loading="pending"
          @click="refresh()"
        >
          Try again
        </UButton>
      </CatalogNotice>

      <div
        v-else-if="remote.loading"
        class="mt-6 space-y-3"
        role="status"
        aria-busy="true"
      >
        <USkeleton class="h-24 w-full rounded-2xl" />
        <USkeleton class="h-24 w-full rounded-2xl" />
        <USkeleton class="h-24 w-full rounded-2xl" />
      </div>

      <div
        v-else-if="!items.length"
        class="account-panel mt-6 flex flex-col items-center px-6 py-14 text-center"
      >
        <span class="flex size-14 items-center justify-center rounded-2xl bg-[#f4f6f5] text-[#12201a]">
          <UIcon
            name="i-lucide-bell"
            class="size-7"
          />
        </span>
        <h2 class="mt-4 text-lg font-semibold text-[#12201a]">
          No notifications
        </h2>
        <p class="mt-1 max-w-sm text-sm text-[#5c6a64]">
          Booking confirmations, reminders, and late-fee notices will appear here.
        </p>
      </div>

      <ul
        v-else
        class="mt-6 space-y-3"
      >
        <li
          v-for="item in items"
          :key="item.uuid"
        >
          <NuxtLink
            :to="item.href || '/notifications'"
            class="account-panel flex items-start gap-4 p-4 transition-shadow hover:shadow-[0_8px_24px_rgb(18_32_26_/_8%)] sm:p-5"
            :class="item.readAt ? '' : 'ring-1 ring-[#12201a]/10'"
            @click="markRead(item)"
          >
            <span
              class="flex size-11 shrink-0 items-center justify-center rounded-xl"
              :class="item.readAt ? 'bg-[#f4f6f5] text-[#5c6a64]' : 'bg-[#12201a] text-white'"
            >
              <UIcon
                :name="notificationIcon(item.type)"
                class="size-5"
              />
            </span>
            <span class="min-w-0 flex-1">
              <span class="flex items-start justify-between gap-3">
                <span
                  class="font-semibold break-words text-[#12201a]"
                  :class="item.readAt ? '' : 'text-[#12201a]'"
                >
                  {{ item.title }}
                </span>
                <span
                  v-if="!item.readAt"
                  class="mt-1 size-2 shrink-0 rounded-full bg-[#b42318]"
                  aria-label="Unread"
                />
              </span>
              <span class="mt-1 block text-sm leading-6 text-[#3b4a44]">
                {{ displayNotificationBody(item.body) }}
              </span>
              <span class="mt-2 flex items-center gap-1.5 text-xs text-[#5c6a64]">
                <UIcon
                  name="i-lucide-clock"
                  class="size-3.5 shrink-0"
                />
                {{ formatBusinessDateTime(item.createdAt) }}
              </span>
            </span>
          </NuxtLink>
        </li>
      </ul>
    </section>
  </div>
</template>
