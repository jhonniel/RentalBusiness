<script setup lang="ts">
import type { AdminSystemUser } from '~/types/notification'
import type { AdminPromoQr, AdminPromoQrListResponse, PublicPromoQr } from '~/types/promo-qr'
import type { PublicSocialLink } from '~/types/social-link'
import { IMAGE_UPLOAD_ACCEPT, IMAGE_UPLOAD_HELP } from '~/utils/image-upload'
import { personDisplayName } from '~/utils/person'
import { qrSvg } from '~/utils/qr'
import {
  DEFAULT_PROMO_QR_ACCENT,
  PROMO_QR_BUTTON_SHAPES,
  PROMO_QR_GIVEAWAY_MAX_VOUCHERS,
  PROMO_QR_MAX_HIGHLIGHTS,
  PROMO_QR_TEXT_ALIGNS,
  PROMO_QR_THEMES,
  parsePromoQrHighlights,
  promoQrChanceTotal,
  promoQrPalette,
  splitPromoQrChancesEvenly,
} from '~/utils/promo-qr'
import { promoQrInputSchema } from '~/utils/promo-qr-validation'
import { DEFAULT_SOCIAL_BUTTON_COLOR } from '~/utils/social-link'
import { WIFI_PASSWORD_MAX_LENGTH, WIFI_SECURITIES, WIFI_SSID_MAX_BYTES, readWifiNetwork } from '~/utils/wifi'

const props = withDefaults(defineProps<{
  /** Social Media buttons currently shown, for the live preview. */
  socialLinks?: PublicSocialLink[]
  socialButtonColor?: string
}>(), {
  socialLinks: () => [],
  socialButtonColor: DEFAULT_SOCIAL_BUTTON_COLOR,
})

const PRINT_BODY_CLASS = 'promo-qr-printing'
const LOGO_URL = '/logo.png?v=12'
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/

const toast = useToast()
// Lazy so Social Media paints right away; this section fills in when the list arrives.
const { data, pending, refresh } = useLazyFetch<AdminPromoQrListResponse>('/api/admin/promo-qrs')
const { data: commissioners } = useLazyFetch<AdminSystemUser[]>('/api/admin/commissioners')
const ready = computed(() => data.value?.ready ?? false)
const scratchReady = computed(() => data.value?.scratchReady ?? false)
const giveawayReady = computed(() => data.value?.giveawayReady ?? false)
const statsReady = computed(() => data.value?.statsReady ?? false)
const wifiReady = computed(() => data.value?.wifiReady ?? false)
const voucherLogoReady = computed(() => data.value?.voucherLogoReady ?? false)
const commissionerReady = computed(() => data.value?.commissionerReady ?? false)
const items = computed(() => data.value?.items ?? [])
// The server decides which vouchers a promotion may use: feedback vouchers and personal codes are not in this list.
const vouchers = computed(() => data.value?.vouchers ?? [])
const activeCount = computed(() => items.value.filter(item => item.isActive).length)
const commissionerOptions = computed(() => commissioners.value ?? [])

/** One voucher in the random giveaway form. `chance` is empty while the admin has not typed it. */
interface GiveawayFormRow {
  key: number
  voucherUuid: string
  chance: number | string
}

let giveawayRowSeed = 0
function newGiveawayRow(voucherUuid = '', chance: number | string = ''): GiveawayFormRow {
  giveawayRowSeed += 1
  return { key: giveawayRowSeed, voucherUuid, chance }
}

const form = reactive({
  name: '',
  badge: '',
  voucherLabel: '',
  headline: '',
  message: '',
  highlightsText: '',
  buttonLabel: '',
  buttonUrl: '',
  voucherUuid: '',
  scratchVoucher: false,
  giveawayOn: false,
  giveawayRows: [] as GiveawayFormRow[],
  followFirst: false,
  requiredLinkUuids: [] as string[],
  theme: 'clean',
  accentColor: DEFAULT_PROMO_QR_ACCENT,
  textAlign: 'center',
  buttonShape: 'pill',
  showSocialLinks: false,
  wifiOn: false,
  wifiSsid: '',
  wifiSecurity: 'wpa',
  wifiPassword: '',
  commissionerUuid: '',
})
const editingUuid = ref<string | null>(null)
const formError = ref('')
const saving = ref(false)
const busyUuid = ref<string | null>(null)
const imageFile = ref<File | null>(null)
const imageInput = ref<HTMLInputElement | null>(null)
const imagePreviewUrl = ref<string | null>(null)
const voucherLogoFile = ref<File | null>(null)
const voucherLogoInput = ref<HTMLInputElement | null>(null)
const voucherLogoPreviewUrl = ref<string | null>(null)
const removeImageConfirmOpen = ref(false)
const removeVoucherLogoConfirmOpen = ref(false)
const disableConfirmOpen = ref(false)
const pendingDisable = ref<AdminPromoQr | null>(null)
const printItem = ref<AdminPromoQr | null>(null)
const formSection = ref<HTMLElement | null>(null)

const editingItem = computed(() => items.value.find(item => item.uuid === editingUuid.value) ?? null)
const editingImageUrl = computed(() => editingItem.value?.imageUrl ?? null)
const editingVoucherLogoUrl = computed(() => editingItem.value?.voucherLogoUrl ?? null)

const voucherOptions = computed(() => {
  const options = vouchers.value.map(voucher => ({
    label: `${voucher.code} · ${voucher.name}`,
    value: voucher.uuid,
  }))
  // A promotion can still point at a voucher that can no longer be chosen; show it while editing.
  const current = editingItem.value?.voucher
  if (current && !options.some(option => option.value === current.uuid)) {
    options.push({ label: `${current.code} · ${current.name} (no longer available)`, value: current.uuid })
  }
  return [{ label: 'No voucher', value: '' }, ...options]
})

// Giveaway vouchers: the ones that can be chosen, plus any already in this promotion that no longer can.
const giveawayVoucherChoices = computed(() => {
  const options = vouchers.value.map(voucher => ({
    label: `${voucher.code} · ${voucher.name}`,
    value: voucher.uuid,
  }))
  for (const entry of editingItem.value?.giveaway?.vouchers ?? []) {
    if (!options.some(option => option.value === entry.voucherUuid)) {
      options.push({
        label: entry.code ? `${entry.code} · ${entry.name} (no longer available)` : 'Voucher no longer exists',
        value: entry.voucherUuid,
      })
    }
  }
  return options
})

