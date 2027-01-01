<script setup lang="ts">
import type { AdminCustomer, AdminCustomerListResponse, AdminDeletedAccount, AdminSystemUser } from '~/types/notification'
import { commissionerBookingUrl, commissionerShareToken } from '~/utils/commissioner-referral'
import { formatBusinessDate } from '~/utils/datetime'
import { personDisplayName } from '~/utils/person'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Customers',
  path: '/admin/customers',
})

const ACCOUNT_TABS = ['customers', 'system', 'commissioners', 'deleted'] as const
type AccountTab = typeof ACCOUNT_TABS[number]

const toast = useToast()
const route = useRoute()
const router = useRouter()
const { profile } = useAuth()
const PAGE_SIZE = 20
const searchInput = ref('')
const search = refDebounced(searchInput, 300)
const page = ref(1)
const systemPage = ref(1)
const commissionerPage = ref(1)
const deletedPage = ref(1)
const query = computed(() => ({
  search: search.value || undefined,
  page: page.value,
  pageSize: PAGE_SIZE,
}))

const [
  { data, error, pending, refresh },
  {
    data: systemUsers,
    error: systemError,
    pending: systemPending,
    refresh: refreshSystemUsers,
  },
  {
    data: commissioners,
    refresh: refreshCommissioners,
  },
  {
    data: deletedAccounts,
    pending: deletedPending,
    refresh: refreshDeletedAccounts,
  },
] = await Promise.all([
  useFetch<AdminCustomerListResponse>('/api/admin/customers', {
    query,
    watch: [query],
  }),
  useFetch<AdminSystemUser[]>('/api/admin/system-users'),
  useFetch<AdminSystemUser[]>('/api/admin/commissioners'),
  useFetch<AdminDeletedAccount[]>('/api/admin/customers/deleted'),
])

const unavailable = computed(() => error.value?.statusCode === 503 || systemError.value?.statusCode === 503)
const totalPages = computed(() => pageCount(data.value?.total ?? 0))
const confirmUuid = ref<string | null>(null)
const confirmRole = ref<'admin' | 'commissioner' | null>(null)
const promoting = ref(false)
const systemSearch = ref('')
const commissionerSearch = ref('')
const deletedSearch = ref('')

function tabFromQuery(value: unknown): AccountTab {
  return ACCOUNT_TABS.includes(value as AccountTab) ? value as AccountTab : 'customers'
}

const tab = computed(() => tabFromQuery(route.query.tab))

watch(search, () => {
  page.value = 1
})
watch(systemSearch, () => {
  systemPage.value = 1
})
watch(commissionerSearch, () => {
  commissionerPage.value = 1
})
watch(deletedSearch, () => {
  deletedPage.value = 1
})
watch(totalPages, (pages) => {
  if (page.value > pages) {
    page.value = pages
  }
})

function displayName(person: { firstName: string, lastName: string, email?: string | null, walkIn?: boolean }) {
  return personDisplayName(person)
}

function pageCount(total: number) {
  return Math.max(1, Math.ceil(total / PAGE_SIZE))
}

function pageSlice<T>(rows: T[], currentPage: number) {
  const start = (currentPage - 1) * PAGE_SIZE
  return rows.slice(start, start + PAGE_SIZE)
}

function pageRange(total: number, currentPage: number) {
  if (!total) {
    return { start: 0, end: 0 }
  }
  return {
    start: (currentPage - 1) * PAGE_SIZE + 1,
    end: Math.min(currentPage * PAGE_SIZE, total),
  }
}

function deletedRoleLabel(role: AdminDeletedAccount['role']) {
  if (role === 'admin') {
    return 'System user'
  }
  if (role === 'commissioner') {
    return 'Commissioner'
  }
  return 'Customer'
}

function matchesAccount(
  person: { firstName?: string | null, lastName?: string | null, email?: string | null, phone?: string | null, role?: string | null },
  term: string,
) {
  const needle = term.trim().toLowerCase()
  if (!needle) {
    return true
  }
  return [person.firstName, person.lastName, person.email, person.phone, person.role]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(needle)
}

