<script setup lang="ts">
import { publicNavItems } from '~/utils/navigation'
import { normalizeCommissionerReferralCode } from '~/utils/commissioner-referral'
import { commissionerStorefrontPath } from '~/utils/commissioner-storefront'
import { authPageLocation, queryRedirectPath } from '~/utils/auth'

const route = useRoute()
const mobileOpen = ref(false)
const searchOpen = ref(false)
const search = ref('')
const router = useRouter()
const { isAuthenticated, homePath, logout, profile } = useAuth()
const storefrontToken = computed(() => {
  if (route.path.startsWith('/c/')) {
    return normalizeCommissionerReferralCode(route.params.id) || ''
  }
  const host = Array.isArray(route.query.host) ? route.query.host[0] : route.query.host
  return route.path.startsWith('/rentals/new') ? (normalizeCommissionerReferralCode(host) || '') : ''
})
const catalogPath = computed(() => storefrontToken.value ? commissionerStorefrontPath(storefrontToken.value) : '/products')
const guestAuthRedirect = computed(() => storefrontToken.value ? queryRedirectPath(route.fullPath) : undefined)
const signInTo = computed(() => authPageLocation('/login', guestAuthRedirect.value))
const registerTo = computed(() => authPageLocation('/register', guestAuthRedirect.value))
const visibleNavItems = computed(() =>
  publicNavItems
    .filter(item => item.enabled && item.to && (!item.authRequired || isAuthenticated.value))
    .map(item => item.to === '/products' ? { ...item, to: catalogPath.value } : item),
)

watch(() => mobileOpen.value, (isOpen) => {
  if (import.meta.client) {
    document.body.style.overflow = isOpen ? 'hidden' : ''
  }
})

async function handleLogout() {
  mobileOpen.value = false
  await logout()
}

function submitSearch() {
  const query = search.value.trim()
  searchOpen.value = false
  mobileOpen.value = false
  router.push(query ? { path: catalogPath.value, query: { search: query } } : catalogPath.value)
}
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-[#12201a]/6 bg-white">
    <div class="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:h-[72px] sm:gap-4 sm:px-6 lg:px-8">
      <AppLogo :to="storefrontToken ? catalogPath : '/'" />

      <nav
        class="hidden items-center gap-7 lg:flex"
        aria-label="Primary"
      >
        <NuxtLink
          v-for="item in visibleNavItems"
          :key="item.label"
          :to="item.to"
          class="text-sm font-medium text-[#3b4a44] hover:text-[#12201a]"
        >
          {{ item.label }}
        </NuxtLink>
      </nav>

      <div class="hidden items-center gap-2 lg:flex">
        <UPopover v-model:open="searchOpen">
          <UButton
            color="neutral"
            variant="ghost"
            square
            aria-label="Search equipment"
          >
            <UIcon
              name="i-lucide-search"
              class="size-5"
            />
          </UButton>
          <template #content>
            <form
              class="w-72 p-3"
              @submit.prevent="submitSearch"
            >
              <label class="sr-only" for="header-search">
                Search equipment
              </label>
              <UInput
                id="header-search"
                v-model="search"
                placeholder="Search cameras, drones..."
                autofocus
              />
            </form>
          </template>
        </UPopover>

        <template v-if="isAuthenticated">
          <AccountNotificationBell />
          <NuxtLink
            :to="homePath"
            class="inline-flex items-center gap-2 rounded-full border border-[#12201a]/15 py-1 pr-3 pl-1 text-sm text-[#12201a] hover:bg-[#f3f5f4]"
          >
            <AccountAvatar
              :uuid="profile?.uuid"
              :email="profile?.email"
              :first-name="profile?.firstName"
              :last-name="profile?.lastName"
              :avatar-choice="profile?.avatarChoice"
              size="sm"
            />
            <span class="max-w-28 truncate">{{ profile?.firstName || 'Account' }}</span>
            <VerifiedBadge :uuid="profile?.uuid" />
          </NuxtLink>
          <UButton
            color="neutral"
            class="rounded-full"
            @click="handleLogout"
          >
            Sign out
          </UButton>
        </template>
        <template v-else>
          <UButton
            :to="signInTo"
            color="neutral"
            variant="outline"
            class="rounded-full"
          >
            Sign in
          </UButton>
          <UButton
            :to="registerTo"
            color="neutral"
            class="rounded-full"
          >
            Create Account
          </UButton>
        </template>
      </div>

      <div class="flex items-center gap-1 lg:hidden">
        <AccountNotificationBell v-if="isAuthenticated" />
        <UButton
          color="neutral"
          variant="ghost"
          square
          :aria-expanded="mobileOpen"
          aria-controls="mobile-nav"
          aria-label="Open menu"
          @click="mobileOpen = true"
        >
        <UIcon
          name="i-lucide-menu"
          class="size-5"
        />
      </UButton>
      </div>
    </div>

    <USlideover
      v-model:open="mobileOpen"
      title="Menu"
    >
      <template #body>
        <nav
          id="mobile-nav"
          class="flex flex-col gap-4"
          aria-label="Mobile"
        >
          <form @submit.prevent="submitSearch">
            <UInput
              v-model="search"
              placeholder="Search equipment"
            />
          </form>
          <NuxtLink
            v-for="item in visibleNavItems"
            :key="item.label"
            :to="item.to"
            class="text-base text-[#12201a]"
            @click="mobileOpen = false"
          >
            {{ item.label }}
          </NuxtLink>
          <template v-if="isAuthenticated">
            <NuxtLink
              :to="homePath"
              class="flex items-center gap-3 text-base text-[#12201a]"
              @click="mobileOpen = false"
            >
              <AccountAvatar
                :uuid="profile?.uuid"
                :email="profile?.email"
                :first-name="profile?.firstName"
                :last-name="profile?.lastName"
                :avatar-choice="profile?.avatarChoice"
                size="sm"
              />
              <span class="inline-flex items-center gap-1.5">
                {{ profile?.firstName || 'Account' }}
                <VerifiedBadge :uuid="profile?.uuid" />
              </span>
            </NuxtLink>
            <UButton
              color="neutral"
              variant="outline"
              block
              @click="handleLogout"
            >
              Sign out
            </UButton>
          </template>
          <template v-else>
            <UButton
              :to="signInTo"
              color="neutral"
              variant="outline"
              block
              @click="mobileOpen = false"
            >
              Sign in
            </UButton>
            <UButton
              :to="registerTo"
              color="neutral"
              block
              class="rounded-full"
              @click="mobileOpen = false"
            >
              Create Account
            </UButton>
          </template>
        </nav>
      </template>
    </USlideover>
  </header>
</template>