/** A voucher can be in the giveaway once, so each row leaves out what the other rows picked. */
function giveawayRowOptions(row: GiveawayFormRow) {
  const taken = new Set(form.giveawayRows.filter(other => other.key !== row.key).map(other => other.voucherUuid))
  return giveawayVoucherChoices.value.filter(option => !taken.has(option.value))
}

const chanceTotal = computed(() => promoQrChanceTotal(
  form.giveawayRows.map(row => ({ chancePercent: Number(row.chance) || 0 })),
))
const canAddGiveawayRow = computed(() =>
  form.giveawayRows.length < Math.min(PROMO_QR_GIVEAWAY_MAX_VOUCHERS, giveawayVoucherChoices.value.length),
)

function addGiveawayRow() {
  if (canAddGiveawayRow.value) {
    form.giveawayRows.push(newGiveawayRow())
  }
}

function removeGiveawayRow(key: number) {
  form.giveawayRows = form.giveawayRows.filter(row => row.key !== key)
}

function splitChancesEvenly() {
  const shares = splitPromoQrChancesEvenly(form.giveawayRows.length)
  form.giveawayRows.forEach((row, index) => {
    row.chance = shares[index] ?? ''
  })
}

// Turning the giveaway on starts with the voucher already chosen, at 100%.
watch(() => form.giveawayOn, (on) => {
  if (on && !form.giveawayRows.length) {
    form.giveawayRows.push(newGiveawayRow(form.voucherUuid, 100))
  }
})

const previewPromo = computed<PublicPromoQr>(() => {
  const voucher = form.giveawayOn
    ? null
    : vouchers.value.find(item => item.uuid === form.voucherUuid)
      ?? (editingItem.value?.voucher?.uuid === form.voucherUuid ? editingItem.value?.voucher : null)
  const buttonLabel = form.buttonLabel.trim()
  return {
    code: editingItem.value?.code || 'jry-preview',
    badge: form.badge.trim() || null,
    headline: form.headline.trim() || 'Your headline shows here',
    message: form.message.trim() || null,
    highlights: parsePromoQrHighlights(form.highlightsText).slice(0, PROMO_QR_MAX_HIGHLIGHTS),
    imageUrl: imagePreviewUrl.value || editingImageUrl.value,
    voucherLogoUrl: voucherLogoPreviewUrl.value || editingVoucherLogoUrl.value,
    voucherLabel: form.voucherLabel.trim() || null,
    buttonLabel: buttonLabel || null,
    buttonUrl: buttonLabel ? (form.buttonUrl.trim() || '/') : null,
    voucher: voucher
      ? {
          uuid: voucher.uuid,
          code: voucher.code,
          name: voucher.name,
          discountType: voucher.discountType,
          discountValue: Number(voucher.discountValue),
          label: voucher.name,
        }
      : null,
    scratchVoucher: form.scratchVoucher && Boolean(voucher),
    giveaway: form.giveawayOn
      ? {
          requiredLinks: form.followFirst
            ? props.socialLinks.filter(link => form.requiredLinkUuids.includes(link.uuid))
            : [],
        }
      : null,
    theme: form.theme as PublicPromoQr['theme'],
    accentColor: HEX_COLOR_RE.test(form.accentColor.trim()) ? form.accentColor.trim() : DEFAULT_PROMO_QR_ACCENT,
    textAlign: form.textAlign as PublicPromoQr['textAlign'],
    buttonShape: form.buttonShape as PublicPromoQr['buttonShape'],
    socialLinks: form.showSocialLinks ? props.socialLinks : [],
    socialButtonColor: props.socialButtonColor,
    wifi: form.wifiOn
      ? readWifiNetwork({ ssid: form.wifiSsid, password: form.wifiPassword.trim(), security: form.wifiSecurity })
      : null,
  }
})

// The scratch giveaway needs a voucher to reveal.
watch(() => form.voucherUuid, (value) => {
  if (!value) {
    form.scratchVoucher = false
  }
})

function themeSwatch(theme: string) {
  const palette = promoQrPalette(theme as PublicPromoQr['theme'], previewPromo.value.accentColor)
  return {
    page: palette.pageBackground,
    card: palette.cardBackground === 'transparent' ? 'transparent' : palette.cardBackground,
    text: palette.text,
    button: palette.buttonBackground,
  }
}

function errorMessage(caught: unknown, fallback: string) {
  const payload = typeof caught === 'object' && caught && 'data' in caught
    ? (caught as { data?: { message?: string } }).data
    : null
  return payload?.message || fallback
}

function clearImageSelection() {
  imageFile.value = null
  if (imagePreviewUrl.value) {
    URL.revokeObjectURL(imagePreviewUrl.value)
    imagePreviewUrl.value = null
  }
  if (imageInput.value) {
    imageInput.value.value = ''
  }
}

function clearVoucherLogoSelection() {
  voucherLogoFile.value = null
  if (voucherLogoPreviewUrl.value) {
    URL.revokeObjectURL(voucherLogoPreviewUrl.value)
    voucherLogoPreviewUrl.value = null
  }
  if (voucherLogoInput.value) {
    voucherLogoInput.value.value = ''
  }
}

function resetForm() {
  editingUuid.value = null
  form.name = ''
  form.badge = ''
  form.voucherLabel = ''
  form.headline = ''
  form.message = ''
  form.highlightsText = ''
  form.buttonLabel = ''
  form.buttonUrl = ''
  form.voucherUuid = ''
  form.scratchVoucher = false
  form.giveawayOn = false
  form.giveawayRows = []
  form.followFirst = false
  form.requiredLinkUuids = []
  form.theme = 'clean'
  form.accentColor = DEFAULT_PROMO_QR_ACCENT
  form.textAlign = 'center'
  form.buttonShape = 'pill'
  form.showSocialLinks = false
  form.wifiOn = false
  form.wifiSsid = ''
  form.wifiSecurity = 'wpa'
  form.wifiPassword = ''
  form.commissionerUuid = ''
  formError.value = ''
  clearImageSelection()
  clearVoucherLogoSelection()
}