const visibleSystemUsers = computed(() => (systemUsers.value ?? []).filter(person => matchesAccount(person, systemSearch.value)))
const visibleCommissioners = computed(() => (commissioners.value ?? []).filter(person => matchesAccount(person, commissionerSearch.value)))
const visibleDeletedAccounts = computed(() => (deletedAccounts.value ?? []).filter(person => matchesAccount(person, deletedSearch.value)))
const systemTotalPages = computed(() => pageCount(visibleSystemUsers.value.length))
const commissionerTotalPages = computed(() => pageCount(visibleCommissioners.value.length))
const deletedTotalPages = computed(() => pageCount(visibleDeletedAccounts.value.length))
const pagedSystemUsers = computed(() => pageSlice(visibleSystemUsers.value, systemPage.value))
const pagedCommissioners = computed(() => pageSlice(visibleCommissioners.value, commissionerPage.value))
const pagedDeletedAccounts = computed(() => pageSlice(visibleDeletedAccounts.value, deletedPage.value))

watch(systemTotalPages, (pages) => {
  if (systemPage.value > pages) {
    systemPage.value = pages
  }
})
watch(commissionerTotalPages, (pages) => {
  if (commissionerPage.value > pages) {
    commissionerPage.value = pages
  }
})
watch(deletedTotalPages, (pages) => {
  if (deletedPage.value > pages) {
    deletedPage.value = pages
  }
})

const tabs = computed(() => [
  { id: 'customers' as const, label: 'Customers', count: data.value?.total ?? 0, icon: 'i-lucide-users' },
  { id: 'system' as const, label: 'System users', count: systemUsers.value?.length ?? 0, icon: 'i-lucide-shield-check' },
  { id: 'commissioners' as const, label: 'Commissioners', count: commissioners.value?.length ?? 0, icon: 'i-lucide-hand-coins' },
  { id: 'deleted' as const, label: 'Deleted', count: deletedAccounts.value?.length ?? 0, icon: 'i-lucide-rotate-ccw' },
])

async function refreshAccountLists() {
  await Promise.all([refresh(), refreshSystemUsers(), refreshCommissioners(), refreshDeletedAccounts()])
}

function closeAccountActions() {
  confirmUuid.value = null
  confirmRole.value = null
  deleteUuid.value = null
  restoreUuid.value = null
}

async function setTab(next: AccountTab) {
  closeAccountActions()
  await router.replace({
    query: next === 'customers' ? {} : { tab: next },
  })
}

const deleteUuid = ref<string | null>(null)
const deleting = ref(false)
const restoreUuid = ref<string | null>(null)
const restoring = ref(false)
const config = useRuntimeConfig()
const siteOrigin = computed(() => String(config.public.siteUrl || '').replace(/\/$/, '') || (import.meta.client ? window.location.origin : 'http://localhost:3000'))

async function copyCommissionerBookingLink(person: AdminSystemUser) {
  const url = commissionerBookingUrl(siteOrigin.value, commissionerShareToken({
    uuid: person.uuid,
    referralCode: person.referralCode,
  }))
  try {
    await navigator.clipboard.writeText(url)
    toast.add({
      title: `Storefront link copied for ${displayName(person)}`,
      description: 'Customers book from this commissioner storefront.',
      color: 'success',
    })
  }
  catch {
    toast.add({
      title: 'Copy this booking link',
      description: url,
      color: 'warning',
    })
  }
}

async function deleteAccount(person: { uuid: string, firstName: string, lastName: string }) {
  deleting.value = true
  try {
    await $fetch(`/api/admin/customers/${person.uuid}`, { method: 'DELETE' })
    deleteUuid.value = null
    toast.add({ title: `${displayName(person)} was deleted`, color: 'success' })
    await refreshAccountLists()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not delete that account.',
      color: 'error',
    })
  }
  finally {
    deleting.value = false
  }
}

