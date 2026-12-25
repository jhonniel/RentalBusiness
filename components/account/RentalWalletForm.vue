<script setup lang="ts">
import type { PublicRental } from '~/types/rental'
import type { OwnWalletResponse } from '~/types/wallet'

const props = defineProps<{
  rentalUuid: string
  walletAmount?: number
  voucherApplied?: boolean
  editable: boolean
  centered?: boolean
}>()

const emit = defineEmits<{
  applied: [rental: PublicRental]
}>()

const toast = useToast()
const { authHeaders } = useAuth()
const { formatMoney } = useCurrency()
const wallet = ref<OwnWalletResponse | null>(null)
const pending = ref(false)
const formError = ref('')

const applied = computed(() => Number(props.walletAmount ?? 0))
const blockedByVoucher = computed(() => Boolean(props.voucherApplied) && applied.value <= 0)
const showForm = computed(() => Boolean(wallet.value?.setupReady) || applied.value > 0)

async function loadWallet() {
  if (!import.meta.client) {
    return
  }
  try {
    wallet.value = await $fetch<OwnWalletResponse>('/api/auth/wallet', { headers: authHeaders() })
  }
  catch {
    wallet.value = { setupReady: false, balance: 0, entries: [] }
  }
}

onMounted(loadWallet)

async function applyWallet() {
  formError.value = ''
  pending.value = true
  try {
    const rental = await $fetch<PublicRental>(`/api/rentals/${props.rentalUuid}/wallet`, {
      method: 'POST',
      headers: authHeaders(),
    })
    toast.add({ title: 'Wallet credit applied', color: 'success' })
    emit('applied', rental)
    await loadWallet()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not use that wallet balance.'
  }
  finally {
    pending.value = false
  }
}

async function removeWallet() {
  formError.value = ''
  pending.value = true
  try {
    const rental = await $fetch<PublicRental>(`/api/rentals/${props.rentalUuid}/wallet`, {
      method: 'DELETE',
      headers: authHeaders(),
    })
    toast.add({ title: 'Wallet credit removed', color: 'success' })
    emit('applied', rental)
    await loadWallet()
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not remove that wallet credit.'
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <section
    v-if="showForm"
    class="storefront-card rounded-2xl p-5"
  >
    <div
      class="flex gap-3"
      :class="centered ? 'flex-col items-center text-center' : 'items-center'"
    >
      <span class="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#f4f6f5] text-[#12201a]">
        <UIcon
          name="i-lucide-wallet"
          class="size-4.5"
        />
      </span>
      <div
        class="min-w-0"
        :class="centered ? '' : 'flex-1'"
      >
        <h2 class="text-sm font-semibold text-[#12201a]">
          Wallet amount
        </h2>
        <p class="text-xs text-[#5b6b64]">
          Use this or a voucher, not both.
        </p>
      </div>
    </div>

    <div
      v-if="applied > 0"
      class="mt-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-left"
      :class="centered ? 'mx-auto max-w-sm' : ''"
    >
      <UIcon
        name="i-lucide-badge-check"
        class="size-5 shrink-0 text-emerald-600"
      />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-semibold tabular-nums text-emerald-900">
          {{ formatMoney(applied) }} applied
        </p>
        <p class="text-xs text-emerald-800">
          Remaining balance {{ formatMoney(wallet?.balance ?? 0) }}
        </p>
      </div>
      <UButton
        v-if="editable"
        color="neutral"
        variant="ghost"
        size="xs"
        class="shrink-0"
        :loading="pending"
        @click="removeWallet"
      >
        Remove
      </UButton>
    </div>

    <p
      v-else-if="blockedByVoucher"
      class="mt-4 text-sm text-[#5b6b64]"
      :class="centered ? 'text-center' : ''"
    >
      Remove the voucher first.
    </p>

    <div
      v-else-if="editable"
      class="mt-4"
      :class="centered ? 'text-center' : ''"
    >
      <p class="text-sm text-[#12201a]">
        Available {{ formatMoney(wallet?.balance ?? 0) }}
      </p>
      <UButton
        class="mt-3"
        color="neutral"
        :loading="pending"
        :disabled="!(wallet?.balance)"
        @click="applyWallet"
      >
        Use wallet balance
      </UButton>
    </div>

    <p
      v-if="formError"
      class="mt-2 flex items-center gap-1.5 text-xs text-red-700"
      :class="centered ? 'justify-center' : ''"
      role="alert"
    >
      <UIcon
        name="i-lucide-circle-alert"
        class="size-3.5 shrink-0"
      />
      {{ formError }}
    </p>
  </section>
</template>
