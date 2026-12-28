<script setup lang="ts">
import type { AdminDeviceLookupAdListResponse, PublicDeviceLookupAd } from '~/types/device-lookup-ad'
import type { PromoQrTheme } from '~/types/promo-qr'
import { IMAGE_UPLOAD_ACCEPT, IMAGE_UPLOAD_HELP } from '~/utils/image-upload'
import { deviceLookupAdInputSchema } from '~/utils/device-lookup-ad-validation'
import {
  DEFAULT_DEVICE_LOOKUP_ACCENT,
  DEFAULT_DEVICE_LOOKUP_THEME,
} from '~/utils/device-lookup-page'
import { deviceLookupPageAppearanceSchema } from '~/utils/device-lookup-page-validation'
import { PROMO_QR_THEMES, promoQrPalette } from '~/utils/promo-qr'

const toast = useToast()
const { data, pending, refresh } = useFetch<AdminDeviceLookupAdListResponse>('/api/admin/device-lookup-ads', {
  lazy: true,
})
const ready = computed(() => data.value?.ready ?? false)
const ads = computed(() => data.value?.items ?? [])

const styleForm = reactive({
  theme: DEFAULT_DEVICE_LOOKUP_THEME as PromoQrTheme,
  accentColor: DEFAULT_DEVICE_LOOKUP_ACCENT,
})
const styleError = ref('')
const savingStyle = ref(false)
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/

watch(data, (value) => {
  if (!value) {
    return
  }
  styleForm.theme = value.theme || DEFAULT_DEVICE_LOOKUP_THEME
  styleForm.accentColor = value.accentColor || DEFAULT_DEVICE_LOOKUP_ACCENT
}, { immediate: true })

function themeSwatch(theme: string) {
  const palette = promoQrPalette(theme as PromoQrTheme, styleForm.accentColor)
  return {
    page: palette.pageBackground,
    card: palette.cardBackground === 'transparent' ? '#ffffff' : palette.cardBackground,
    text: palette.text,
    button: palette.buttonBackground,
  }
}

async function saveStyle() {
  styleError.value = ''
  const accent = HEX_COLOR_RE.test(styleForm.accentColor.trim())
    ? styleForm.accentColor.trim()
    : DEFAULT_DEVICE_LOOKUP_ACCENT
  const parsed = deviceLookupPageAppearanceSchema.safeParse({
    theme: styleForm.theme,
    accentColor: accent,
  })
  if (!parsed.success) {
    styleError.value = parsed.error.issues[0]?.message || 'Check the page style.'
    return
  }
  savingStyle.value = true
  try {
    await $fetch('/api/admin/device-lookup-ads/appearance', {
      method: 'PATCH',
      body: parsed.data,
    })
    toast.add({ title: 'Device lookup style saved', color: 'success' })
    await refresh()
  }
  catch (caught) {
    styleError.value = errorMessage(caught, 'We could not save that style.')
  }
  finally {
    savingStyle.value = false
  }
}

const editingAdUuid = ref<string | null>(null)
const adFormError = ref('')
const savingAd = ref(false)
const busyAdUuid = ref<string | null>(null)
const adImageFile = ref<File | null>(null)
const adImageInput = ref<HTMLInputElement | null>(null)
const removeAdImageConfirmOpen = ref(false)
const deleteAdConfirmOpen = ref(false)
const pendingDeleteAd = ref<PublicDeviceLookupAd | null>(null)

const adForm = reactive({
  title: '',
  subtitle: '',
  linkUrl: '',
  sortOrder: 10,
  isActive: true,
})

const editingAdImageUrl = computed(() => {
  if (!editingAdUuid.value) {
    return null
  }
  return ads.value.find(ad => ad.uuid === editingAdUuid.value)?.imageUrl || null
})

