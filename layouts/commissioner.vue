<script setup lang="ts">
const route = useRoute()
const mobileOpen = ref(false)
const { logout, profile } = useAuth()

const links = [
  { label: 'Dashboard', to: '/commissioner', icon: 'i-lucide-layout-dashboard' },
  { label: 'Bookings', to: '/commissioner/bookings', icon: 'i-lucide-clipboard-list' },
  { label: 'Rentals', to: '/commissioner/rentals', icon: 'i-lucide-receipt' },
  { label: 'Calendar', to: '/commissioner/calendar', icon: 'i-lucide-calendar-days' },
  { label: 'Storefront', to: '/commissioner/storefront', icon: 'i-lucide-store' },
  { label: 'Equipment', to: '/commissioner/equipment', icon: 'i-lucide-package' },
  { label: 'Commissions', to: '/commissioner/commissions', icon: 'i-lucide-hand-coins' },
  { label: 'My rentals', to: '/my-rentals', icon: 'i-lucide-history' },
  { label: 'New booking', to: '/commissioner/bookings/new', icon: 'i-lucide-plus' },
]

watch(() => route.fullPath, () => {
  mobileOpen.value = false
})

function isActive(to: string) {
  if (to === '/commissioner') {
    return route.path === '/commissioner'
  }
  if (to === '/commissioner/bookings') {
    return route.path === '/commissioner/bookings'
  }
  if (to === '/commissioner/rentals') {
    return route.path.startsWith('/commissioner/rentals')
      || (route.path.startsWith('/commissioner/bookings/') && route.path !== '/commissioner/bookings/new')
  }
  return route.path.startsWith(to)
}

const displayName = computed(() => [profile.value?.firstName, profile.value?.lastName].filter(Boolean).join(' ') || 'Commissioner')

const pageTitle = computed(() => {
  if (route.path === '/commissioner') {
    return 'Dashboard'
  }
  if (route.path === '/my-rentals' || route.path.startsWith('/rentals/')) {
    return 'My rentals'
  }
  if (route.path === '/commissioner/bookings') {
    return 'Bookings'
  }
  if (route.path.startsWith('/commissioner/rentals') || (route.path.startsWith('/commissioner/bookings/') && route.path !== '/commissioner/bookings/new')) {
    return 'Rentals'
  }
  if (route.path.startsWith('/commissioner/calendar')) {
    return 'Calendar'
  }
  if (route.path.startsWith('/commissioner/storefront')) {
    return 'Storefront'
  }
  if (route.path.startsWith('/commissioner/equipment')) {
    return 'Equipment'
  }
  if (route.path.startsWith('/commissioner/commissions')) {
    return 'Commissions'
  }
  if (route.path === '/commissioner/bookings/new') {
    return 'New booking'
  }
  return 'Commissioner'
})
</script>

<template>
  <div class="commissioner-app min-h-dvh overflow-x-clip bg-slate-50 text-stone-900">
    <SkipToContent />
    <div class="flex min-h-dvh">
      <aside class="hidden w-64 shrink-0 border-r border-stone-200 bg-white lg:block">
        <div class="sticky top-0 flex h-dvh flex-col">
          <div class="flex h-16 items-center border-b border-stone-200 px-5">
            <AppLogo />
          </div>
          <nav
            class="flex-1 space-y-1 overflow-y-auto px-3 py-4"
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
          <div class="flex h-14 items-center justify-between gap-3 px-3 sm:h-16 sm:px-6 lg:px-8">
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
              <p class="truncate text-sm font-medium text-stone-800">
                {{ pageTitle }}
              </p>
            </div>
            <div class="flex min-w-0 items-center gap-2">
              <span class="hidden max-w-40 truncate text-sm text-stone-600 md:inline">
                {{ displayName }}
              </span>
              <UButton
                color="neutral"
                variant="ghost"
                class="shrink-0"
                @click="logout"
              >
                Sign out
              </UButton>
            </div>
          </div>
        </header>

        <main
          id="main-content"
          class="commissioner-main min-w-0 w-full max-w-full flex-1 overflow-x-clip px-3 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-8"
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

<style>
.commissioner-main :where(.grid > *) {
  min-width: 0;
}

.commissioner-main :where(input, select, textarea) {
  max-width: 100%;
}
</style>