function startEdit(item: AdminPromoQr) {
  editingUuid.value = item.uuid
  form.name = item.name
  form.badge = item.badge || ''
  form.voucherLabel = item.voucherLabel || ''
  form.headline = item.headline
  form.message = item.message || ''
  form.highlightsText = item.highlights.join('\n')
  form.buttonLabel = item.buttonLabel || ''
  form.buttonUrl = item.buttonUrl || ''
  form.voucherUuid = item.voucher?.uuid || ''
  form.scratchVoucher = item.scratchVoucher
  form.giveawayRows = (item.giveaway?.vouchers ?? []).map(entry => newGiveawayRow(entry.voucherUuid, entry.chancePercent))
  form.giveawayOn = form.giveawayRows.length > 0
  // A required button that was hidden since is dropped: only buttons still shown can be asked for.
  form.requiredLinkUuids = (item.giveaway?.requiredLinkUuids ?? [])
    .filter(uuid => props.socialLinks.some(link => link.uuid === uuid))
  form.followFirst = form.requiredLinkUuids.length > 0
  form.theme = item.theme
  form.accentColor = item.accentColor
  form.textAlign = item.textAlign
  form.buttonShape = item.buttonShape
  form.showSocialLinks = item.showSocialLinks
  form.wifiOn = Boolean(item.wifi)
  form.wifiSsid = item.wifi?.ssid || ''
  form.wifiSecurity = item.wifi?.security || 'wpa'
  form.wifiPassword = item.wifi?.password || ''
  form.commissionerUuid = item.commissioner?.uuid || ''
  formError.value = ''
  clearImageSelection()
  clearVoucherLogoSelection()
  formSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function onImageChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  if (imagePreviewUrl.value) {
    URL.revokeObjectURL(imagePreviewUrl.value)
  }
  imageFile.value = file
  imagePreviewUrl.value = file ? URL.createObjectURL(file) : null
}

function onVoucherLogoChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0] ?? null
  if (voucherLogoPreviewUrl.value) {
    URL.revokeObjectURL(voucherLogoPreviewUrl.value)
  }
  voucherLogoFile.value = file
  voucherLogoPreviewUrl.value = file ? URL.createObjectURL(file) : null
}

async function onSubmit() {
  formError.value = ''
  if (form.giveawayOn) {
    if (!form.giveawayRows.length) {
      formError.value = 'Add at least one voucher to the giveaway.'
      return
    }
    if (form.giveawayRows.some(row => !row.voucherUuid)) {
      formError.value = 'Choose a voucher for every giveaway row.'
      return
    }
    if (form.followFirst && !form.requiredLinkUuids.length) {
      formError.value = 'Choose at least one social button people must open, or turn off "follow us first".'
      return
    }
  }
  if (form.wifiOn && !form.wifiSsid.trim()) {
    formError.value = 'Add the Wi-Fi name, or turn off the Join Wi-Fi button.'
    return
  }
  const wifiOpen = form.wifiSecurity === 'open'
  const parsed = promoQrInputSchema.safeParse({
    name: form.name,
    badge: form.badge || null,
    voucherLabel: form.voucherLabel || null,
    headline: form.headline,
    message: form.message || null,
    highlights: parsePromoQrHighlights(form.highlightsText),
    buttonLabel: form.buttonLabel || null,
    buttonUrl: form.buttonUrl || null,
    voucherUuid: form.giveawayOn ? null : form.voucherUuid || null,
    scratchVoucher: form.giveawayOn ? false : form.scratchVoucher,
    giveawayVouchers: form.giveawayOn
      ? form.giveawayRows.map(row => ({
          voucherUuid: row.voucherUuid,
          chancePercent: row.chance === '' ? Number.NaN : Number(row.chance),
        }))
      : [],
    giveawayRequiredLinkUuids: form.giveawayOn && form.followFirst ? form.requiredLinkUuids : [],
    theme: form.theme,
    accentColor: form.accentColor,
    textAlign: form.textAlign,
    buttonShape: form.buttonShape,
    showSocialLinks: form.showSocialLinks,
    wifiSsid: form.wifiOn ? form.wifiSsid : null,
    wifiPassword: form.wifiOn && !wifiOpen ? form.wifiPassword : null,
    wifiSecurity: form.wifiOn ? form.wifiSecurity : 'wpa',
    commissionerUuid: form.commissionerUuid || null,
  })
  if (!parsed.success) {
    formError.value = parsed.error.issues[0]?.message || 'Check the promotion details.'
    return
  }

  saving.value = true
  const creating = !editingUuid.value
  let saved: AdminPromoQr | null = null
  try {
    saved = creating
      ? await $fetch<AdminPromoQr>('/api/admin/promo-qrs', { method: 'POST', body: parsed.data })
      : await $fetch<AdminPromoQr>(`/api/admin/promo-qrs/${editingUuid.value}`, { method: 'PATCH', body: parsed.data })
    if (imageFile.value) {
      const body = new FormData()
      body.append('file', imageFile.value)
      await $fetch(`/api/admin/promo-qrs/${saved.uuid}/image`, { method: 'POST', body })
    }
    if (voucherLogoFile.value) {
      const body = new FormData()
      body.append('file', voucherLogoFile.value)
      await $fetch(`/api/admin/promo-qrs/${saved.uuid}/voucher-logo`, { method: 'POST', body })
    }
    toast.add({ title: creating ? 'Promotion QR code created' : 'Promotion updated', color: 'success' })
    await refresh()
    resetForm()
  }
  catch (caught) {
    if (saved) {
      // The QR exists; only a photo failed. Keep it open so the admin can retry the upload.
      await refresh()
      editingUuid.value = saved.uuid
      formError.value = errorMessage(caught, 'The promotion was saved, but an image could not be uploaded. Try the image again.')
    }
    else {
      formError.value = errorMessage(caught, 'We could not save that promotion QR code.')
    }
  }
  finally {
    saving.value = false
  }
}

async function removeImage() {
  if (!editingUuid.value) {
    return
  }
  formError.value = ''
  busyUuid.value = editingUuid.value
  try {
    await $fetch(`/api/admin/promo-qrs/${editingUuid.value}/image`, { method: 'DELETE' })
    toast.add({ title: 'Promotion image removed', color: 'success' })
    clearImageSelection()
    removeImageConfirmOpen.value = false
    await refresh()
  }
  catch (caught) {
    formError.value = errorMessage(caught, 'We could not remove that image.')
  }
  finally {
    busyUuid.value = null
  }
}