function errorMessage(error: unknown, fallback: string) {
  const payload = typeof error === 'object' && error && 'data' in error
    ? (error as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

function nextAdSortOrder() {
  const max = ads.value.reduce((top, ad) => Math.max(top, ad.sortOrder), 0)
  return max + 10
}

function resetAdForm() {
  editingAdUuid.value = null
  adForm.title = ''
  adForm.subtitle = ''
  adForm.linkUrl = ''
  adForm.sortOrder = nextAdSortOrder()
  adForm.isActive = true
  adFormError.value = ''
  adImageFile.value = null
  if (adImageInput.value) {
    adImageInput.value.value = ''
  }
}

watch(ready, (value) => {
  if (value && !editingAdUuid.value) {
    adForm.sortOrder = nextAdSortOrder()
  }
}, { immediate: true })

function startEditAd(ad: PublicDeviceLookupAd) {
  editingAdUuid.value = ad.uuid
  adForm.title = ad.title
  adForm.subtitle = ad.subtitle || ''
  adForm.linkUrl = ad.linkUrl || ''
  adForm.sortOrder = ad.sortOrder
  adForm.isActive = ad.isActive
  adFormError.value = ''
  adImageFile.value = null
  if (adImageInput.value) {
    adImageInput.value.value = ''
  }
}

function onAdImageChange(event: Event) {
  const input = event.target as HTMLInputElement
  adImageFile.value = input.files?.[0] || null
}

function adPayload(ad: PublicDeviceLookupAd, changes: Partial<{
  title: string
  subtitle: string | null
  linkUrl: string | null
  sortOrder: number
  isActive: boolean
}>) {
  return {
    title: changes.title ?? ad.title,
    subtitle: changes.subtitle !== undefined ? changes.subtitle : ad.subtitle,
    linkUrl: changes.linkUrl !== undefined ? changes.linkUrl : ad.linkUrl,
    sortOrder: changes.sortOrder ?? ad.sortOrder,
    isActive: changes.isActive ?? ad.isActive,
  }
}

function patchAd(ad: PublicDeviceLookupAd, changes: Parameters<typeof adPayload>[1]) {
  return $fetch<PublicDeviceLookupAd>(`/api/admin/device-lookup-ads/${ad.uuid}`, {
    method: 'PATCH',
    body: adPayload(ad, changes),
  })
}

async function uploadAdImage(uuid: string) {
  if (!adImageFile.value) {
    return
  }
  const body = new FormData()
  body.append('file', adImageFile.value)
  await $fetch(`/api/admin/device-lookup-ads/${uuid}/image`, {
    method: 'POST',
    body,
  })
}

async function onAdSubmit() {
  adFormError.value = ''
  const parsed = deviceLookupAdInputSchema.safeParse({
    title: adForm.title,
    subtitle: adForm.subtitle || null,
    linkUrl: adForm.linkUrl || null,
    sortOrder: adForm.sortOrder,
    isActive: adForm.isActive,
  })
  if (!parsed.success) {
    adFormError.value = parsed.error.issues[0]?.message || 'Check the promotion.'
    return
  }

  const existingImage = Boolean(editingAdImageUrl.value)
  const hasTitle = Boolean(parsed.data.title.trim())
  if (parsed.data.isActive && !hasTitle && !existingImage && !adImageFile.value) {
    adFormError.value = 'Add a title or upload a promo image before showing this promotion.'
    return
  }

  savingAd.value = true
  try {
    const creating = !editingAdUuid.value
    const deferActivate = parsed.data.isActive
      && !hasTitle
      && !existingImage
      && Boolean(adImageFile.value)
    const saveBody = deferActivate || (creating && !hasTitle)
      ? { ...parsed.data, isActive: false }
      : parsed.data

    const saved = editingAdUuid.value
      ? await $fetch<PublicDeviceLookupAd>(`/api/admin/device-lookup-ads/${editingAdUuid.value}`, { method: 'PATCH', body: saveBody })
      : await $fetch<PublicDeviceLookupAd>('/api/admin/device-lookup-ads', { method: 'POST', body: saveBody })
    if (adImageFile.value) {
      await uploadAdImage(saved.uuid)
    }
    if (parsed.data.isActive && (hasTitle || existingImage || adImageFile.value)) {
      await $fetch(`/api/admin/device-lookup-ads/${saved.uuid}`, {
        method: 'PATCH',
        body: { ...parsed.data, isActive: true },
      })
    }
    toast.add({ title: editingAdUuid.value ? 'Promotion updated' : 'Promotion added', color: 'success' })
    await refresh()
    resetAdForm()
  }
  catch (caught) {
    adFormError.value = errorMessage(caught, 'We could not save that promotion.')
  }
  finally {
    savingAd.value = false
  }
}

function askRemoveAdImage() {
  if (!editingAdUuid.value) {
    return
  }
  removeAdImageConfirmOpen.value = true
}

async function removeAdImage() {
  if (!editingAdUuid.value) {
    return
  }
  adFormError.value = ''
  busyAdUuid.value = editingAdUuid.value
  try {
    await $fetch(`/api/admin/device-lookup-ads/${editingAdUuid.value}/image`, { method: 'DELETE' })
    toast.add({ title: 'Promo image removed', color: 'success' })
    adImageFile.value = null
    if (adImageInput.value) {
      adImageInput.value.value = ''
    }
    removeAdImageConfirmOpen.value = false
    await refresh()
  }
  catch (caught) {
    adFormError.value = errorMessage(caught, 'We could not remove that image.')
  }
  finally {
    busyAdUuid.value = null
  }
}

async function toggleAdActive(ad: PublicDeviceLookupAd) {
  busyAdUuid.value = ad.uuid
  try {
    await patchAd(ad, { isActive: !ad.isActive })
    toast.add({ title: ad.isActive ? 'Promotion hidden' : 'Promotion shown', color: 'success' })
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not update that promotion.'), color: 'error' })
  }
  finally {
    busyAdUuid.value = null
  }
}

async function moveAd(index: number, direction: -1 | 1) {
  const current = ads.value[index]
  const swap = ads.value[index + direction]
  if (!current || !swap) {
    return
  }
  busyAdUuid.value = current.uuid
  try {
    await Promise.all([
      patchAd(current, { sortOrder: swap.sortOrder }),
      patchAd(swap, { sortOrder: current.sortOrder }),
    ])
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not reorder those promotions.'), color: 'error' })
  }
  finally {
    busyAdUuid.value = null
  }
}

function askDeleteAd(ad: PublicDeviceLookupAd) {
  pendingDeleteAd.value = ad
  deleteAdConfirmOpen.value = true
}

async function deleteAd() {
  const ad = pendingDeleteAd.value
  if (!ad) {
    return
  }
  busyAdUuid.value = ad.uuid
  try {
    await $fetch(`/api/admin/device-lookup-ads/${ad.uuid}`, { method: 'DELETE' })
    toast.add({ title: 'Promotion removed', color: 'success' })
    if (editingAdUuid.value === ad.uuid) {
      resetAdForm()
    }
    deleteAdConfirmOpen.value = false
    pendingDeleteAd.value = null
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not remove that promotion.'), color: 'error' })
  }
  finally {
    busyAdUuid.value = null
  }
}
</script>

<template>
  <div class="space-y-4 print:hidden">
    <AdminNotice
      v-if="data && !ready"
      title="Paste the Device lookup ads SQL to start promotions"
      description="Run supabase/migrations/20261201120000_device_lookup_ads.sql in the Supabase SQL editor, then refresh this page."
    />

    <form
      class="rounded-xl border border-stone-200 bg-stone-50/80 p-4"
      method="post"
      @submit.prevent="saveStyle"
    >
      <h4 class="text-sm font-medium text-stone-900">
        Page style
      </h4>
      <p class="mt-1 text-xs text-stone-500">
        Same looks as Promotion QR codes. Visitors see this style on the Device lookup page when they scan the Main device QR.
      </p>
      <AuthAlert
        v-if="styleError"
        class="mt-3"
        :description="styleError"
      />
      <div class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        <button
          v-for="option in PROMO_QR_THEMES"
          :key="option.key"
          type="button"
          class="rounded-lg border bg-white p-2 text-left transition"
          :class="styleForm.theme === option.key
            ? 'border-[#12201a] ring-1 ring-[#12201a]'
            : 'border-stone-200 hover:border-stone-300'"
          :aria-pressed="styleForm.theme === option.key"
          :disabled="savingStyle"
          @click="styleForm.theme = option.key"
        >
          <span
            class="flex h-12 items-center justify-center rounded-md border border-stone-200"
            :style="{ background: themeSwatch(option.key).page }"
            aria-hidden="true"
          >
            <span
              class="flex h-8 w-16 flex-col items-center justify-center gap-1 rounded"
              :style="{ background: themeSwatch(option.key).card }"
            >
              <span
                class="h-1 w-9 rounded-full"
                :style="{ background: themeSwatch(option.key).text }"
              />
              <span
                class="h-1.5 w-7 rounded-full"
                :style="{ background: themeSwatch(option.key).button }"
              />
            </span>
          </span>
          <span class="mt-2 block text-sm font-medium text-stone-900">{{ option.label }}</span>
          <span class="block text-xs text-stone-500">{{ option.hint }}</span>
        </button>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-3">
        <span class="text-sm text-stone-700">Color</span>
        <input
          v-model="styleForm.accentColor"
          type="color"
          class="h-10 w-12 cursor-pointer rounded border border-stone-200 bg-white p-1"
          aria-label="Device lookup accent color"
          :disabled="savingStyle"
        >
        <UInput
          v-model="styleForm.accentColor"
          class="w-28 font-mono text-xs"
          maxlength="7"
          aria-label="Device lookup accent color as a hex code"
          :disabled="savingStyle"
        />
        <UButton
          type="submit"
          size="sm"
          :loading="savingStyle"
        >
          Save style
        </UButton>
      </div>
    </form>

    <form
      class="rounded-xl border border-stone-200 bg-stone-50/80 p-4"
      method="post"
      @submit.prevent="onAdSubmit"
    >
      <h4 class="text-sm font-medium text-stone-900">
        {{ editingAdUuid ? 'Edit promotion' : 'Add promotion' }}
      </h4>
      <p class="mt-1 text-xs text-stone-500">
        These slides rotate under the booking code form on Device lookup.
      </p>
      <AuthAlert
        v-if="adFormError"
        class="mt-3"
        :description="adFormError"
      />
      <div class="mt-4 grid gap-4">
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Title</span>
          <UInput
            v-model="adForm.title"
            maxlength="120"
            :disabled="savingAd || !ready"
          />
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Subtitle</span>
          <UInput
            v-model="adForm.subtitle"
            maxlength="240"
            :disabled="savingAd || !ready"
          />
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Optional link</span>
          <UInput
            v-model="adForm.linkUrl"
            type="url"
            maxlength="500"
            placeholder="https://…"
            :disabled="savingAd || !ready"
          />
        </label>
        <div>
          <span class="mb-1.5 block text-sm text-stone-700">Promo image</span>
          <input
            ref="adImageInput"
            type="file"
            class="block w-full text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-stone-800 hover:file:bg-stone-200"
            :accept="IMAGE_UPLOAD_ACCEPT"
            :disabled="savingAd || !ready"
            @change="onAdImageChange"
          >
          <p class="mt-1.5 text-xs text-stone-500">
            {{ IMAGE_UPLOAD_HELP }}
          </p>
          <div
            v-if="editingAdImageUrl"
            class="mt-3 overflow-hidden rounded-lg border border-stone-200"
          >
            <img
              :src="editingAdImageUrl"
              alt="Current promo"
              class="max-h-40 w-full object-cover"
            >
            <div class="border-t border-stone-100 px-3 py-2">
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                type="button"
                :loading="busyAdUuid === editingAdUuid"
                :disabled="savingAd"
                @click="askRemoveAdImage"
              >
                Remove image
              </UButton>
            </div>
          </div>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Order</span>
            <UInput
              v-model="adForm.sortOrder"
              type="number"
              min="0"
              step="10"
              :disabled="savingAd || !ready"
            />
          </label>
          <div class="flex items-end pb-2 text-sm">
            <USwitch
              v-model="adForm.isActive"
              label="Show on Device lookup"
              :disabled="savingAd || !ready"
            />
          </div>
        </div>
      </div>
      <div class="mt-5 flex flex-wrap gap-2">
        <UButton
          type="submit"
          :loading="savingAd"
          :disabled="!ready"
        >
          {{ editingAdUuid ? 'Save promotion' : 'Add promotion' }}
        </UButton>
        <UButton
          v-if="editingAdUuid"
          color="neutral"
          variant="outline"
          type="button"
          :disabled="savingAd"
          @click="resetAdForm"
        >
          Cancel
        </UButton>
      </div>
    </form>

    <section class="rounded-xl border border-stone-200 bg-white">
      <div class="border-b border-stone-100 px-5 py-4">
        <h4 class="text-sm font-medium text-stone-900">
          Promotions
        </h4>
        <p class="mt-1 text-xs text-stone-500">
          Active slides rotate under the unlock form on the public Device lookup page.
        </p>
      </div>
      <USkeleton
        v-if="pending && !data"
        class="m-5 h-24 w-auto"
      />
      <ul
        v-else-if="ads.length"
        class="divide-y divide-stone-100"
      >
        <li
          v-for="(ad, index) in ads"
          :key="ad.uuid"
          class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between"
        >
          <div class="flex min-w-0 gap-3">
            <div class="h-16 w-20 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-stone-50">
              <img
                v-if="ad.imageUrl"
                :src="ad.imageUrl"
                alt=""
                class="h-full w-full object-cover"
              >
              <div
                v-else
                class="flex h-full items-center justify-center text-[10px] uppercase tracking-wide text-stone-400"
              >
                No image
              </div>
            </div>
            <div class="min-w-0">
              <p class="font-medium text-stone-900">
                {{ ad.title || 'Untitled promotion' }}
                <span
                  v-if="!ad.isActive"
                  class="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-normal text-stone-500"
                >Hidden</span>
              </p>
              <p
                v-if="ad.subtitle"
                class="mt-0.5 truncate text-sm text-stone-500"
              >
                {{ ad.subtitle }}
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-up"
              :disabled="busyAdUuid === ad.uuid || index === 0 || !ready"
              @click="moveAd(index, -1)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-arrow-down"
              :disabled="busyAdUuid === ad.uuid || index === ads.length - 1 || !ready"
              @click="moveAd(index, 1)"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="busyAdUuid === ad.uuid || !ready"
              @click="startEditAd(ad)"
            >
              Edit
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="busyAdUuid === ad.uuid || !ready"
              @click="toggleAdActive(ad)"
            >
              {{ ad.isActive ? 'Hide' : 'Show' }}
            </UButton>
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              :disabled="busyAdUuid === ad.uuid || !ready"
              @click="askDeleteAd(ad)"
            >
              Delete
            </UButton>
          </div>
        </li>
      </ul>
      <p
        v-else
        class="px-5 py-8 text-center text-sm text-stone-500"
      >
        No promotions yet. Add one above to advertise features or announcements.
      </p>
    </section>

    <AdminConfirmModal
      v-model:open="removeAdImageConfirmOpen"
      title="Remove this promo image?"
      description="The promotion stays, but the image is deleted from storage."
      confirm-label="Remove"
      :loading="Boolean(busyAdUuid)"
      @confirm="removeAdImage"
    />
    <AdminConfirmModal
      v-model:open="deleteAdConfirmOpen"
      title="Delete this promotion?"
      description="This removes the slide and its image from Device lookup."
      confirm-label="Delete"
      :loading="Boolean(busyAdUuid)"
      @confirm="deleteAd"
    />
  </div>
</template>
