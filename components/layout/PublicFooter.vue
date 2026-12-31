<script setup lang="ts">
import { APP_NAME, BUSINESS_ADDRESS, BUSINESS_EMAIL, BUSINESS_PHONE, BUSINESS_PHONE_DISPLAY, FACEBOOK_URL, INSTAGRAM_URL } from '~/utils/constants'
import { normalizeCommissionerReferralCode } from '~/utils/commissioner-referral'
import { authPageLocation, queryRedirectPath } from '~/utils/auth'

const year = new Date().getFullYear()
const route = useRoute()
const { isAuthenticated } = useAuth()
const guestAuthRedirect = computed(() => {
  if (route.path.startsWith('/c/') && normalizeCommissionerReferralCode(route.params.id)) {
    return queryRedirectPath(route.fullPath)
  }
  const host = Array.isArray(route.query.host) ? route.query.host[0] : route.query.host
  return route.path.startsWith('/rentals/new') && normalizeCommissionerReferralCode(host)
    ? queryRedirectPath(route.fullPath)
    : undefined
})
const registerTo = computed(() => authPageLocation('/register', guestAuthRedirect.value))
</script>

<template>
  <footer class="site-footer bg-[#0f1c17] text-white">
    <div class="mx-auto grid max-w-7xl gap-10 px-4 py-14 text-center sm:grid-cols-2 sm:px-6 sm:text-left lg:grid-cols-5 lg:px-8">
      <div class="flex justify-center sm:justify-start">
        <AppLogo on-dark />
      </div>

      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
          Rent
        </p>
        <ul class="mt-4 space-y-2 text-sm text-white/75">
          <li>
            <NuxtLink
              to="/products"
              class="hover:text-white"
            >
              Equipment
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              :to="registerTo"
              class="hover:text-white"
            >
              Create account
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/#how-it-works"
              class="hover:text-white"
            >
              Explore
            </NuxtLink>
          </li>
        </ul>
      </div>

      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
          Company
        </p>
        <ul class="mt-4 space-y-2 text-sm text-white/75">
          <li>
            <NuxtLink
              to="/#how-it-works"
              class="hover:text-white"
            >
              How it Works
            </NuxtLink>
          </li>
          <li v-if="isAuthenticated">
            <NuxtLink
              to="/my-rentals"
              class="hover:text-white"
            >
              My Bookings
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/about"
              class="hover:text-white"
            >
              About
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/faq"
              class="hover:text-white"
            >
              FAQs
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/terms"
              class="hover:text-white"
            >
              Terms & Conditions
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/privacy"
              class="hover:text-white"
            >
              Privacy Policy
            </NuxtLink>
          </li>
          <li>
            <NuxtLink
              to="/cookies"
              class="hover:text-white"
            >
              Cookie Policy
            </NuxtLink>
          </li>
        </ul>
      </div>

      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
          Contact
        </p>
        <ul class="mt-4 space-y-2 text-sm text-white/75">
          <li>
            <a
              :href="`mailto:${BUSINESS_EMAIL}`"
              class="hover:text-white"
            >
              {{ BUSINESS_EMAIL }}
            </a>
          </li>
          <li>
            <a
              :href="`tel:${BUSINESS_PHONE}`"
              class="hover:text-white"
            >
              {{ BUSINESS_PHONE_DISPLAY }}
            </a>
          </li>
          <li>{{ BUSINESS_ADDRESS }}</li>
        </ul>
      </div>

      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.16em] text-white/45">
          Follow us
        </p>
        <div class="mt-4 flex justify-center gap-3 text-white/75 sm:justify-start">
          <a
            :href="FACEBOOK_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex size-9 items-center justify-center rounded-full border border-white/15 hover:border-white/40 hover:text-white max-sm:size-11"
            aria-label="JRY Rentals on Facebook"
          >
            <UIcon
              name="i-lucide-facebook"
              class="size-4"
            />
          </a>
          <a
            :href="INSTAGRAM_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex size-9 items-center justify-center rounded-full border border-white/15 hover:border-white/40 hover:text-white max-sm:size-11"
            aria-label="JRY Rentals on Instagram"
          >
            <UIcon
              name="i-lucide-instagram"
              class="size-4"
            />
          </a>
        </div>
      </div>
    </div>

    <div class="border-t border-white/10">
      <div class="mx-auto flex max-w-7xl flex-col items-center gap-2 px-4 py-4 text-center text-xs text-white/45 sm:px-6 md:grid md:grid-cols-[1fr_auto_1fr] md:gap-6 lg:px-8">
        <p class="md:justify-self-start md:text-left">
          © {{ year }} {{ APP_NAME }}. All rights reserved.
        </p>
        <p class="md:justify-self-center">
          Powered By:
          <a
            href="https://www.thefusionwork.com/"
            target="_blank"
            rel="noopener noreferrer"
            class="font-medium text-white/70 hover:text-white"
          >FusionWork</a>
        </p>
        <div class="flex flex-wrap justify-center gap-4 md:justify-self-end">
          <NuxtLink
            to="/privacy"
            class="hover:text-white"
          >
            Privacy Policy
          </NuxtLink>
          <NuxtLink
            to="/cookies"
            class="hover:text-white"
          >
            Cookie Policy
          </NuxtLink>
          <NuxtLink
            to="/terms"
            class="hover:text-white"
          >
            Terms & Conditions
          </NuxtLink>
        </div>
      </div>
    </div>
  </footer>
</template>