const linkingUuid = ref<string | null>(null)

async function linkCommissioner(customer: AdminCustomer, commissionerUuid: string) {
  linkingUuid.value = customer.uuid
  try {
    const result = await $fetch<{ linkedCommissioner: AdminCustomer['linkedCommissioner'] }>(`/api/admin/customers/${customer.uuid}/assigned-commissioner`, {
      method: 'PATCH',
      body: { commissionerUuid },
    })
    toast.add({
      title: result.linkedCommissioner
        ? `${displayName(customer)} is linked to ${result.linkedCommissioner.firstName} ${result.linkedCommissioner.lastName}`
        : `${displayName(customer)} is no longer linked to a commissioner`,
      color: 'success',
    })
    await refresh()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({ title: payload?.message || 'We could not link that commissioner.', color: 'error' })
    await refresh()
  }
  finally {
    linkingUuid.value = null
  }
}

async function restoreAccount(person: AdminDeletedAccount) {
  restoring.value = true
  try {
    await $fetch(`/api/admin/customers/${person.uuid}/restore`, { method: 'POST' })
    restoreUuid.value = null
    toast.add({ title: `${displayName(person)} was restored`, color: 'success' })
    await refreshAccountLists()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not restore that account.',
      color: 'error',
    })
  }
  finally {
    restoring.value = false
  }
}

async function promote(customer: AdminCustomer) {
  if (!confirmRole.value) {
    return
  }
  promoting.value = true
  const asCommissioner = confirmRole.value === 'commissioner'
  try {
    await $fetch(
      asCommissioner
        ? `/api/admin/customers/${customer.uuid}/commissioner`
        : `/api/admin/customers/${customer.uuid}/promote`,
      { method: 'POST' },
    )
    confirmUuid.value = null
    confirmRole.value = null
    toast.add({
      title: asCommissioner
        ? `${displayName(customer)} is now a commissioner`
        : `${displayName(customer)} is now a system user`,
      color: 'success',
    })
    await refreshAccountLists()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    toast.add({
      title: payload?.message || 'We could not change that account.',
      color: 'error',
    })
  }
  finally {
    promoting.value = false
  }
}
</script>

