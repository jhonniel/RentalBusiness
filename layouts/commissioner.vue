<script setup lang="ts">
const route = useRoute()
const mobileOpen = ref(false)
const { logout, profile } = useAuth()

const links = [
  { label: 'Bookings', to: '/commissioner', icon: 'i-lucide-calendar-days' },
  { label: 'Commissions', to: '/commissioner/commissions', icon: 'i-lucide-hand-coins' },
  { label: 'New booking', to: '/commissioner/bookings/new', icon: 'i-lucide-plus' },
]

watch(() => route.fullPath, () => {
  mobileOpen.value = false
})

function isActive(to: string) {
  if (to === '/commissioner') {
    return route.path === '/commissioner' || (route.path.startsWith('/commissioner/bookings/') && route.path !== '/commissioner/bookings/new')
  }
  return route.path.startsWith(to)
}

const displayName = computed(() => [profile.value?.firstName, profile.value?.lastName].filter(Boolean).join(' ') || 'Commissioner')
</script>

<template>
  <div class="min-h-dvh overflow-x-clip bg-slate-50 text-stone-900">
    <SkipToContent />
    <div class="flex min-h-dvh">
      <aside class="hidden w-64 shrink-0 border-r border-stone-200 bg-white lg:block">
        <div class="sticky top-0 flex h-dvh flex-col">
          <div class="flex h-16 items-center border-b border-stone-200 px-5">
            <AppLogo />
          </div>
          <nav
            class="flex-1 space-y-1 px-3 py-4"
            aria-label="Commissioner"
          >
            <p class="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.18em] text-stone-500">
              Commissioner
            </p>
            <NuxtLink
              v-for="link in links"
              :key="link.to"
              :to="link.to"
              class="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm"
              :class="isActive(link.to) ? 'bg-[#12201a] font-medium text-white' : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900'"
            >
              <UIcon
                :name="link.icon"
                class="size-4 shrink-0"
              />
              {{ link.label }}
            </NuxtLink>
          </nav>
          <div class="border-t border-stone-200 px-4 py-4">
            <div class="flex items-center gap-3">
              <AccountAvatar
                :uuid="profile?.uuid"
                :email="profile?.email"
                :first-name="profile?.firstName"
                :last-name="profile?.lastName"
                :avatar-choice="profile?.avatarChoice"
                size="sm"
              />
              <div class="min-w-0">
                <p class="truncate text-sm font-medium text-stone-900">
                  {{ displayName }}
                </p>
                <p class="truncate text-xs text-stone-500">
                  Commissioner
                </p>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div class="flex min-w-0 flex-1 flex-col">
        <header class="sticky top-0 z-30 border-b border-stone-200 bg-white">
          <div class="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div class="flex min-w-0 items-center gap-2">
              <UButton
                class="lg:hidden"
                color="neutral"
                variant="ghost"
                square
                aria-label="Open commissioner menu"
                @click="mobileOpen = true"
              >
                <UIcon
                  name="i-lucide-menu"
                  class="size-5"
                />
              </UButton>
              <AppLogo
                compact
                class="lg:hidden"
              />
              <p class="hidden text-sm font-medium text-stone-700 lg:block">
                Commissioner portal
              </p>
            </div>
            <div class="flex min-w-0 items-center gap-2">
              <span class="hidden max-w-40 truncate text-sm text-stone-600 sm:inline">
                {{ displayName }}
              </span>
              <UButton
                color="neutral"
                variant="ghost"
                @click="logout"
              >
                Sign out
              </UButton>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          class="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
        >
          <slot />
        </main>
        <NeedHelpBar />
      </div>
    </div>

    <USlideover
      v-model:open="mobileOpen"
      title="Commissioner"
      :ui="{ content: 'w-80 max-w-full', body: 'overflow-y-auto' }"
    >
      <template #body>
        <nav
          class="flex flex-col gap-1"
          aria-label="Commissioner"
        >
          <NuxtLink
            v-for="link in links"
            :key="link.to"
            :to="link.to"
            class="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2.5 text-sm"
            :class="isActive(link.to) ? 'bg-[#12201a] font-medium text-white' : 'text-stone-700'"
          >
            <UIcon
              :name="link.icon"
              class="size-4 shrink-0"
            />
            {{ link.label }}
          </NuxtLink>
        </nav>
      </template>
    </USlideover>
  </div>
</template>
