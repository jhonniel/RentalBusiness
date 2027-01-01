<script setup lang="ts">
const emit = defineEmits<{
  openMenu: []
}>()

const { logout, profile } = useAuth()
const accountMenuOpen = ref(false)

async function handleLogout() {
  accountMenuOpen.value = false
  await logout()
}
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-[#12201a]/8 bg-white">
    <div class="flex h-14 min-w-0 items-center justify-between gap-2 px-3 sm:h-16 sm:gap-3 sm:px-6">
      <div class="flex min-w-0 items-center gap-1.5 sm:gap-3">
        <UButton
          class="lg:hidden"
          color="neutral"
          variant="ghost"
          square
          aria-label="Open account menu"
          @click="emit('openMenu')"
        >
          <UIcon
            name="i-lucide-menu"
            class="size-5"
          />
        </UButton>
        <AppLogo
          compact
          class="max-w-24 lg:hidden sm:max-w-36"
        />
      </div>

      <div class="flex shrink-0 items-center gap-1 sm:gap-2">
        <UButton
          to="/products"
          color="neutral"
          variant="ghost"
          class="hidden rounded-lg text-[#12201a] md:inline-flex"
        >
          Browse equipment
        </UButton>
        <AccountNotificationBell />
        <UPopover v-model:open="accountMenuOpen">
          <button
            type="button"
            class="inline-flex items-center gap-2 rounded-full py-1 pr-1 pl-1 text-sm text-[#5c6a64] hover:bg-[#f3f5f4] lg:pr-2"
            aria-label="Account menu"
            aria-haspopup="menu"
            :aria-expanded="accountMenuOpen"
          >
            <AccountAvatar
              :uuid="profile?.uuid"
              :email="profile?.email"
              :first-name="profile?.firstName"
              :last-name="profile?.lastName"
              :avatar-choice="profile?.avatarChoice"
              size="sm"
            />
            <span class="hidden max-w-40 truncate lg:inline">
              {{ profile?.firstName || 'Account' }}
            </span>
            <VerifiedBadge
              class="hidden lg:inline-flex"
              :uuid="profile?.uuid"
            />
          </button>
          <template #content>
            <div
              class="min-w-40 p-1"
              role="menu"
            >
              <NuxtLink
                to="/profile"
                class="flex min-h-10 items-center rounded-md px-3 text-sm text-[#12201a] hover:bg-[#f3f5f4]"
                role="menuitem"
                @click="accountMenuOpen = false"
              >
                Account
              </NuxtLink>
              <button
                type="button"
                class="flex min-h-10 w-full items-center rounded-md px-3 text-left text-sm text-[#12201a] hover:bg-[#f3f5f4]"
                role="menuitem"
                @click="handleLogout"
              >
                Sign out
              </button>
            </div>
          </template>
        </UPopover>
      </div>
    </div>
  </header>
</template>
