<script setup lang="ts">
import type { WifiNetwork } from '~/utils/wifi'
import { modalContentFit } from '~/utils/modal-ui'
import { qrSvg } from '~/utils/qr'
import { wifiQrPayload } from '~/utils/wifi'

/**
 * "Join our Wi-Fi" on a promotion page.
 * A web page cannot connect a phone to Wi-Fi, so this shows what the visitor needs:
 * the network name, the password with a Copy button, and a Wi-Fi QR code for a second device.
 */
const props = withDefaults(defineProps<{
  wifi: WifiNetwork
  /** Colors and corner shape of the button, from the promotion's style. */
  buttonStyle?: Record<string, string | undefined>
  /** Admin live preview: the button is shown but does not open anything. */
  preview?: boolean
}>(), {
  buttonStyle: () => ({}),
  preview: false,
})

const COPIED_MS = 4000

const open = ref(false)
const copied = ref<'ssid' | 'password' | null>(null)
const copyFailed = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null

const needsPassword = computed(() => Boolean(props.wifi.password))

// Built only once the popup is open. An image, so a phone can also save it or share it.
const qrImage = computed(() => open.value
  ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(wifiQrPayload(props.wifi)))}`
  : '')

const copiedMessage = computed(() => {
  if (copyFailed.value) {
    return needsPassword.value
      ? 'Could not copy. Press and hold the password to copy it.'
      : 'Could not copy. Press and hold the Wi-Fi name to copy it.'
  }
  if (copied.value === 'password') {
    return `Password copied. Open your Wi-Fi settings, choose ${props.wifi.ssid}, and paste it.`
  }
  if (copied.value === 'ssid') {
    return 'Wi-Fi name copied.'
  }
  return ''
})

async function copy(kind: 'ssid' | 'password') {
  const text = kind === 'password' ? props.wifi.password : props.wifi.ssid
  if (!text || !import.meta.client) {
    return
  }
  if (copiedTimer) {
    clearTimeout(copiedTimer)
  }
  try {
    await navigator.clipboard.writeText(text)
    copied.value = kind
    copyFailed.value = false
  }
  catch {
    copied.value = null
    copyFailed.value = true
  }
  copiedTimer = setTimeout(() => {
    copied.value = null
    copyFailed.value = false
  }, COPIED_MS)
}

watch(open, (value) => {
  if (!value) {
    copied.value = null
    copyFailed.value = false
  }
})

onBeforeUnmount(() => {
  if (copiedTimer) {
    clearTimeout(copiedTimer)
  }
})
</script>

<template>
  <div class="w-full">
    <span
      v-if="preview"
      class="inline-flex min-h-12 w-full items-center justify-center gap-2 border px-5 py-3 text-center text-sm font-semibold"
      :style="buttonStyle"
    >
      <UIcon
        name="i-lucide-wifi"
        class="size-4 shrink-0"
      />
      Join our Wi-Fi
    </span>
    <button
      v-else
      type="button"
      class="inline-flex min-h-12 w-full items-center justify-center gap-2 border px-5 py-3 text-center text-sm font-semibold transition hover:opacity-80"
      :style="buttonStyle"
      @click="open = true"
    >
      <UIcon
        name="i-lucide-wifi"
        class="size-4 shrink-0"
      />
      Join our Wi-Fi
    </button>

    <UModal
      v-if="!preview"
      v-model:open="open"
      title="Join our Wi-Fi"
      :description="needsPassword
        ? 'Copy the password, then choose the network in your Wi-Fi settings.'
        : 'This Wi-Fi has no password. Choose the network in your Wi-Fi settings.'"
      :fullscreen="false"
      :ui="{ content: modalContentFit('max-w-sm'), header: 'shrink-0 pr-12', body: 'overflow-x-hidden' }"
    >
      <template #body>
        <div class="text-left text-stone-800">
          <dl class="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-stone-50">
            <div class="flex items-center gap-3 px-4 py-3">
              <div class="min-w-0 flex-1">
                <dt class="text-[10px] font-semibold uppercase tracking-[0.2em] text-stone-500">
                  Wi-Fi name
                </dt>
                <dd class="mt-1 select-all break-words text-base font-semibold text-[#12201a]">
                  {{ wifi.ssid }}
                </dd>
              </div>
              <UButton
                color="neutral"
                variant="ghost"
                size="sm"
                :icon="copied === 'ssid' ? 'i-lucide-check' : 'i-lucide-copy'"
                aria-label="Copy the Wi-Fi name"
                @click="copy('ssid')"
              />
            </div>
            <div class="px-4 py-3">
              <dt class="text-[10px] font-semibold uppercase tracking-[0.2em] text-stone-500">
                Password
              </dt>
              <dd
                v-if="needsPassword"
                class="mt-1 select-all break-all font-mono text-lg font-bold tracking-wide text-[#12201a]"
              >
                {{ wifi.password }}
              </dd>
              <dd
                v-else
                class="mt-1 text-sm text-stone-600"
              >
                No password needed
              </dd>
            </div>
          </dl>

          <UButton
            v-if="needsPassword"
            color="neutral"
            size="lg"
            class="mt-4 min-h-11 w-full justify-center rounded-full"
            :icon="copied === 'password' ? 'i-lucide-check' : 'i-lucide-copy'"
            @click="copy('password')"
          >
            {{ copied === 'password' ? 'Password copied' : 'Copy password' }}
          </UButton>
          <p
            class="mt-2 min-h-5 text-center text-xs leading-5 text-stone-600"
            role="status"
          >
            {{ copiedMessage }}
          </p>

          <ol class="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-5 text-stone-700">
            <li v-if="needsPassword">
              Tap <span class="font-medium">Copy password</span>.
            </li>
            <li>Open <span class="font-medium">Wi-Fi</span> in your phone's settings.</li>
            <li>
              Choose <span class="break-words font-medium">{{ wifi.ssid }}</span>{{ needsPassword ? ' and paste the password.' : '.' }}
            </li>
          </ol>

          <div class="mt-5 flex items-center gap-4 rounded-xl border border-stone-200 p-3">
            <img
              v-if="qrImage"
              :src="qrImage"
              :alt="`Wi-Fi QR code for ${wifi.ssid}`"
              class="size-28 shrink-0 rounded-md"
              width="112"
              height="112"
            >
            <p class="text-xs leading-5 text-stone-600">
              <span class="block text-sm font-medium text-stone-800">Joining with another device?</span>
              Point its camera at this code and tap the Wi-Fi notice that shows up.
            </p>
          </div>

          <UButton
            color="neutral"
            variant="ghost"
            class="mt-4 w-full justify-center"
            @click="open = false"
          >
            Done
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
