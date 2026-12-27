<script setup lang="ts">
import type { AdminLandingAdvertiseListResponse, PublicLandingAdvertise } from '~/types/landing-advertise'
import { fieldErrors } from '~/utils/auth-validation'
import { IMAGE_UPLOAD_ACCEPT, IMAGE_UPLOAD_HELP } from '~/utils/image-upload'
import { LANDING_ADVERTISE_IMAGE_LIMIT } from '~/utils/landing-advertise'
import { landingAdvertiseInputSchema } from '~/utils/landing-advertise-validation'

definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

useSiteMeta({
  title: 'Advertise',
  path: '/admin/advertise',
})

const toast = useToast()
const { data, error, pending, refresh } = await useFetch<AdminLandingAdvertiseListResponse>('/api/admin/advertise')
const unavailable = computed(() => error.value?.statusCode === 503)
const ready = computed(() => data.value?.ready ?? false)
const manyReady = computed(() => data.value?.manyReady ?? false)
const linkReady = computed(() => data.value?.linkReady ?? false)
const imagesReady = computed(() => data.value?.imagesReady ?? false)
const items = computed(() => data.value?.items ?? [])
const canAdd = computed(() => manyReady.value || items.value.length === 0)

const form = reactive({
  title: '',
  body: '',
  linkUrl: '',
  sortOrder: 0,
  isActive: true,
})
const editingUuid = ref<string | null>(null)
const errors = ref<Record<string, string>>({})
const formError = ref('')
const saving = ref(false)
const uploading = ref(false)
const imageFiles = ref<File[]>([])
const imageInput = ref<HTMLInputElement | null>(null)
const removeImageConfirmOpen = ref(false)
const pendingRemoveImageUuid = ref<string | null>(null)
const deleteConfirmOpen = ref(false)
const pendingDelete = ref<PublicLandingAdvertise | null>(null)

const editingItem = computed(() => {
  if (!editingUuid.value) {
    return null
  }
  return items.value.find(item => item.uuid === editingUuid.value) || null
})
const editingImages = computed(() => editingItem.value?.images ?? [])
const editingImageUrl = computed(() => editingItem.value?.imageUrl || editingImages.value[0]?.url || null)

function nextSortOrder() {
  return items.value.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 10
}

function resetForm() {
  editingUuid.value = null
  form.title = ''
  form.body = ''
  form.linkUrl = ''
  form.sortOrder = nextSortOrder()
  form.isActive = true
  errors.value = {}
  formError.value = ''
  imageFiles.value = []
  pendingRemoveImageUuid.value = null
  if (imageInput.value) {
    imageInput.value.value = ''
  }
}

watch(items, () => {
  if (!editingUuid.value && !form.title && !form.body) {
    form.sortOrder = nextSortOrder()
  }
}, { immediate: true })

function startEdit(item: PublicLandingAdvertise) {
  editingUuid.value = item.uuid
  form.title = item.title
  form.body = item.body
  form.linkUrl = item.linkUrl || ''
  form.sortOrder = item.sortOrder
  form.isActive = item.isActive
  errors.value = {}
  formError.value = ''
  imageFiles.value = []
  pendingRemoveImageUuid.value = null
  if (imageInput.value) {
    imageInput.value.value = ''
  }
}