<template>
  <div class="w-full space-y-6">
    <AdminPageHeader
      eyebrow="Operations"
      title="Customers"
      description="Open one account group at a time: customers, system users, commissioners, or deleted accounts."
    />

    <AdminNotice
      v-if="unavailable"
      title="Customers are not connected"
      description="Add live Supabase credentials to load customer profiles."
    />

    <template v-else>
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          v-for="item in tabs"
          :key="item.id"
          type="button"
          class="flex min-w-0 flex-col justify-between gap-3 rounded-2xl border p-4 text-left transition-colors sm:p-5"
          :class="tab === item.id
            ? 'border-transparent bg-[#12201a] text-white'
            : 'border-stone-200 bg-white text-stone-900 hover:border-stone-300'"
          :aria-pressed="tab === item.id"
          @click="setTab(item.id)"
        >
          <span class="flex items-start justify-between gap-2">
            <span
              class="text-[11px] font-medium uppercase tracking-wider"
              :class="tab === item.id ? 'text-white/60' : 'text-stone-500'"
            >{{ item.label }}</span>
            <UIcon
              :name="item.icon"
              class="size-4 shrink-0"
              :class="tab === item.id ? 'text-white/60' : 'text-stone-400'"
            />
          </span>
          <span class="text-2xl font-semibold tracking-tight">
            {{ item.count }}
          </span>
        </button>
      </div>

      <div class="sticky top-0 z-10 -mx-3 border-y border-stone-200 bg-slate-50/95 px-3 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div
          class="flex gap-2 overflow-x-auto pb-0.5"
          role="tablist"
          aria-label="Account groups"
        >
          <UButton
            v-for="item in tabs"
            :key="item.id"
            role="tab"
            :aria-selected="tab === item.id"
            :icon="item.icon"
            :color="tab === item.id ? 'primary' : 'neutral'"
            :variant="tab === item.id ? 'solid' : 'outline'"
            class="shrink-0"
            @click="setTab(item.id)"
          >
            {{ item.label }}
            <span
              class="ml-1 rounded-full px-1.5 py-0.5 text-[11px]"
              :class="tab === item.id ? 'bg-white/15' : 'bg-stone-100 text-stone-600'"
            >{{ item.count }}</span>
          </UButton>
        </div>
      </div>

      <section
        v-if="tab === 'customers'"
        class="space-y-4"
        role="tabpanel"
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 class="text-base font-semibold text-stone-900">
              Customer accounts
            </h3>
            <p class="mt-1 text-sm text-stone-500">
              Search a customer, link a commissioner, or change the account role.
            </p>
          </div>
          <p class="text-sm text-stone-500">
            {{ data?.total ?? 0 }} account{{ (data?.total ?? 0) === 1 ? '' : 's' }}
          </p>
        </div>

        <form
          class="rounded-2xl border border-stone-200 bg-white p-4"
          method="get"
          @submit.prevent
        >
          <label
            class="sr-only"
            for="customer-search"
          >Search customers</label>
          <div class="relative lg:max-w-md">
            <UIcon
              name="i-lucide-search"
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400"
            />
            <input
              id="customer-search"
              v-model="searchInput"
              class="w-full rounded-lg border border-stone-200 py-2 pr-3 pl-9 text-sm"
              placeholder="Search name"
            >
          </div>
        </form>

        <div
          v-if="pending && !data"
          class="space-y-3"
        >
          <USkeleton class="h-20 w-full" />
          <USkeleton class="h-20 w-full" />
        </div>

        <AdminNotice
          v-else-if="error"
          title="Customers could not be loaded"
          description="Refresh this page. Customer accounts will appear here when the list loads."
        />

        <AdminNotice
          v-else-if="!data?.items.length"
          title="No customers"
          :description="search ? 'No customer matches that name.' : 'Registered customers will appear here. You can make one a system user.'"
        />

        <ul
          v-else
          class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white"
        >
          <li
            v-for="customer in data.items"
            :key="customer.uuid"
            class="grid gap-4 px-4 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center"
          >
            <div class="flex min-w-0 items-start gap-3">
              <AccountAvatar
                :uuid="customer.uuid"
                :email="customer.email"
                :first-name="customer.firstName"
                :last-name="customer.lastName"
                :returning-client="customer.returningClient"
                size="sm"
              />
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ displayName(customer) }}
                  <VerifiedBadge
                    :verified="customer.verifiedClient"
                    :tier="customer.verifiedTier"
                  />
                </p>
                <p class="mt-1 text-sm break-words text-stone-500">
                  {{ customer.walkIn ? 'Walk-in, no email given' : (customer.email || 'No account email') }}
                </p>
                <p class="text-sm text-stone-500">
                  {{ customer.phone || 'No phone' }} · joined {{ formatBusinessDate(customer.createdAt) }}
                </p>
              </div>
            </div>

            <div class="min-w-0">
              <label
                v-if="data.commissionerLinksAvailable !== false"
                class="block text-xs font-medium text-stone-500"
              >
                Commissioner
                <select
                  class="mt-1 h-9 w-full rounded-lg border border-stone-200 bg-white px-2 text-sm text-stone-800"
                  :value="customer.linkedCommissioner?.uuid || ''"
                  :disabled="linkingUuid === customer.uuid"
                  @change="linkCommissioner(customer, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">
                    Not linked
                  </option>
                  <option
                    v-for="person in commissioners"
                    :key="person.uuid"
                    :value="person.uuid"
                  >
                    {{ displayName(person) }}
                  </option>
                </select>
              </label>
              <p
                v-else
                class="text-xs text-stone-500"
              >
                Paste 20261026000000_customer_commissioner_binding.sql in Supabase to link customers to commissioners.
              </p>
              <p
                v-if="customer.linkedCommissioner"
                class="mt-1.5 text-xs font-medium text-emerald-700"
              >
                Earns commission on new bookings
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2 lg:justify-end">
              <span class="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
                {{ customer.rentalCount }} rental{{ customer.rentalCount === 1 ? '' : 's' }}
              </span>
              <template v-if="confirmUuid === customer.uuid">
                <UButton
                  size="xs"
                  :loading="promoting && confirmRole === 'commissioner'"
                  @click="confirmRole = 'commissioner'; promote(customer)"
                >
                  Make commissioner
                </UButton>
                <UButton
                  size="xs"
                  :loading="promoting && confirmRole === 'admin'"
                  @click="confirmRole = 'admin'; promote(customer)"
                >
                  Make system user
                </UButton>
                <UButton
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  :disabled="promoting"
                  @click="confirmUuid = null; confirmRole = null"
                >
                  Cancel
                </UButton>
              </template>
              <UButton
                v-else
                color="neutral"
                variant="outline"
                size="xs"
                @click="confirmUuid = customer.uuid; deleteUuid = null"
              >
                Change role
              </UButton>
              <AdminDeleteAccount
                :open="deleteUuid === customer.uuid"
                :loading="deleting"
                @start="deleteUuid = customer.uuid; confirmUuid = null; confirmRole = null"
                @cancel="deleteUuid = null"
                @confirm="deleteAccount(customer)"
              />
            </div>
          </li>
        </ul>

        <div
          v-if="(data?.total ?? 0) > 0"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-stone-500">
            {{ pageRange(data?.total ?? 0, page).start }}–{{ pageRange(data?.total ?? 0, page).end }} of {{ data?.total ?? 0 }}
            <span class="text-stone-400">·</span>
            Page {{ page }} of {{ totalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="page <= 1"
              @click="page -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="page >= totalPages"
              @click="page += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>

      <section
        v-else-if="tab === 'system'"
        class="space-y-4"
        role="tabpanel"
      >
        <div>
          <h3 class="text-base font-semibold text-stone-900">
            System users
          </h3>
          <p class="mt-1 text-sm text-stone-500">
            These accounts can open the operations console. Promote a customer to add another admin.
          </p>
        </div>

        <form
          class="rounded-2xl border border-stone-200 bg-white p-4"
          method="get"
          @submit.prevent
        >
          <label
            class="sr-only"
            for="system-search"
          >Search system users</label>
          <div class="relative lg:max-w-md">
            <UIcon
              name="i-lucide-search"
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400"
            />
            <input
              id="system-search"
              v-model="systemSearch"
              class="w-full rounded-lg border border-stone-200 py-2 pr-3 pl-9 text-sm"
              placeholder="Search name or email"
            >
          </div>
        </form>

        <div
          v-if="systemPending && !systemUsers"
          class="space-y-3"
        >
          <USkeleton class="h-20 w-full" />
        </div>

        <AdminNotice
          v-else-if="!visibleSystemUsers.length"
          title="No system users"
          :description="systemSearch ? 'No system user matches that search.' : 'The signed-in admin should appear here after profiles load.'"
        />

        <ul
          v-else
          class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white"
        >
          <li
            v-for="user in pagedSystemUsers"
            :key="user.uuid"
            class="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          >
            <div class="flex min-w-0 items-center gap-3">
              <AccountAvatar
                :uuid="user.uuid"
                :email="user.email"
                :first-name="user.firstName"
                :last-name="user.lastName"
                size="sm"
              />
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ displayName(user) }}
                  <span
                    v-if="user.uuid === profile?.uuid"
                    class="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600"
                  >You</span>
                </p>
                <p class="text-sm break-words text-stone-500">
                  {{ user.email || 'No account email' }} · joined {{ formatBusinessDate(user.createdAt) }}
                </p>
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <span class="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
                Admin
              </span>
              <AdminDeleteAccount
                v-if="user.uuid !== profile?.uuid"
                :open="deleteUuid === user.uuid"
                :loading="deleting"
                @start="deleteUuid = user.uuid"
                @cancel="deleteUuid = null"
                @confirm="deleteAccount(user)"
              />
            </div>
          </li>
        </ul>

        <div
          v-if="visibleSystemUsers.length"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-stone-500">
            {{ pageRange(visibleSystemUsers.length, systemPage).start }}–{{ pageRange(visibleSystemUsers.length, systemPage).end }} of {{ visibleSystemUsers.length }}
            <span class="text-stone-400">·</span>
            Page {{ systemPage }} of {{ systemTotalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="systemPage <= 1"
              @click="systemPage -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="systemPage >= systemTotalPages"
              @click="systemPage += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>

      <section
        v-else-if="tab === 'commissioners'"
        class="space-y-4"
        role="tabpanel"
      >
        <div class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 class="text-base font-semibold text-stone-900">
              Commissioners
            </h3>
            <p class="mt-1 text-sm text-stone-500">
              These accounts book equipment for a client. Copy a storefront link, or open the commission list.
            </p>
          </div>
          <UButton
            to="/admin/commissioners"
            color="neutral"
            variant="outline"
            icon="i-lucide-hand-coins"
          >
            Commission list
          </UButton>
        </div>

        <form
          class="rounded-2xl border border-stone-200 bg-white p-4"
          method="get"
          @submit.prevent
        >
          <label
            class="sr-only"
            for="commissioner-search"
          >Search commissioners</label>
          <div class="relative lg:max-w-md">
            <UIcon
              name="i-lucide-search"
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400"
            />
            <input
              id="commissioner-search"
              v-model="commissionerSearch"
              class="w-full rounded-lg border border-stone-200 py-2 pr-3 pl-9 text-sm"
              placeholder="Search name or email"
            >
          </div>
        </form>

        <AdminNotice
          v-if="!visibleCommissioners.length"
          title="No commissioners"
          :description="commissionerSearch ? 'No commissioner matches that search.' : 'Promote a customer to let them book equipment and earn a commission.'"
        />

        <ul
          v-else
          class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white"
        >
          <li
            v-for="user in pagedCommissioners"
            :key="user.uuid"
            class="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start"
          >
            <div class="flex min-w-0 items-start gap-3">
              <AccountAvatar
                :uuid="user.uuid"
                :email="user.email"
                :first-name="user.firstName"
                :last-name="user.lastName"
                commissioner
                size="sm"
              />
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ displayName(user) }}
                </p>
                <p class="text-sm break-words text-stone-500">
                  {{ user.email || 'No account email' }} · joined {{ formatBusinessDate(user.createdAt) }}
                </p>
                <ul
                  v-if="user.promoQrs?.length"
                  class="mt-2 space-y-1 text-xs text-stone-500"
                >
                  <li
                    v-for="promo in user.promoQrs"
                    :key="promo.uuid"
                    class="truncate"
                  >
                    <span class="font-medium text-stone-700">{{ promo.name }}</span>
                    <span v-if="!promo.isActive"> · disabled</span>
                    ·
                    <NuxtLink
                      :to="`/promo/${promo.code}`"
                      class="text-lumen-700 hover:text-lumen-800"
                      target="_blank"
                    >
                      Promo QR
                    </NuxtLink>
                  </li>
                </ul>
              </div>
            </div>
            <div class="flex shrink-0 flex-wrap items-center justify-end gap-2">
              <span class="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
                Commissioner
              </span>
              <UButton
                size="sm"
                color="neutral"
                variant="soft"
                icon="i-lucide-link"
                @click="copyCommissionerBookingLink(user)"
              >
                Copy storefront link
              </UButton>
              <AdminDeleteAccount
                :open="deleteUuid === user.uuid"
                :loading="deleting"
                @start="deleteUuid = user.uuid"
                @cancel="deleteUuid = null"
                @confirm="deleteAccount(user)"
              />
            </div>
          </li>
        </ul>

        <div
          v-if="visibleCommissioners.length"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-stone-500">
            {{ pageRange(visibleCommissioners.length, commissionerPage).start }}–{{ pageRange(visibleCommissioners.length, commissionerPage).end }} of {{ visibleCommissioners.length }}
            <span class="text-stone-400">·</span>
            Page {{ commissionerPage }} of {{ commissionerTotalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="commissionerPage <= 1"
              @click="commissionerPage -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="commissionerPage >= commissionerTotalPages"
              @click="commissionerPage += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>

      <section
        v-else
        class="space-y-4"
        role="tabpanel"
      >
        <div>
          <h3 class="text-base font-semibold text-stone-900">
            Deleted accounts
          </h3>
          <p class="mt-1 text-sm text-stone-500">
            Restore a deleted customer, commissioner, or system user so they can sign in again. Past bookings stay on the same profile.
          </p>
        </div>

        <form
          class="rounded-2xl border border-stone-200 bg-white p-4"
          method="get"
          @submit.prevent
        >
          <label
            class="sr-only"
            for="deleted-search"
          >Search deleted accounts</label>
          <div class="relative lg:max-w-md">
            <UIcon
              name="i-lucide-search"
              class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-stone-400"
            />
            <input
              id="deleted-search"
              v-model="deletedSearch"
              class="w-full rounded-lg border border-stone-200 py-2 pr-3 pl-9 text-sm"
              placeholder="Search name or email"
            >
          </div>
        </form>

        <div
          v-if="deletedPending && !deletedAccounts"
          class="space-y-3"
        >
          <USkeleton class="h-20 w-full" />
        </div>

        <AdminNotice
          v-else-if="!visibleDeletedAccounts.length"
          title="No deleted accounts"
          :description="deletedSearch ? 'No deleted account matches that search.' : 'Deleted accounts appear here so you can restore them.'"
        />

        <ul
          v-else
          class="divide-y divide-stone-100 overflow-hidden rounded-2xl border border-stone-200 bg-white"
        >
          <li
            v-for="person in pagedDeletedAccounts"
            :key="person.uuid"
            class="grid gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
          >
            <div class="flex min-w-0 items-center gap-3">
              <AccountAvatar
                :uuid="person.uuid"
                :email="person.email"
                :first-name="person.firstName"
                :last-name="person.lastName"
                size="sm"
              />
              <div class="min-w-0">
                <p class="font-medium text-stone-900">
                  {{ displayName(person) }}
                </p>
                <p class="text-sm break-words text-stone-500">
                  {{ person.walkIn ? 'Walk-in, no email given' : (person.email || 'No account email') }}
                  <template v-if="person.deletedAt">
                    · deleted {{ formatBusinessDate(person.deletedAt) }}
                  </template>
                </p>
              </div>
            </div>
            <div class="flex flex-wrap items-center justify-end gap-2">
              <span class="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-medium text-stone-600">
                {{ deletedRoleLabel(person.role) }}
              </span>
              <AdminRestoreAccount
                :open="restoreUuid === person.uuid"
                :loading="restoring"
                @start="restoreUuid = person.uuid"
                @cancel="restoreUuid = null"
                @confirm="restoreAccount(person)"
              />
            </div>
          </li>
        </ul>

        <div
          v-if="visibleDeletedAccounts.length"
          class="flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-sm text-stone-500">
            {{ pageRange(visibleDeletedAccounts.length, deletedPage).start }}–{{ pageRange(visibleDeletedAccounts.length, deletedPage).end }} of {{ visibleDeletedAccounts.length }}
            <span class="text-stone-400">·</span>
            Page {{ deletedPage }} of {{ deletedTotalPages }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              :disabled="deletedPage <= 1"
              @click="deletedPage -= 1"
            >
              Previous
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              :disabled="deletedPage >= deletedTotalPages"
              @click="deletedPage += 1"
            >
              Next
            </UButton>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>
