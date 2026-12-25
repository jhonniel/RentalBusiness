<script setup lang="ts">
import type { OwnedVoucher } from '~/types/voucher'
import { formatBusinessDate } from '~/utils/datetime'

defineProps<{
  items: OwnedVoucher[]
}>()

const toast = useToast()
const { formatMoney } = useCurrency()

const SOURCE_LABELS: Record<OwnedVoucher['source'], string> = {
  feedback: 'Thank-you voucher for your feedback',
  giveaway: 'Giveaway prize',
  referral: 'Referral reward',
  other: 'Voucher',
}

const STATE_LABELS: Record<OwnedVoucher['state'], string> = {
  available: 'Ready to use',
  used: 'Used',
  expired: 'Expired',
}

async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code)
    toast.add({ title: 'Voucher code copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Select the code and copy it.', color: 'error' })
  }
}
</script>

<template>
  <ul class="grid gap-3 sm:grid-cols-2">
    <li
      v-for="voucher in items"
      :key="voucher.uuid"
      class="flex min-w-0 items-center gap-3 rounded-xl border-2 border-dashed p-4"
      :class="voucher.state === 'available' ? 'border-emerald-300 bg-emerald-50/60' : 'border-[#12201a]/10 bg-[#f4f6f5]'"
    >
      <div class="min-w-0 flex-1">
        <p class="text-xs text-[#5c6a64]">
          {{ SOURCE_LABELS[voucher.source] }}
        </p>
        <p
          class="mt-1 break-all font-mono text-lg font-bold tracking-[0.12em]"
          :class="voucher.state === 'available' ? 'select-all text-[#12201a]' : 'text-[#5c6a64] line-through'"
        >
          {{ voucher.code }}
        </p>
        <p class="mt-1 text-sm text-[#3b4a44]">
          {{ voucher.label }}<template v-if="voucher.minSubtotal > 0">
            · rentals of {{ formatMoney(voucher.minSubtotal) }} or more
          </template>
        </p>
        <p class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5c6a64]">
          <span
            class="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
            :class="voucher.state === 'available' ? 'bg-emerald-100 text-emerald-800' : 'bg-[#12201a]/8 text-[#5c6a64]'"
          >
            <UIcon
              :name="voucher.state === 'available' ? 'i-lucide-ticket-check' : 'i-lucide-ticket-x'"
              class="size-3"
            />
            {{ STATE_LABELS[voucher.state] }}
          </span>
          <span v-if="voucher.endsOn">Valid until {{ formatBusinessDate(voucher.endsOn) }}</span>
        </p>
      </div>
      <UButton
        v-if="voucher.state === 'available'"
        color="neutral"
        variant="outline"
        icon="i-lucide-copy"
        size="lg"
        class="size-11 shrink-0 justify-center"
        :aria-label="`Copy voucher code ${voucher.code}`"
        @click="copyCode(voucher.code)"
      />
    </li>
  </ul>
</template>