function errorMessage(caught: unknown, fallback: string) {
  const payload = typeof caught === 'object' && caught && 'data' in caught
    ? (caught as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

function onImageChange(event: Event) {
  const input = event.target as HTMLInputElement
  const next = input.files ? [...input.files] : []
  imageFiles.value = imagesReady.value ? next : next.slice(0, 1)
}

async function uploadImages(uuid: string) {
  if (!imageFiles.value.length) {
    return
  }
  const body = new FormData()
  for (const file of imageFiles.value) {
    body.append('file', file)
  }
  await $fetch(`/api/admin/advertise/${uuid}/image`, {
    method: 'POST',
    body,
  })
}

async function onSubmit() {
  formError.value = ''
  errors.value = {}
  const parsed = landingAdvertiseInputSchema.safeParse(form)
  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    return
  }

  if (!imagesReady.value && imageFiles.value.length > 1) {
    formError.value = 'Paste supabase/migrations/20261227190000_landing_popup_ads_images.sql before adding more than one image.'
    return
  }
  if (editingImages.value.length + imageFiles.value.length > LANDING_ADVERTISE_IMAGE_LIMIT) {
    formError.value = `Keep up to ${LANDING_ADVERTISE_IMAGE_LIMIT} images on one advertise.`
    return
  }

  const hasContent = Boolean(parsed.data.title || parsed.data.body || imageFiles.value.length || editingImageUrl.value)
  if (parsed.data.isActive && !hasContent) {
    formError.value = 'Add a title, text, or image before showing this advertise.'
    return
  }

  saving.value = true
  try {
    const creating = !editingUuid.value
    const deferActivate = parsed.data.isActive
      && !parsed.data.title
      && !parsed.data.body
      && !editingImageUrl.value
      && imageFiles.value.length > 0
    const saveBody = deferActivate || (creating && !parsed.data.title && !parsed.data.body)
      ? { ...parsed.data, isActive: false }
      : parsed.data

    const saved = editingUuid.value
      ? await $fetch<PublicLandingAdvertise>(`/api/admin/advertise/${editingUuid.value}`, {
          method: 'PATCH',
          body: saveBody,
        })
      : await $fetch<PublicLandingAdvertise>('/api/admin/advertise', {
          method: 'POST',
          body: saveBody,
        })

    if (imageFiles.value.length) {
      uploading.value = true
      await uploadImages(saved.uuid)
    }

    if (parsed.data.isActive && (parsed.data.title || parsed.data.body || imageFiles.value.length || editingImageUrl.value)) {
      await $fetch(`/api/admin/advertise/${saved.uuid}`, {
        method: 'PATCH',
        body: { ...parsed.data, isActive: true },
      })
    }

    toast.add({ title: editingUuid.value ? 'Advertise saved' : 'Advertise added', color: 'success' })
    resetForm()
    await refresh()
  }
  catch (caught) {
    formError.value = errorMessage(caught, 'We could not save that advertise.')
  }
  finally {
    saving.value = false
    uploading.value = false
  }
}

async function toggleActive(item: PublicLandingAdvertise) {
  try {
    await $fetch(`/api/admin/advertise/${item.uuid}`, {
      method: 'PATCH',
      body: {
        title: item.title,
        body: item.body,
        linkUrl: item.linkUrl || '',
        sortOrder: item.sortOrder,
        isActive: !item.isActive,
      },
    })
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not update that advertise.'), color: 'error' })
  }
}

function askRemoveImage(imageUuid?: string | null) {
  pendingRemoveImageUuid.value = imageUuid || editingImages.value[0]?.uuid || null
  removeImageConfirmOpen.value = true
}

async function removeImage() {
  if (!editingUuid.value) {
    return
  }
  uploading.value = true
  try {
    if (imagesReady.value && pendingRemoveImageUuid.value) {
      await $fetch(`/api/admin/advertise/${editingUuid.value}/images/${pendingRemoveImageUuid.value}`, { method: 'DELETE' })
    }
    else {
      await $fetch(`/api/admin/advertise/${editingUuid.value}/image`, { method: 'DELETE' })
    }
    removeImageConfirmOpen.value = false
    pendingRemoveImageUuid.value = null
    toast.add({ title: 'Advertise image removed', color: 'success' })
    await refresh()
  }
  catch (caught) {
    formError.value = errorMessage(caught, 'We could not remove that image.')
  }
  finally {
    uploading.value = false
  }
}

function askDelete(item: PublicLandingAdvertise) {
  pendingDelete.value = item
  deleteConfirmOpen.value = true
}

async function removeAdvertise() {
  if (!pendingDelete.value) {
    return
  }
  try {
    await $fetch(`/api/admin/advertise/${pendingDelete.value.uuid}`, { method: 'DELETE' })
    if (editingUuid.value === pendingDelete.value.uuid) {
      resetForm()
    }
    deleteConfirmOpen.value = false
    pendingDelete.value = null
    toast.add({ title: 'Advertise deleted', color: 'success' })
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not delete that advertise.'), color: 'error' })
  }
}
</script>

<template>
  <div class="space-y-6">
    <AdminPageHeader
      eyebrow="Storefront"
      title="Advertise"
      description="Add as many landing popups as you need. Each ad can keep several photos. Customers see the active ads once per visit. A refresh keeps the popup closed, and a new session shows it again."
    />

    <AdminNotice
      v-if="unavailable"
      title="Advertise is not connected"
      description="Add live Supabase credentials to manage the landing popup."
    />

    <AdminNotice
      v-else-if="data && !ready"
      title="Paste the Advertise SQL to start editing"
      description="Run supabase/migrations/20261227160000_landing_popup_ads.sql in the Supabase SQL editor. Until then, the landing page stays up and the popup stays hidden."
    />

    <AdminNotice
      v-else-if="data && ready && !manyReady"
      title="Paste the many-ads SQL to add more Advertise items"
      description="Run supabase/migrations/20261227170000_landing_popup_ads_many.sql in the Supabase SQL editor. Until then, Advertise can keep only the first ad."
    />

    <AdminNotice
      v-if="!unavailable && data && ready && !linkReady"
      title="Paste the Advertise link SQL to add Read more"
      description="Run supabase/migrations/20261227180000_landing_popup_ads_link.sql in the Supabase SQL editor. Until then, ads can still show without a link."
    />

    <AdminNotice
      v-if="!unavailable && data && ready && !imagesReady"
      title="Paste the Advertise images SQL to add more than one photo"
      description="Run supabase/migrations/20261227190000_landing_popup_ads_images.sql in the Supabase SQL editor. Until then, each advertise can still keep one image."
    />

    <div
      v-if="!unavailable && ready"
      class="grid gap-6 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] xl:items-start"
    >
      <form
        class="rounded-xl border border-stone-200 bg-white p-5"
        method="post"
        @submit.prevent="onSubmit"
      >
        <h3 class="text-sm font-medium text-stone-900">
          {{ editingUuid ? 'Edit advertise' : 'Add advertise' }}
        </h3>
        <AuthAlert
          v-if="formError"
          class="mt-4"
          :description="formError"
        />

        <div class="mt-5 space-y-4">
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Title</span>
            <UInput
              v-model="form.title"
              maxlength="120"
              :disabled="saving || pending || !ready"
            />
            <span
              v-if="errors.title"
              class="mt-1 block text-xs text-red-600"
            >{{ errors.title }}</span>
          </label>

          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Text</span>
            <UTextarea
              v-model="form.body"
              :rows="5"
              maxlength="800"
              :disabled="saving || pending || !ready"
            />
            <span
              v-if="errors.body"
              class="mt-1 block text-xs text-red-600"
            >{{ errors.body }}</span>
          </label>

          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Link</span>
            <UInput
              v-model="form.linkUrl"
              type="url"
              maxlength="500"
              placeholder="https://…"
              :disabled="saving || pending || !ready"
            />
            <span class="mt-1 block text-xs text-stone-500">
              Optional. If you add a link, the popup shows a Read more button.
            </span>
            <span
              v-if="errors.linkUrl"
              class="mt-1 block text-xs text-red-600"
            >{{ errors.linkUrl }}</span>
          </label>

          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Order</span>
            <UInput
              v-model="form.sortOrder"
              type="number"
              min="0"
              step="10"
              :disabled="saving || pending || !ready || (!manyReady && !editingUuid)"
            />
          </label>

          <label class="flex items-center gap-2 text-sm text-stone-700">
            <input
              v-model="form.isActive"
              type="checkbox"
              class="size-4 rounded border-stone-300"
              :disabled="saving || pending || !ready"
            >
            Show this advertise on the landing page
          </label>

          <div>
            <p class="text-sm font-medium text-stone-800">
              Images
            </p>
            <div
              v-if="editingImages.length"
              class="mt-2 grid grid-cols-2 gap-2"
            >
              <figure
                v-for="image in editingImages"
                :key="image.uuid"
                class="overflow-hidden rounded-lg border border-stone-200"
              >
                <img
                  :src="image.url"
                  alt="Advertise image"
                  class="h-28 w-full object-cover"
                >
                <figcaption class="p-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    type="button"
                    :disabled="uploading"
                    @click="askRemoveImage(image.uuid)"
                  >
                    Remove
                  </UButton>
                </figcaption>
              </figure>
            </div>
            <img
              v-else-if="editingImageUrl"
              :src="editingImageUrl"
              alt="Current advertise image"
              class="mt-2 max-h-48 w-full rounded-lg object-cover"
            >
            <input
              ref="imageInput"
              type="file"
              :accept="IMAGE_UPLOAD_ACCEPT"
              :multiple="imagesReady"
              class="mt-3 block w-full text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-stone-800"
              :disabled="saving || uploading || !ready"
              @change="onImageChange"
            >
            <p class="mt-1 text-xs text-stone-500">
              {{ imagesReady
                ? `Add up to ${LANDING_ADVERTISE_IMAGE_LIMIT} photos. ${IMAGE_UPLOAD_HELP}`
                : IMAGE_UPLOAD_HELP }}
            </p>
            <p
              v-if="imageFiles.length"
              class="mt-1 text-xs text-stone-500"
            >
              {{ imageFiles.length === 1 ? '1 new photo selected.' : `${imageFiles.length} new photos selected.` }}
            </p>
            <UButton
              v-if="editingImageUrl && !editingImages.length"
              class="mt-3"
              color="neutral"
              variant="outline"
              type="button"
              :disabled="uploading"
              @click="askRemoveImage()"
            >
              Remove image
            </UButton>
          </div>
        </div>

        <div class="mt-5 flex flex-wrap gap-2">
          <UButton
            type="submit"
            :loading="saving || uploading"
            :disabled="!ready || (!editingUuid && !canAdd)"
          >
            {{ editingUuid ? 'Save advertise' : 'Add advertise' }}
          </UButton>
          <UButton
            v-if="editingUuid"
            color="neutral"
            variant="outline"
            type="button"
            :disabled="saving"
            @click="resetForm"
          >
            Cancel
          </UButton>
        </div>
      </form>

      <div class="rounded-xl border border-stone-200 bg-white">
        <div class="border-b border-stone-200 px-5 py-4">
          <h3 class="text-sm font-medium text-stone-900">
            Landing ads
          </h3>
          <p class="mt-1 text-sm text-stone-600">
            Active ads appear in this order in the landing popup.
          </p>
        </div>
        <div
          v-if="pending"
          class="p-5 text-sm text-stone-600"
        >
          Loading advertise…
        </div>
        <p
          v-else-if="!items.length"
          class="p-5 text-sm text-stone-600"
        >
          No advertise yet. Add the first one on the left.
        </p>
        <ul
          v-else
          class="divide-y divide-stone-100"
        >
          <li
            v-for="item in items"
            :key="item.uuid"
            class="flex flex-col gap-3 p-5 sm:flex-row sm:items-start"
          >
            <div
              v-if="item.imageUrl"
              class="relative h-20 w-28 shrink-0"
            >
              <img
                :src="item.imageUrl"
                :alt="item.title || 'Advertise'"
                class="h-20 w-28 rounded-lg object-cover"
              >
              <span
                v-if="item.images.length > 1"
                class="absolute bottom-1 right-1 rounded bg-[#12201a]/90 px-1.5 py-0.5 text-[10px] font-medium text-white"
              >
                {{ item.images.length }}
              </span>
            </div>
            <div class="min-w-0 flex-1">
              <p class="font-medium text-stone-900">
                {{ item.title || 'Untitled advertise' }}
              </p>
              <p class="mt-1 line-clamp-2 text-sm text-stone-600">
                {{ item.body || 'No text' }}
              </p>
              <p class="mt-2 text-xs text-stone-500">
                Order {{ item.sortOrder }} · {{ item.isActive ? 'Shown' : 'Hidden' }}{{ item.linkUrl ? ' · Read more' : '' }}
              </p>
            </div>
            <div class="flex flex-wrap gap-2">
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                @click="startEdit(item)"
              >
                Edit
              </UButton>
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                @click="toggleActive(item)"
              >
                {{ item.isActive ? 'Hide' : 'Show' }}
              </UButton>
              <UButton
                size="sm"
                color="error"
                variant="ghost"
                @click="askDelete(item)"
              >
                Delete
              </UButton>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <AdminConfirmModal
      v-model:open="removeImageConfirmOpen"
      title="Remove advertise image"
      description="The advertise can still show the remaining photos, title, and text after this image is removed."
      confirm-label="Remove image"
      :loading="uploading"
      @confirm="removeImage"
    />

    <AdminConfirmModal
      v-model:open="deleteConfirmOpen"
      title="Delete advertise"
      description="This removes the advertise from the landing popup."
      confirm-label="Delete"
      @confirm="removeAdvertise"
    />
  </div>
</template>
