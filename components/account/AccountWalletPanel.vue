<script setup lang="ts">
import type { OwnedVoucher, OwnedVoucherListResponse } from '~/types/voucher'
import type { OwnWalletResponse } from '~/types/wallet'
import { formatBusinessDateTime } from '~/utils/datetime'

const { session, authHeaders, profile } = useAuth()
const { formatMoney } = useCurrency()
const wallet = ref<OwnWalletResponse | null>(null)
const vouchers = ref<OwnedVoucher[]>([])
let loaded = false

async function load() {
  if (loaded || !import.meta.client || !session.value?.access_token) {
    return
  }
  loaded = true
  try {
    const headers = authHeaders()
    const [walletResult, voucherResult] = await Promise.all([
      $fetch<OwnWalletResponse>('/api/auth/wallet', { headers }),
      $fetch<OwnedVoucherListResponse>('/api/auth/vouchers', { headers }),
    ])
    wallet.value = walletResult
    vouchers.value = voucherResult.items
  }
  catch {
    loaded = false
  }
}

watch(() => session.value?.access_token, load, { immediate: true })

const canSeeWallet = computed(() => profile.value?.role === 'customer' || profile.value?.role === 'commissioner')
const showWallet = computed(() => canSeeWallet.value && Boolean(wallet.value?.setupReady))
const showVouchers = computed(() => vouchers.value.length > 0)
const showPanel = computed(() => showWallet.value || showVouchers.value)
</script>

<template>
  <section
    v-if="showPanel"
    class="account-panel mt-6 p-5 sm:p-6"
  >
    <h2 class="flex items-center gap-2 font-semibold text-[#12201a]">
      <UIcon
        name="i-lucide-wallet"
        class="size-4 text-[#5c6a64]"
      />
      Wallet
    </h2>
    <p class="mt-0.5 text-sm text-[#5c6a64]">
      Use credit or a voucher before you pay.
    </p>

    <div class="mt-5 grid gap-5 lg:grid-cols-2 lg:items-start">
      <section
        v-if="showWallet"
        class="rounded-xl border border-[#12201a]/8 bg-[#f4f6f5] p-4"
      >
        <p class="text-xs font-medium uppercase tracking-wide text-[#5c6a64]">
          Amounts
        </p>
        <p class="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-[#12201a]">
          {{ formatMoney(wallet?.balance ?? 0) }}
        </p>
        <p class="mt-1 text-sm text-[#5c6a64]">
          Referral credit. Each successful invite adds to this one balance.
        </p>
        <ul
          v-if="wallet?.entries.length"
          class="mt-4 space-y-2"
        >
          <li
            v-for="entry in wallet.entries"
            :key="entry.uuid"
            class="flex items-start justify-between gap-3 text-sm"
          >
            <span class="min-w-0">
              <span class="block text-[#12201a]">{{ entry.label }}</span>
              <span class="block text-xs text-[#5c6a64]">{{ formatBusinessDateTime(entry.createdAt) }}</span>
            </span>
            <span
              class="shrink-0 tabular-nums font-medium"
              :class="entry.amount < 0 ? 'text-[#5c6a64]' : 'text-emerald-700'"
            >
              {{ entry.amount < 0 ? '−' : '+' }}{{ formatMoney(Math.abs(entry.amount)) }}
            </span>
          </li>
        </ul>
      </section>

      <section
        v-if="showVouchers"
        class="min-w-0"
      >
        <p class="text-xs font-medium uppercase tracking-wide text-[#5c6a64]">
          Vouchers
        </p>
        <p class="mt-1 text-sm text-[#5c6a64]">
          These codes stay on your account. Enter one on the booking or Pay page.
        </p>
        <AccountVoucherList
          class="mt-3"
          :items="vouchers"
        />
      </section>
    </div>
  </section>
</template>