async function removeVoucherLogo() {
  if (!editingUuid.value) {
    return
  }
  formError.value = ''
  busyUuid.value = editingUuid.value
  try {
    await $fetch(`/api/admin/promo-qrs/${editingUuid.value}/voucher-logo`, { method: 'DELETE' })
    toast.add({ title: 'Voucher logo removed', color: 'success' })
    clearVoucherLogoSelection()
    removeVoucherLogoConfirmOpen.value = false
    await refresh()
  }
  catch (caught) {
    formError.value = errorMessage(caught, 'We could not remove that voucher logo.')
  }
  finally {
    busyUuid.value = null
  }
}

async function setStatus(item: AdminPromoQr, isActive: boolean) {
  busyUuid.value = item.uuid
  try {
    await $fetch(`/api/admin/promo-qrs/${item.uuid}/status`, { method: 'PATCH', body: { isActive } })
    toast.add({ title: isActive ? 'QR code turned back on' : 'QR code disabled', color: 'success' })
    disableConfirmOpen.value = false
    pendingDisable.value = null
    await refresh()
  }
  catch (caught) {
    toast.add({ title: errorMessage(caught, 'We could not update that QR code.'), color: 'error' })
  }
  finally {
    busyUuid.value = null
  }
}

function askDisable(item: AdminPromoQr) {
  pendingDisable.value = item
  disableConfirmOpen.value = true
}

function confirmDisable() {
  if (pendingDisable.value) {
    void setStatus(pendingDisable.value, false)
  }
}

function pagePath(item: AdminPromoQr) {
  try {
    return new URL(item.pageUrl).pathname
  }
  catch {
    return ''
  }
}

function qrMarkup(item: AdminPromoQr) {
  return qrSvg(item.pageUrl, { withLogo: true })
}

function plural(count: number, one: string, many: string) {
  return `${count.toLocaleString('en-PH')} ${count === 1 ? one : many}`
}

/** Giveaway vouchers with how many people got each one, e.g. "SURF10 × 12". */
function givenByVoucher(item: AdminPromoQr) {
  return (item.giveaway?.vouchers ?? [])
    .filter(entry => entry.given !== null)
    .map(entry => ({
      key: entry.voucherUuid,
      code: entry.code || 'Removed voucher',
      given: entry.given ?? 0,
    }))
}

function createdLabel(item: AdminPromoQr) {
  if (!item.createdAt) {
    return ''
  }
  return new Date(item.createdAt).toLocaleDateString('en-PH', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

async function copyLink(item: AdminPromoQr) {
  try {
    await navigator.clipboard.writeText(item.pageUrl)
    toast.add({ title: 'Link copied', color: 'success' })
  }
  catch {
    toast.add({ title: 'Could not copy the link.', color: 'error' })
  }
}

/** The logo as a data URL, so the downloaded picture carries it without a second file. */
async function logoDataUrl() {
  try {
    const blob = await (await fetch(LOGO_URL)).blob()
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result || ''))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
  }
  catch {
    return ''
  }
}

function fileSlug(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'promo'
}

/** Saves the QR as a PNG picture the admin can drop into a poster, flyer, or post. */
async function downloadQr(item: AdminPromoQr) {
  busyUuid.value = item.uuid
  let objectUrl = ''
  try {
    const size = 1200
    const logo = await logoDataUrl()
    const svg = qrSvg(item.pageUrl, { pixelSize: 16, withLogo: Boolean(logo), logoHref: logo || undefined })
      // A stand-alone SVG file has no xlink namespace; `href` alone is enough.
      .replace(/ xlink:href="[^"]*"/g, '')
      .replace('<svg ', `<svg width="${size}" height="${size}" `)
    objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    const image = new Image()
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('QR image failed to load'))
      image.src = objectUrl
    })

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Canvas is not available')
    }
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, size, size)
    context.drawImage(image, 0, 0, size, size)

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) {
      throw new Error('Could not build the QR picture')
    }
    const link = document.createElement('a')
    const href = URL.createObjectURL(blob)
    link.href = href
    link.download = `jry-promo-qr-${fileSlug(item.name)}.png`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
  }
  catch {
    toast.add({ title: 'Could not download the QR. Try Print instead.', color: 'error' })
  }
  finally {
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl)
    }
    busyUuid.value = null
  }
}

function finishPrint() {
  document.body.classList.remove(PRINT_BODY_CLASS)
  printItem.value = null
}

async function printQr(item: AdminPromoQr) {
  printItem.value = item
  document.body.classList.add(PRINT_BODY_CLASS)
  await nextTick()
  window.addEventListener('afterprint', finishPrint, { once: true })
  window.print()
}

onBeforeUnmount(() => {
  if (imagePreviewUrl.value) {
    URL.revokeObjectURL(imagePreviewUrl.value)
  }
  if (voucherLogoPreviewUrl.value) {
    URL.revokeObjectURL(voucherLogoPreviewUrl.value)
  }
  if (import.meta.client) {
    window.removeEventListener('afterprint', finishPrint)
    document.body.classList.remove(PRINT_BODY_CLASS)
  }
})
</script>

<template>
  <section
    class="space-y-6 print:hidden"
    aria-labelledby="promo-qr-heading"
  >
    <div class="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2
          id="promo-qr-heading"
          class="text-base font-semibold text-stone-900"
        >
          Promotion QR codes
        </h2>
        <p class="mt-1 max-w-2xl text-sm text-stone-600">
          Make a separate QR for each promotion. Every QR is permanent: its link never changes, so a printed code keeps working.
          When a promotion is over, disable its QR or create a new one. You can still edit what the page shows.
        </p>
      </div>
      <p
        v-if="ready"
        class="shrink-0 text-sm text-stone-500"
      >
        {{ activeCount }} active · {{ items.length }} of {{ data?.limit ?? 0 }} made
      </p>
    </div>

    <AdminNotice
      v-if="data && !ready"
      title="Paste the promotion QR codes SQL to start"
      description="Run supabase/migrations/20261207100000_promo_qr_codes.sql in the Supabase SQL editor. Promotion QR codes turn on right after."
    />

    <div class="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] lg:items-start">
      <form
        ref="formSection"
        class="scroll-mt-24 rounded-xl border border-stone-200 bg-white p-5"
        method="post"
        @submit.prevent="onSubmit"
      >
        <h3 class="text-sm font-medium text-stone-900">
          {{ editingItem ? `Edit “${editingItem.name}”` : 'New promotion QR code' }}
        </h3>
        <p class="mt-1 text-xs text-stone-500">
          {{ editingItem
            ? 'The QR and its link stay the same. Only the page changes.'
            : 'Saving creates a new QR with its own permanent link.' }}
        </p>
        <AuthAlert
          v-if="formError"
          class="mt-4"
          :description="formError"
        />

        <div class="mt-4 space-y-4">
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Name (only you see this)</span>
            <UInput
              v-model="form.name"
              class="w-full"
              maxlength="80"
              placeholder="Flyer at the surf shop"
              :disabled="saving || !ready"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Small label (optional)</span>
            <UInput
              v-model="form.badge"
              class="w-full"
              maxlength="40"
              placeholder="Limited offer"
              :disabled="saving || !ready"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Headline</span>
            <UInput
              v-model="form.headline"
              class="w-full"
              maxlength="120"
              placeholder="Rent 3 days, get 10% off"
              :disabled="saving || !ready"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Message (optional)</span>
            <UTextarea
              v-model="form.message"
              class="w-full"
              :rows="3"
              maxlength="600"
              placeholder="Tell people what the promotion is and how to get it."
              :disabled="saving || !ready"
            />
          </label>
          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Highlights (optional, one per line, up to {{ PROMO_QR_MAX_HIGHLIGHTS }})</span>
            <UTextarea
              v-model="form.highlightsText"
              class="w-full"
              :rows="3"
              placeholder="Free delivery in town&#10;Valid until 31 December"
              :disabled="saving || !ready"
            />
          </label>

          <div>
            <span class="mb-1.5 block text-sm text-stone-700">Image (optional)</span>
            <input
              ref="imageInput"
              type="file"
              class="block w-full text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-stone-800 hover:file:bg-stone-200"
              :accept="IMAGE_UPLOAD_ACCEPT"
              :disabled="saving || !ready"
              @change="onImageChange"
            >
            <p class="mt-1.5 text-xs text-stone-500">
              {{ IMAGE_UPLOAD_HELP }}
            </p>
            <UButton
              v-if="editingImageUrl"
              class="mt-2"
              size="xs"
              color="error"
              variant="ghost"
              type="button"
              :loading="busyUuid === editingUuid"
              :disabled="saving"
              @click="removeImageConfirmOpen = true"
            >
              Remove current image
            </UButton>
          </div>

          <div class="space-y-3 rounded-lg border border-stone-100 bg-stone-50/80 p-3">
            <p class="text-sm font-medium text-stone-800">
              Voucher ticket brand
            </p>
            <p class="text-xs text-stone-500">
              {{ voucherLogoReady
                ? 'Shown under the fixed “JRY Rentals voucher” line. Logo and custom text are separate from that line; logo wins when both are set.'
                : 'Paste supabase/migrations/20261208160000_promo_qr_voucher_logo.sql in the Supabase SQL editor to set a voucher logo or custom text.' }}
            </p>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Extra ticket text (optional)</span>
              <UInput
                v-model="form.voucherLabel"
                class="w-full"
                maxlength="40"
                placeholder="Summer special"
                :disabled="saving || !ready || !voucherLogoReady"
              />
              <p class="mt-1.5 text-xs text-stone-500">
                Shown under the fixed brand line when there is no logo.
              </p>
            </label>
            <div>
              <span class="mb-1.5 block text-sm text-stone-700">Voucher logo (optional)</span>
              <input
                ref="voucherLogoInput"
                type="file"
                class="block w-full text-sm text-stone-600 file:mr-3 file:rounded-md file:border-0 file:bg-stone-100 file:px-3 file:py-2 file:text-sm file:font-medium file:text-stone-800 hover:file:bg-stone-200"
                :accept="IMAGE_UPLOAD_ACCEPT"
                :disabled="saving || !ready || !voucherLogoReady"
                @change="onVoucherLogoChange"
              >
              <p class="mt-1.5 text-xs text-stone-500">
                Separate from the page image. Shown under the fixed brand line instead of the extra text.
              </p>
              <UButton
                v-if="editingVoucherLogoUrl"
                class="mt-2"
                size="xs"
                color="error"
                variant="ghost"
                type="button"
                :loading="busyUuid === editingUuid"
                :disabled="saving || !voucherLogoReady"
                @click="removeVoucherLogoConfirmOpen = true"
              >
                Remove voucher logo
              </UButton>
            </div>
          </div>

          <fieldset class="min-w-0 rounded-lg border border-stone-100 bg-stone-50/80 p-3">
            <legend class="px-1 text-sm font-medium text-stone-800">
              Voucher
            </legend>
            <USwitch
              v-model="form.giveawayOn"
              label="Random giveaway: each person gets one of several vouchers"
              :disabled="saving || !ready || !giveawayReady"
            />
            <p class="mt-1.5 text-xs text-stone-500">
              {{ !giveawayReady && ready
                ? 'Run supabase/migrations/20261208110000_promo_qr_giveaway.sql in the Supabase SQL editor to turn this on.'
                : 'You set the chance of each voucher. People scratch a popup to see the code they got.' }}
            </p>

            <div
              v-if="!form.giveawayOn"
              class="mt-4 space-y-4"
            >
              <label class="block text-sm">
                <span class="mb-1.5 block text-stone-700">One voucher for everyone (optional)</span>
                <select
                  v-model="form.voucherUuid"
                  class="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                  :disabled="saving || !ready"
                >
                  <option
                    v-for="option in voucherOptions"
                    :key="option.value || 'none'"
                    :value="option.value"
                  >
                    {{ option.label }}
                  </option>
                </select>
                <span class="mt-1.5 block text-xs text-stone-500">
                  Feedback vouchers are not listed. They are for feedback only.
                </span>
              </label>

              <div>
                <USwitch
                  v-model="form.scratchVoucher"
                  label="Scratch to reveal the voucher code"
                  :disabled="saving || !ready || !scratchReady || !form.voucherUuid"
                />
                <p class="mt-1.5 text-xs text-stone-500">
                  {{ !scratchReady && ready
                    ? 'Run supabase/migrations/20261208110000_promo_qr_giveaway.sql in the Supabase SQL editor to turn this on.'
                    : form.voucherUuid
                      ? 'A popup opens when people scan the QR. They scratch it to see the code.'
                      : 'Choose a voucher first.' }}
                </p>
              </div>
            </div>

            <div
              v-else
              class="mt-4 space-y-4"
            >
              <div>
                <p class="text-sm text-stone-700">
                  Vouchers and the chance to get each one
                </p>
                <ul class="mt-2 space-y-2">
                  <li
                    v-for="row in form.giveawayRows"
                    :key="row.key"
                    class="flex items-center gap-2"
                  >
                    <select
                      v-model="row.voucherUuid"
                      class="min-w-0 flex-1 rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                      aria-label="Giveaway voucher"
                      :title="giveawayVoucherChoices.find(option => option.value === row.voucherUuid)?.label"
                      :disabled="saving"
                    >
                      <option value="">
                        Choose a voucher
                      </option>
                      <option
                        v-for="option in giveawayRowOptions(row)"
                        :key="option.value"
                        :value="option.value"
                      >
                        {{ option.label }}
                      </option>
                    </select>
                    <UInput
                      v-model.number="row.chance"
                      class="w-20 shrink-0"
                      type="number"
                      min="0.01"
                      max="100"
                      step="0.01"
                      inputmode="decimal"
                      placeholder="0"
                      aria-label="Chance in percent"
                      :disabled="saving"
                    />
                    <span class="text-sm text-stone-500">%</span>
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-x"
                      type="button"
                      aria-label="Remove this voucher from the giveaway"
                      :disabled="saving"
                      @click="removeGiveawayRow(row.key)"
                    />
                  </li>
                </ul>
                <div class="mt-2 flex flex-wrap items-center gap-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    type="button"
                    :disabled="saving || !canAddGiveawayRow"
                    @click="addGiveawayRow"
                  >
                    Add voucher
                  </UButton>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    type="button"
                    :disabled="saving || !form.giveawayRows.length"
                    @click="splitChancesEvenly"
                  >
                    Split evenly
                  </UButton>
                  <span
                    class="ml-auto text-xs font-medium"
                    :class="chanceTotal === 100 ? 'text-emerald-700' : 'text-amber-700'"
                  >
                    Total {{ chanceTotal }}%{{ chanceTotal === 100 ? '' : ' (must be 100%)' }}
                  </span>
                </div>
                <p class="mt-1.5 text-xs text-stone-500">
                  Each person gets one voucher and sees the same one if they scan again.
                  A voucher that is disabled, expired, or used up is skipped.
                  Feedback vouchers are not listed. They are for feedback only.
                </p>
              </div>

              <div>
                <USwitch
                  v-model="form.followFirst"
                  label="Ask people to follow us first"
                  :disabled="saving || !ready || !socialLinks.length"
                />
                <p class="mt-1.5 text-xs text-stone-500">
                  {{ socialLinks.length
                    ? 'People tap the buttons you choose, then come back to get their voucher. The page cannot check that they really followed.'
                    : 'Add a button on Social Media above to use this.' }}
                </p>
                <div
                  v-if="form.followFirst"
                  class="mt-2 space-y-1.5"
                >
                  <label
                    v-for="link in socialLinks"
                    :key="link.uuid"
                    class="flex items-center gap-2 text-sm text-stone-700"
                  >
                    <input
                      v-model="form.requiredLinkUuids"
                      type="checkbox"
                      class="size-4 rounded border-stone-300"
                      :value="link.uuid"
                      :disabled="saving"
                    >
                    {{ link.label }}
                  </label>
                </div>
              </div>
            </div>
          </fieldset>

          <label class="block text-sm">
            <span class="mb-1.5 block text-stone-700">Commissioner (optional)</span>
            <select
              v-model="form.commissionerUuid"
              class="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
              :disabled="saving || !ready || !commissionerReady"
            >
              <option value="">
                No commissioner
              </option>
              <option
                v-if="editingItem?.commissioner && !commissionerOptions.some(person => person.uuid === editingItem.commissioner?.uuid)"
                :value="editingItem.commissioner.uuid"
              >
                {{ personDisplayName(editingItem.commissioner) }}
              </option>
              <option
                v-for="person in commissionerOptions"
                :key="person.uuid"
                :value="person.uuid"
              >
                {{ personDisplayName(person) }}{{ person.referralCode ? ` · ${person.referralCode}` : '' }}
              </option>
            </select>
            <span class="mt-1.5 block text-xs text-stone-500">
              {{ !commissionerReady && ready
                ? 'Run supabase/migrations/20261213100000_promo_qr_commissioner.sql in the Supabase SQL editor to turn this on.'
                : 'When someone books with a voucher from this QR, that booking is recorded to this commissioner. Opening the promo page also remembers them like a referral link.' }}
            </span>
          </label>

          <div class="grid gap-4 sm:grid-cols-2">
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Button text (optional)</span>
              <UInput
                v-model="form.buttonLabel"
                class="w-full"
                maxlength="40"
                placeholder="Book now"
                :disabled="saving || !ready"
              />
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Button link</span>
              <UInput
                v-model="form.buttonUrl"
                class="w-full"
                maxlength="500"
                placeholder="/products or https://…"
                :disabled="saving || !ready"
              />
            </label>
          </div>

          <USwitch
            v-model="form.showSocialLinks"
            label="Show my Social Media buttons under the promotion"
            :disabled="saving || !ready"
          />

          <fieldset class="min-w-0 rounded-lg border border-stone-100 bg-stone-50/80 p-3">
            <legend class="px-1 text-sm font-medium text-stone-800">
              Wi-Fi
            </legend>
            <USwitch
              v-model="form.wifiOn"
              label="Show a Join Wi-Fi button on the promotion"
              :disabled="saving || !ready || !wifiReady"
            />
            <p class="mt-1.5 text-xs text-stone-500">
              {{ !wifiReady && ready
                ? 'Run supabase/migrations/20261208140000_promo_qr_wifi.sql in the Supabase SQL editor to turn this on.'
                : 'People tap it to see the Wi-Fi name and password, with a Copy button and a Wi-Fi QR code.' }}
            </p>

            <div
              v-if="form.wifiOn"
              class="mt-4 space-y-4"
            >
              <div class="grid gap-4 sm:grid-cols-2">
                <label class="block text-sm">
                  <span class="mb-1.5 block text-stone-700">Wi-Fi name</span>
                  <UInput
                    v-model="form.wifiSsid"
                    class="w-full"
                    :maxlength="WIFI_SSID_MAX_BYTES"
                    placeholder="JRY Guest"
                    autocomplete="off"
                    autocapitalize="off"
                    spellcheck="false"
                    :disabled="saving || !ready"
                  />
                  <span class="mt-1.5 block text-xs text-stone-500">
                    Exactly as phones show it, capital letters included.
                  </span>
                </label>
                <label class="block text-sm">
                  <span class="mb-1.5 block text-stone-700">Kind of Wi-Fi</span>
                  <select
                    v-model="form.wifiSecurity"
                    class="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                    :disabled="saving || !ready"
                  >
                    <option
                      v-for="option in WIFI_SECURITIES"
                      :key="option.key"
                      :value="option.key"
                    >
                      {{ option.label }}
                    </option>
                  </select>
                </label>
              </div>
              <label
                v-if="form.wifiSecurity !== 'open'"
                class="block text-sm"
              >
                <span class="mb-1.5 block text-stone-700">Wi-Fi password</span>
                <UInput
                  v-model="form.wifiPassword"
                  class="w-full font-mono"
                  :maxlength="WIFI_PASSWORD_MAX_LENGTH"
                  autocomplete="off"
                  autocapitalize="off"
                  spellcheck="false"
                  :disabled="saving || !ready"
                />
              </label>
              <p class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                Everyone who opens this promotion can read the password, and the link can be passed on.
                Use a guest Wi-Fi, not the one your own devices are on.
              </p>
            </div>
          </fieldset>

          <fieldset class="min-w-0 rounded-lg border border-stone-100 bg-stone-50/80 p-3">
            <legend class="px-1 text-sm font-medium text-stone-800">
              Style
            </legend>
            <div class="grid grid-cols-2 gap-2">
              <button
                v-for="option in PROMO_QR_THEMES"
                :key="option.key"
                type="button"
                class="rounded-lg border bg-white p-2 text-left transition"
                :class="form.theme === option.key
                  ? 'border-[#12201a] ring-1 ring-[#12201a]'
                  : 'border-stone-200 hover:border-stone-300'"
                :aria-pressed="form.theme === option.key"
                :disabled="saving || !ready"
                @click="form.theme = option.key"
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
                v-model="form.accentColor"
                type="color"
                class="h-10 w-12 cursor-pointer rounded border border-stone-200 bg-white p-1"
                aria-label="Promotion color"
                :disabled="saving || !ready"
              >
              <UInput
                v-model="form.accentColor"
                class="w-28 font-mono text-xs"
                maxlength="7"
                aria-label="Promotion color as a hex code"
                :disabled="saving || !ready"
              />
            </div>

            <div class="mt-4 grid gap-4 sm:grid-cols-2">
              <label class="block text-sm">
                <span class="mb-1.5 block text-stone-700">Text</span>
                <select
                  v-model="form.textAlign"
                  class="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                  :disabled="saving || !ready"
                >
                  <option
                    v-for="option in PROMO_QR_TEXT_ALIGNS"
                    :key="option.key"
                    :value="option.key"
                  >
                    {{ option.label }}
                  </option>
                </select>
              </label>
              <label class="block text-sm">
                <span class="mb-1.5 block text-stone-700">Button shape</span>
                <select
                  v-model="form.buttonShape"
                  class="w-full rounded-md border border-stone-200 bg-white px-3 py-2 text-sm text-stone-800"
                  :disabled="saving || !ready"
                >
                  <option
                    v-for="option in PROMO_QR_BUTTON_SHAPES"
                    :key="option.key"
                    :value="option.key"
                  >
                    {{ option.label }}
                  </option>
                </select>
              </label>
            </div>
          </fieldset>
        </div>

        <div class="mt-5 flex flex-wrap gap-2">
          <UButton
            type="submit"
            :loading="saving"
            :disabled="!ready"
          >
            {{ editingItem ? 'Save changes' : 'Create QR code' }}
          </UButton>
          <UButton
            v-if="editingItem"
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

      <div class="rounded-xl border border-stone-200 bg-white p-5 lg:sticky lg:top-6">
        <h3 class="text-sm font-medium text-stone-900">
          Preview
        </h3>
        <p class="mt-1 text-xs text-stone-500">
          What people see after scanning. It updates as you type.
        </p>
        <div class="mx-auto mt-4 w-full max-w-sm">
          <PromoQrView
            :promo="previewPromo"
            preview
          />
        </div>
      </div>
    </div>

    <section class="rounded-xl border border-stone-200 bg-white">
      <div class="border-b border-stone-100 px-5 py-4">
        <h3 class="text-sm font-medium text-stone-900">
          Your promotion QR codes
        </h3>
        <p class="mt-1 text-xs text-stone-500">
          A disabled QR tells people the promotion has ended. Turn it back on any time.
        </p>
        <p class="mt-1 text-xs text-stone-500">
          {{ ready && !statsReady
            ? 'Run supabase/migrations/20261208120000_promo_qr_stats.sql in the Supabase SQL editor to see visits and vouchers given.'
            : 'Visits count each person once a day, so opening the page again on the same day does not add a visit. Your own scans count too.' }}
        </p>
      </div>
      <ul
        v-if="items.length"
        class="divide-y divide-stone-100"
      >
        <li
          v-for="item in items"
          :key="item.uuid"
          class="flex flex-col gap-4 px-5 py-4 md:flex-row md:items-start md:justify-between"
        >
          <div class="flex min-w-0 gap-4">
            <!-- eslint-disable vue/no-v-html -- SVG built by qrSvg from our own page URL -->
            <div
              class="h-24 w-24 shrink-0 overflow-hidden rounded-lg border border-stone-200 bg-white p-1 [&>svg]:h-full [&>svg]:w-full"
              :class="item.isActive ? '' : 'opacity-40'"
              v-html="qrMarkup(item)"
            />
            <!-- eslint-enable vue/no-v-html -->
            <div class="min-w-0">
              <p class="font-medium text-stone-900">
                {{ item.name }}
                <span
                  class="ml-2 rounded-full px-2 py-0.5 text-xs font-normal"
                  :class="item.isActive ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600'"
                >{{ item.isActive ? 'Active' : 'Disabled' }}</span>
              </p>
              <p class="mt-0.5 truncate text-sm text-stone-600">
                {{ item.headline }}
              </p>
              <p class="mt-1 break-all font-mono text-[11px] text-stone-500">
                {{ item.pageUrl }}
              </p>
              <p class="mt-1 text-xs text-stone-500">
                <span v-if="createdLabel(item)">Created {{ createdLabel(item) }}</span>
                <span v-if="item.voucher"> · Voucher {{ item.voucher.code }}</span>
                <span v-if="item.scratchVoucher"> · Scratch to reveal</span>
                <span v-if="item.giveaway"> · Random giveaway ({{ item.giveaway.vouchers.length }} {{ item.giveaway.vouchers.length === 1 ? 'voucher' : 'vouchers' }})</span>
                <span v-if="item.giveaway?.requiredLinkUuids.length"> · Follow us first</span>
                <span v-if="item.wifi"> · Wi-Fi {{ item.wifi.ssid }}</span>
                <span v-if="item.commissioner"> · Commissioner {{ personDisplayName(item.commissioner) }}</span>
              </p>
              <div
                v-if="item.stats"
                class="mt-2 flex flex-wrap gap-1.5 text-xs text-stone-700"
              >
                <span class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1">
                  <UIcon
                    name="i-lucide-scan-line"
                    class="size-3.5 shrink-0 text-stone-500"
                  />
                  {{ plural(item.stats.visits, 'visit', 'visits') }}
                </span>
                <span class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1">
                  <UIcon
                    name="i-lucide-users"
                    class="size-3.5 shrink-0 text-stone-500"
                  />
                  {{ plural(item.stats.visitors, 'person', 'people') }}
                </span>
                <span
                  v-if="item.giveaway || item.stats.vouchersGiven"
                  class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-2 py-1"
                >
                  <UIcon
                    name="i-lucide-ticket"
                    class="size-3.5 shrink-0 text-stone-500"
                  />
                  {{ plural(item.stats.vouchersGiven, 'voucher given', 'vouchers given') }}
                </span>
              </div>
              <p
                v-if="item.stats?.vouchersGiven && givenByVoucher(item).length"
                class="mt-1.5 text-xs text-stone-500"
              >
                <span
                  v-for="(entry, index) in givenByVoucher(item)"
                  :key="entry.key"
                >{{ index ? ' · ' : '' }}{{ entry.code }} × {{ entry.given.toLocaleString('en-PH') }}</span>
              </p>
              <p
                v-if="item.giveaway?.vouchers.some(entry => !entry.available)"
                class="mt-1 text-xs text-amber-700"
              >
                {{ item.giveaway.vouchers.filter(entry => !entry.available).length }} of its vouchers cannot be handed out now (disabled, expired, or used up).
              </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5 md:max-w-xs md:justify-end">
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-external-link"
              :to="pagePath(item) || undefined"
              target="_blank"
            >
              Open
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-copy"
              @click="copyLink(item)"
            >
              Copy link
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              :disabled="busyUuid === item.uuid"
              @click="downloadQr(item)"
            >
              Download QR
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-printer"
              @click="printQr(item)"
            >
              Print
            </UButton>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              :disabled="busyUuid === item.uuid || saving"
              @click="startEdit(item)"
            >
              Edit
            </UButton>
            <UButton
              v-if="item.isActive"
              size="xs"
              color="warning"
              variant="outline"
              :disabled="busyUuid === item.uuid"
              @click="askDisable(item)"
            >
              Disable
            </UButton>
            <UButton
              v-else
              size="xs"
              color="neutral"
              variant="outline"
              :loading="busyUuid === item.uuid"
              @click="setStatus(item, true)"
            >
              Turn on
            </UButton>
          </div>
        </li>
      </ul>
      <p
        v-else
        class="px-5 py-8 text-sm text-stone-500"
      >
        {{ pending ? 'Loading…' : 'No promotion QR codes yet. Fill in the form to create your first one.' }}
      </p>
    </section>

    <AdminConfirmModal
      v-model:open="disableConfirmOpen"
      title="Disable this QR code?"
      :description="pendingDisable
        ? `People who scan “${pendingDisable.name}” will see that the promotion has ended. You can turn it back on later.`
        : 'People who scan it will see that the promotion has ended.'"
      confirm-label="Disable"
      confirm-color="warning"
      :loading="Boolean(busyUuid)"
      @confirm="confirmDisable"
    />
    <AdminConfirmModal
      v-model:open="removeImageConfirmOpen"
      title="Remove this promotion image?"
      description="The image will be deleted from the promotion page."
      confirm-label="Remove"
      :loading="Boolean(busyUuid)"
      @confirm="removeImage"
    />
    <AdminConfirmModal
      v-model:open="removeVoucherLogoConfirmOpen"
      title="Remove this voucher logo?"
      description="The logo will leave the voucher ticket on the promotion page."
      confirm-label="Remove"
      :loading="Boolean(busyUuid)"
      @confirm="removeVoucherLogo"
    />

    <ClientOnly>
      <Teleport to="body">
        <!-- eslint-disable vue/no-v-html -- SVG built by qrSvg from our own page URL -->
        <div
          v-if="printItem"
          class="promo-qr-print-sheet"
        >
          <p class="promo-qr-print-name">
            {{ printItem.name }}
          </p>
          <div
            class="promo-qr-print-code"
            v-html="qrMarkup(printItem)"
          />
          <p class="promo-qr-print-url">
            {{ printItem.pageUrl }}
          </p>
        </div>
        <!-- eslint-enable vue/no-v-html -->
      </Teleport>
    </ClientOnly>
  </section>
</template>

<style>
/* Printing one promotion QR: only its sheet shows, the rest of the admin page stays off the paper. */
.promo-qr-print-sheet {
  display: none;
}

@media print {
  body.promo-qr-printing * {
    visibility: hidden !important;
  }
  body.promo-qr-printing .promo-qr-print-sheet,
  body.promo-qr-printing .promo-qr-print-sheet * {
    visibility: visible !important;
  }
  body.promo-qr-printing .promo-qr-print-sheet {
    display: block;
    position: absolute;
    left: 50%;
    top: 18%;
    width: 320px;
    transform: translateX(-50%);
    text-align: center;
    color: #12201a;
  }
  .promo-qr-print-name {
    margin-bottom: 12px;
    font-size: 16px;
    font-weight: 600;
  }
  .promo-qr-print-code svg {
    width: 100%;
    height: auto;
  }
  .promo-qr-print-url {
    margin-top: 10px;
    font-family: ui-monospace, monospace;
    font-size: 11px;
    word-break: break-all;
  }
}
</style>
