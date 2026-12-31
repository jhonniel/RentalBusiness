<script setup lang="ts">
import type { AdminAddonListResponse } from '~/types/addon'
import type { PublicCategory, PublicProduct } from '~/types/catalog'
import { PRICE_FIELD_KEYS, PRODUCT_STATUSES, type PriceFieldKey } from '~/utils/constants'
import { fieldErrors } from '~/utils/auth-validation'
import { isPriceFieldHidden } from '~/utils/price-visibility'
import { weeklyPriceFromDaily } from '~/utils/pricing'
import { productInputSchema } from '~/utils/product-validation'
import { dailySaleStartError, DEFAULT_SALE_BADGE, earliestNewDailySaleStartLocal, utcIsoToManilaLocal } from '~/utils/product-sale'
import { formatBusinessDateTime } from '~/utils/datetime'
import { slugify } from '~/utils/slug'
import { addonGroupName, groupBoundCatalogItems } from '~/utils/addon'

const props = defineProps<{
  product?: PublicProduct
  categories: PublicCategory[]
}>()

const emit = defineEmits<{
  saved: [uuid: string]
}>()

const toast = useToast()
const { authHeaders } = useAuth()
const { formatMoney } = useCurrency()
const pending = ref(false)
const formError = ref('')
const errors = ref<Record<string, string>>({})
const { data: addonCatalog } = await useFetch<AdminAddonListResponse>('/api/admin/addons')
const addonChoices = computed(() => (addonCatalog.value?.items ?? []).filter(item => item.status === 'active'))
const addonChoiceGroups = computed(() => groupBoundCatalogItems(addonChoices.value))
const selectedAddonUuids = ref<string[]>([...(props.product?.addonUuids ?? [])])

function isAddonGroupSelected(members: Array<{ uuid: string }>) {
  return members.some(member => selectedAddonUuids.value.includes(member.uuid))
}

function toggleAddonGroup(members: Array<{ uuid: string }>, checked: boolean) {
  const next = new Set(selectedAddonUuids.value)
  for (const member of members) {
    if (checked) {
      next.add(member.uuid)
    }
    else {
      next.delete(member.uuid)
    }
  }
  selectedAddonUuids.value = [...next]
}

function addonGroupPrice(members: Array<{ unitPrice: number }>) {
  return members.reduce((sum, member) => sum + member.unitPrice, 0)
}

function addonGroupAvailable(members: Array<{ available: number }>) {
  return Math.min(...members.map(member => member.available))
}

function addonGroupBookable(members: Array<{ bookable: boolean }>) {
  return members.every(member => member.bookable)
}

watch(() => props.product?.addonUuids, (value) => {
  selectedAddonUuids.value = [...(value ?? [])]
})

const form = reactive({
  name: props.product?.name ?? '',
  categoryUuid: props.product?.category.uuid ?? '',
  shortDescription: props.product?.shortDescription ?? '',
  description: props.product?.description ?? '',
  dailyPrice: props.product?.dailyPrice ?? 0,
  dailySales: (props.product?.dailySales?.length
    ? props.product.dailySales
    : (props.product?.saleDailyPrice != null && props.product.saleEndsAt
        ? [{
            uuid: '',
            saleDailyPrice: props.product.saleDailyPrice,
            startsAt: props.product.saleStartsAt || '',
            endsAt: props.product.saleEndsAt,
            saleBadge: props.product.saleBadge,
          }]
        : [])
  ).map(sale => ({
    uuid: sale.uuid || '',
    persisted: true,
    saleDailyPrice: sale.saleDailyPrice,
    startsAt: utcIsoToManilaLocal(sale.startsAt),
    endsAt: utcIsoToManilaLocal(sale.endsAt),
    saleBadge: sale.saleBadge && sale.saleBadge !== DEFAULT_SALE_BADGE
      ? sale.saleBadge
      : '',
  })),
  saleBadge: props.product?.saleBadge && props.product.saleBadge !== DEFAULT_SALE_BADGE
    ? props.product.saleBadge
    : '',
  saleKeepLongStayLess: props.product?.saleKeepLongStayLess ?? true,
  saleKeepHourlyDiscount: props.product?.saleKeepHourlyDiscount ?? true,
  saleHourlyPrice: props.product?.saleHourlyPrice ?? '',
  saleHourlyEndsAt: props.product?.saleHourlyEndsAt ? utcIsoToManilaLocal(props.product.saleHourlyEndsAt) : '',
  weeklyPrice: props.product?.weeklyPrice ?? '',
  monthlyPrice: props.product?.monthlyPrice ?? '',
  hourlyEnabled: props.product?.hourlyEnabled ?? false,
  hourlyPrice: props.product?.hourlyPrice ?? '',
  hourlyLateFee: props.product?.hourlyLateFee ?? 0,
  hourlyDiscount: props.product?.hourlyDiscount ?? 'none',
  hourlyLess: props.product?.hourlyLess ?? 0,
  hourlyLessHours: props.product?.hourlyLessHours ?? 0,
  hourlyLessMinHours: props.product?.hourlyLessMinHours ?? 1,
  longStayLess: props.product?.longStayLess ?? 0,
  longStayMinDays: props.product?.longStayMinDays ?? 3,
  depositAmount: props.product?.depositAmount ?? 0,
  lateFee: props.product?.lateFee ?? 0,
  commissionPerDay: props.product?.commissionPerDay ?? 0,
  commissionerDailyPrice: props.product?.commissionerDailyPrice ?? 0,
  replacementValue: props.product?.replacementValue ?? '',
  hideOnStorefront: Object.fromEntries(
    PRICE_FIELD_KEYS.map(key => [key, isPriceFieldHidden(props.product?.hiddenPriceFields ?? [], key)]),
  ) as Record<PriceFieldKey, boolean>,
  quantity: props.product?.quantity ?? 0,
  reservedQuantity: props.product?.reservedQuantity ?? 0,
  rentedQuantity: props.product?.rentedQuantity ?? 0,
  damagedQuantity: props.product?.damagedQuantity ?? 0,
  maintenanceQuantity: props.product?.maintenanceQuantity ?? 0,
  lostQuantity: props.product?.lostQuantity ?? 0,
  status: props.product?.status ?? 'draft',
  condition: props.product?.condition ?? 'good',
  accessories: props.product?.includedAccessories.join(', ') ?? '',
  specifications: props.product
    ? Object.entries(props.product.specifications).map(([key, value]) => `${key}: ${value}`).join('\n')
    : '',
  rentalRules: props.product?.rentalRules ?? '',
  modelPath: props.product?.modelPath ?? '',
  isFeatured: props.product?.isFeatured ?? false,
})

const calculatedWeekly = computed(() => weeklyPriceFromDaily(
  Number(form.dailyPrice) || 0,
  Number(form.longStayLess) || 0,
  Number(form.longStayMinDays) || 3,
))
const calculatedSaleWeekly = computed(() => {
  const now = Date.now()
  const current = form.dailySales.find((sale) => {
    const starts = Date.parse(sale.startsAt)
    const ends = Date.parse(sale.endsAt)
    return Number.isFinite(starts) && Number.isFinite(ends) && starts <= now && ends > now
  }) ?? form.dailySales[0]
  const sale = Number(current?.saleDailyPrice)
  const daily = Number(form.dailyPrice)
  if (!current || current.saleDailyPrice === '' || !Number.isFinite(sale) || !Number.isFinite(daily) || sale >= daily) {
    return null
  }
  return weeklyPriceFromDaily(
    sale,
    form.saleKeepLongStayLess ? (Number(form.longStayLess) || 0) : 0,
    Number(form.longStayMinDays) || 3,
  )
})

function addDailySale() {
  form.dailySales.push({
    uuid: '',
    persisted: false,
    saleDailyPrice: '',
    startsAt: earliestNewDailySaleStartLocal(form.dailySales),
    endsAt: '',
    saleBadge: '',
  })
}

function dailySaleStartMin(sale: { persisted: boolean }, index: number) {
  return sale.persisted ? undefined : earliestNewDailySaleStartLocal(form.dailySales.filter((_, saleIndex) => saleIndex !== index))
}

function removeDailySale(index: number) {
  form.dailySales.splice(index, 1)
}

function dailySaleStatus(sale: { startsAt: string, endsAt: string }) {
  const starts = Date.parse(sale.startsAt)
  const ends = Date.parse(sale.endsAt)
  const now = Date.now()
  if (!Number.isFinite(starts) || !Number.isFinite(ends)) {
    return 'Set the start and end.'
  }
  if (now < starts) {
    return 'Scheduled'
  }
  if (now >= ends) {
    return 'Ended'
  }
  return 'On now'
}

function parseSpecifications(value: string) {
  const entries = value.split('\n').map(line => line.trim()).filter(Boolean)
  return Object.fromEntries(entries.map((line) => {
    const [key, ...rest] = line.split(':')
    return [key.trim(), rest.join(':').trim()]
  }).filter(([key, value]) => key && value))
}

async function onSubmit() {
  formError.value = ''
  errors.value = {}

  const { accessories, specifications, hideOnStorefront, ...fields } = form
  const parsed = productInputSchema.safeParse({
    ...fields,
    dailySales: form.dailySales
      .filter(sale => sale.saleDailyPrice !== '' && sale.startsAt && sale.endsAt)
      .map(sale => ({
        ...(sale.uuid ? { uuid: sale.uuid } : {}),
        saleDailyPrice: sale.saleDailyPrice,
        startsAt: sale.startsAt,
        endsAt: sale.endsAt,
        saleBadge: sale.saleBadge === '' ? null : sale.saleBadge,
      })),
    saleBadge: form.saleBadge === '' ? null : form.saleBadge,
    saleHourlyPrice: form.hourlyEnabled && form.saleHourlyPrice !== '' ? form.saleHourlyPrice : null,
    saleHourlyEndsAt: form.hourlyEnabled && form.saleHourlyEndsAt !== '' ? form.saleHourlyEndsAt : null,
    weeklyPrice: weeklyPriceFromDaily(
      Number(form.dailyPrice) || 0,
      Number(form.longStayLess) || 0,
      Number(form.longStayMinDays) || 3,
    ),
    monthlyPrice: form.monthlyPrice === '' ? null : form.monthlyPrice,
    hourlyPrice: form.hourlyPrice === '' ? null : form.hourlyPrice,
    hourlyLateFee: form.hourlyLateFee === '' ? 0 : form.hourlyLateFee,
    replacementValue: form.replacementValue === '' ? null : form.replacementValue,
    hiddenPriceFields: PRICE_FIELD_KEYS.filter(key => hideOnStorefront[key]),
    includedAccessories: accessories.split(',').map(item => item.trim()).filter(Boolean),
    specifications: parseSpecifications(specifications),
    rentalRules: form.rentalRules,
    modelPath: form.modelPath,
  })

  if (!parsed.success) {
    errors.value = fieldErrors(parsed.error)
    formError.value = parsed.error.issues[0]?.message || 'Please check the submitted information.'
    return
  }

  const startError = dailySaleStartError(
    parsed.data.dailySales,
    props.product?.dailySales?.length
      ? props.product.dailySales
      : (props.product?.saleStartsAt
          ? [{ startsAt: props.product.saleStartsAt }]
          : []),
  )
  if (startError) {
    errors.value = { dailySales: startError }
    formError.value = startError
    return
  }

  pending.value = true

  try {
    const result = props.product
      ? await $fetch<PublicProduct>(`/api/admin/products/${props.product.uuid}`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: parsed.data,
        })
      : await $fetch<PublicProduct>('/api/admin/products', {
          method: 'POST',
          headers: authHeaders(),
          body: parsed.data,
        })

    if (addonCatalog.value?.ready) {
      await $fetch(`/api/admin/products/${result.uuid}/addons`, {
        method: 'PUT',
        headers: authHeaders(),
        body: { addonUuids: selectedAddonUuids.value },
      })
    }

    toast.add({ title: 'Product saved', color: 'success' })
    emit('saved', result.uuid)
  }
  catch (error) {
    const payload = typeof error === 'object' && error && 'data' in error
      ? (error as { data?: { message?: string } }).data
      : null
    formError.value = payload?.message || 'We could not save that product.'
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <form
    class="space-y-8"
    method="post"
    @submit.prevent="onSubmit"
  >
    <AuthAlert
      v-if="formError"
      :description="formError"
    />

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <h3 class="text-sm font-medium text-stone-900">
        Details
      </h3>
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Name</span>
          <UInput
            v-model="form.name"
            :disabled="pending"
          />
          <span
            v-if="errors.name"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.name }}</span>
          <span class="mt-1 block text-xs text-stone-500">
            Public URL uses this name: /products/{{ slugify(form.name) || 'item' }}
          </span>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Category</span>
          <select
            v-model="form.categoryUuid"
            class="w-full rounded-md border border-stone-200 bg-white px-3 py-2"
            :disabled="pending"
          >
            <option
              disabled
              value=""
            >
              Select category
            </option>
            <option
              v-for="category in categories"
              :key="category.uuid"
              :value="category.uuid"
            >
              {{ category.name }}
            </option>
          </select>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Status</span>
          <select
            v-model="form.status"
            class="w-full rounded-md border border-stone-200 bg-white px-3 py-2"
            :disabled="pending"
          >
            <option
              v-for="item in PRODUCT_STATUSES"
              :key="item"
              :value="item"
            >
              {{ item === 'coming_soon' ? 'Available soon' : item.replaceAll('_', ' ') }}
            </option>
          </select>
        </label>
        <label class="block text-sm sm:col-span-2">
          <span class="mb-1.5 block text-stone-700">Short description</span>
          <UInput
            v-model="form.shortDescription"
            :disabled="pending"
          />
          <span class="mt-1 block text-xs text-stone-500">
            Used on catalog cards, not the product page kit section.
          </span>
        </label>
        <label class="flex items-center gap-2 text-sm text-stone-700">
          <input
            v-model="form.isFeatured"
            type="checkbox"
            :disabled="pending"
          >
          Featured product
        </label>
      </div>
    </section>

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <h3 class="text-sm font-medium text-stone-900">
        Pricing
      </h3>
      <p class="mt-1 text-sm text-stone-500">
        Amounts stay in PHP and still apply to quotes. Hide a field to keep it off the public catalog.
      </p>
      <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          v-for="field in [
            ['dailyPrice', 'daily', 'Daily (₱)'],
            ['monthlyPrice', 'monthly', 'Monthly (₱)'],
            ['depositAmount', 'deposit', 'Deposit (₱)'],
            ['lateFee', 'lateFee', 'Late fee (₱)'],
            ['replacementValue', 'replacementValue', 'Replacement value (₱)'],
          ] as const"
          :key="field[0]"
          class="text-sm"
        >
          <div class="mb-1.5 flex flex-wrap items-center gap-2">
            <label
              class="text-stone-700"
              :for="`price-${field[0]}`"
            >{{ field[2] }}</label>
            <label class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
              <input
                v-model="form.hideOnStorefront[field[1]]"
                type="checkbox"
                :disabled="pending"
              >
              Hide
            </label>
          </div>
          <UInput
            :id="`price-${field[0]}`"
            v-model="form[field[0]]"
            type="number"
            min="0"
            step="0.01"
            :disabled="pending"
          />
          <span
            v-if="errors[field[0]]"
            class="mt-1 block text-xs text-red-700"
          >{{ errors[field[0]] }}</span>
        </div>
        <div class="text-sm">
          <div class="mb-1.5 flex flex-wrap items-center gap-2">
            <span class="text-stone-700">Weekly (₱)</span>
            <label class="inline-flex items-center gap-1 rounded-md bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">
              <input
                v-model="form.hideOnStorefront.weekly"
                type="checkbox"
                :disabled="pending"
              >
              Hide
            </label>
          </div>
          <UInput
            :model-value="calculatedWeekly"
            type="number"
            disabled
          />
          <span class="mt-1 block text-xs text-stone-500">
            Calculated as 7 days of the daily price, less Less per day when a week reaches Apply from this many days.
            <template v-if="calculatedSaleWeekly !== null">
              While the daily sale is on, customers see
              <span class="line-through">{{ formatMoney(calculatedWeekly) }}</span>
              {{ formatMoney(calculatedSaleWeekly) }} per week.
            </template>
            <template v-else>
              It follows the daily price, including when a daily sale is on.
            </template>
          </span>
        </div>
      </div>
      <div class="mt-4 rounded-lg border border-stone-200 p-4">
        <h4 class="text-sm font-medium text-stone-900">
          Daily sale
        </h4>
        <p class="mt-1 text-xs text-stone-500">
          Schedule one or more daily sales. Each sale has its own price, start, and end. The hourly sale is separate. While a daily sale is on, the catalog crosses out the real daily price and daily bookings use that sale price. Between sales, and after the last end, the real daily price is charged again. Sales cannot overlap, and a sale cannot start at the end of another sale. A new start cannot be in the past, and it cannot fall on a day that already has a daily sale running. Times are Asia/Manila.
        </p>
        <div
          v-for="(sale, index) in form.dailySales"
          :key="sale.uuid || `new-${index}`"
          class="mt-3 rounded-lg border border-stone-200 p-3"
        >
          <div class="mb-2 flex items-center justify-between gap-2">
            <p class="text-xs font-medium text-stone-600">
              Daily sale {{ index + 1 }} · {{ dailySaleStatus(sale) }}
            </p>
            <UButton
              type="button"
              color="neutral"
              variant="ghost"
              size="xs"
              :disabled="pending"
              @click="removeDailySale(index)"
            >
              Remove
            </UButton>
          </div>
          <div class="grid gap-3 sm:grid-cols-3">
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Sale price (₱)</span>
              <UInput
                v-model="sale.saleDailyPrice"
                type="number"
                min="0"
                step="0.01"
                :disabled="pending"
              />
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Starts</span>
              <UInput
                v-model="sale.startsAt"
                type="datetime-local"
                :min="dailySaleStartMin(sale, index)"
                :disabled="pending"
              />
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Ends</span>
              <UInput
                v-model="sale.endsAt"
                type="datetime-local"
                :disabled="pending"
              />
            </label>
          </div>
          <label class="mt-3 block text-sm sm:max-w-xs">
            <span class="mb-1.5 block text-stone-700">Sale badge text</span>
            <UInput
              v-model="sale.saleBadge"
              maxlength="24"
              placeholder="Sale"
              :disabled="pending"
            />
            <span class="mt-1 block text-xs text-stone-500">
              Shown on the storefront while this daily sale is on. Leave blank for Sale.
            </span>
          </label>
        </div>
        <p
          v-if="errors.dailySales"
          class="mt-2 text-xs text-red-700"
        >
          {{ errors.dailySales }}
        </p>
        <UButton
          type="button"
          class="mt-3"
          color="neutral"
          variant="outline"
          size="sm"
          :disabled="pending || form.dailySales.length >= 12"
          @click="addDailySale"
        >
          Add daily sale
        </UButton>
        <label class="mt-3 flex items-start gap-2 text-sm text-stone-700">
          <input
            v-model="form.saleKeepLongStayLess"
            type="checkbox"
            class="mt-1"
            :disabled="pending"
          >
          <span>Still apply Less per day during the daily sale</span>
        </label>
        <p class="mt-1 text-xs text-stone-500">
          When this box is unchecked, Less per day is skipped while the daily sale is on. After the daily sale ends, Less per day applies again as usual.
        </p>
        <p
          v-if="props.product?.saleActive"
          class="mt-2 text-xs text-stone-600"
        >
          Daily sale is on. Customers see
          <span class="line-through">{{ formatMoney(props.product.dailyPrice) }}</span>
          {{ formatMoney(props.product.effectiveDailyPrice) }} per day.
        </p>
        <p
          v-else-if="props.product?.dailySales?.some(sale => Date.parse(sale.startsAt) > Date.now())"
          class="mt-2 text-xs text-stone-600"
        >
          Next daily sale starts {{ formatBusinessDateTime(props.product.dailySales.find(sale => Date.parse(sale.startsAt) > Date.now())?.startsAt) }}.
        </p>
        <p
          v-else-if="props.product?.saleEndsAt"
          class="mt-2 text-xs text-stone-600"
        >
          This daily sale has ended. The real daily price is charged again.
        </p>
      </div>
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Less per day (₱)</span>
          <UInput
            v-model="form.longStayLess"
            type="number"
            min="0"
            step="0.01"
            :disabled="pending"
          />
          <span
            v-if="errors.longStayLess"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.longStayLess }}</span>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Apply from this many days</span>
          <UInput
            v-model="form.longStayMinDays"
            type="number"
            min="1"
            step="1"
            :disabled="pending"
          />
          <span
            v-if="errors.longStayMinDays"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.longStayMinDays }}</span>
        </label>
      </div>
      <div class="mt-4 rounded-lg border border-stone-200 p-4">
        <label class="flex items-center gap-2 text-sm text-stone-700">
          <input
            v-model="form.hourlyEnabled"
            type="checkbox"
            :disabled="pending"
          >
          Allow hourly rental
        </label>
        <p class="mt-1 text-xs text-stone-500">
          Only this equipment can be booked by the hour. The customer picks the hours, and the rent is this rate times those hours.
        </p>
        <label class="mt-3 block text-sm">
          <span class="mb-1.5 block text-stone-700">Hourly rate (₱)</span>
          <UInput
            v-model="form.hourlyPrice"
            class="w-full sm:max-w-xs"
            type="number"
            min="0"
            step="0.01"
            :disabled="pending || !form.hourlyEnabled"
          />
          <span
            v-if="errors.hourlyPrice"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.hourlyPrice }}</span>
        </label>
        <div class="mt-4 rounded-lg border border-stone-200 p-4">
          <h4 class="text-sm font-medium text-stone-900">
            Hourly sale
          </h4>
          <p class="mt-1 text-xs text-stone-500">
            Set an hourly sale price lower than the real hourly rate, and when that hourly sale ends. This is separate from the daily sale. While it is on, the catalog crosses out the real hourly price and hourly bookings use the sale price. After that time the real hourly rate is charged again. Leave the hourly sale price empty to end the hourly sale now. Times are Asia/Manila.
          </p>
          <div class="mt-3 grid gap-4 sm:grid-cols-2">
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Hourly sale price (₱)</span>
              <UInput
                v-model="form.saleHourlyPrice"
                type="number"
                min="0"
                step="0.01"
                :disabled="pending || !form.hourlyEnabled"
              />
              <span
                v-if="errors.saleHourlyPrice"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.saleHourlyPrice }}</span>
            </label>
            <label class="block text-sm">
              <span class="mb-1.5 block text-stone-700">Hourly sale ends</span>
              <UInput
                v-model="form.saleHourlyEndsAt"
                type="datetime-local"
                :disabled="pending || !form.hourlyEnabled"
              />
              <span
                v-if="errors.saleHourlyEndsAt"
                class="mt-1 block text-xs text-red-700"
              >{{ errors.saleHourlyEndsAt }}</span>
            </label>
          </div>
          <label class="mt-3 block text-sm sm:max-w-xs">
            <span class="mb-1.5 block text-stone-700">Sale badge text</span>
            <UInput
              v-model="form.saleBadge"
              maxlength="24"
              placeholder="Sale"
              :disabled="pending || !form.hourlyEnabled"
            />
            <span class="mt-1 block text-xs text-stone-500">
              Shown on the storefront when the hourly sale is on and no daily sale is on. Leave blank for Sale.
            </span>
            <span
              v-if="errors.saleBadge"
              class="mt-1 block text-xs text-red-700"
            >{{ errors.saleBadge }}</span>
          </label>
          <label class="mt-3 flex items-start gap-2 text-sm text-stone-700">
            <input
              v-model="form.saleKeepHourlyDiscount"
              type="checkbox"
              class="mt-1"
              :disabled="pending || !form.hourlyEnabled"
            >
            <span>Still apply Hourly discount during the hourly sale</span>
          </label>
          <p class="mt-1 text-xs text-stone-500">
            When this box is unchecked, the hourly discount is skipped while the hourly sale is on. After the hourly sale ends, the hourly discount applies again as usual.
          </p>
          <p
            v-if="props.product?.hourlySaleActive && props.product.hourlyPrice !== null && props.product.effectiveHourlyPrice !== null"
            class="mt-2 text-xs text-stone-600"
          >
            Hourly sale is on. Customers see
            <span class="line-through">{{ formatMoney(props.product.hourlyPrice) }}</span>
            {{ formatMoney(props.product.effectiveHourlyPrice) }} per hour.
          </p>
          <p
            v-else-if="props.product?.saleHourlyEndsAt"
            class="mt-2 text-xs text-stone-600"
          >
            This hourly sale has ended. The real hourly rate is charged again.
          </p>
        </div>
        <label class="mt-3 block text-sm">
          <span class="mb-1.5 block text-stone-700">Hourly late fee (₱)</span>
          <UInput
            v-model="form.hourlyLateFee"
            class="w-full sm:max-w-xs"
            type="number"
            min="0"
            step="0.01"
            :disabled="pending || !form.hourlyEnabled"
          />
          <span class="mt-1 block text-xs text-stone-500">
            Charged for each hour an hourly booking is returned late, including a part of an hour. Daily bookings keep the late fee above.
          </span>
          <span
            v-if="errors.hourlyLateFee"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.hourlyLateFee }}</span>
        </label>
        <fieldset class="mt-4 space-y-3">
          <legend class="text-sm text-stone-700">
            Hourly discount
          </legend>
          <div class="flex flex-col gap-2 text-sm text-stone-700">
            <label class="flex items-center gap-2">
              <input
                v-model="form.hourlyDiscount"
                type="radio"
                value="none"
                :disabled="pending || !form.hourlyEnabled"
              >
              No hourly discount
            </label>
            <label class="flex items-center gap-2">
              <input
                v-model="form.hourlyDiscount"
                type="radio"
                value="per_hour"
                :disabled="pending || !form.hourlyEnabled"
              >
              Less per hour
            </label>
            <label class="flex items-center gap-2">
              <input
                v-model="form.hourlyDiscount"
                type="radio"
                value="hours"
                :disabled="pending || !form.hourlyEnabled"
              >
              Number of hours off
            </label>
          </div>
          <label
            v-if="form.hourlyDiscount === 'per_hour'"
            class="block text-sm"
          >
            <span class="mb-1.5 block text-stone-700">Less per hour (₱)</span>
            <UInput
              v-model="form.hourlyLess"
              class="w-full sm:max-w-xs"
              type="number"
              min="0"
              step="0.01"
              :disabled="pending || !form.hourlyEnabled"
            />
            <span class="mt-1 block text-xs text-stone-500">
              Taken off each hour of the booking, for each unit, once the minimum hours is reached.
            </span>
            <span
              v-if="errors.hourlyLess"
              class="mt-1 block text-xs text-red-700"
            >{{ errors.hourlyLess }}</span>
          </label>
          <label
            v-else-if="form.hourlyDiscount === 'hours'"
            class="block text-sm"
          >
            <span class="mb-1.5 block text-stone-700">Hours off</span>
            <UInput
              v-model="form.hourlyLessHours"
              class="w-full sm:max-w-xs"
              type="number"
              min="1"
              max="24"
              step="1"
              :disabled="pending || !form.hourlyEnabled"
            />
            <span class="mt-1 block text-xs text-stone-500">
              That many hours of the hourly rate are taken off, for each unit, once the minimum hours is reached.
            </span>
            <span
              v-if="errors.hourlyLessHours"
              class="mt-1 block text-xs text-red-700"
            >{{ errors.hourlyLessHours }}</span>
          </label>
          <label
            v-if="form.hourlyDiscount !== 'none'"
            class="block text-sm"
          >
            <span class="mb-1.5 block text-stone-700">Minimum hours</span>
            <UInput
              v-model="form.hourlyLessMinHours"
              class="w-full sm:max-w-xs"
              type="number"
              min="1"
              max="24"
              step="1"
              :disabled="pending || !form.hourlyEnabled"
            />
            <span class="mt-1 block text-xs text-stone-500">
              The booking must be at least this many hours. A shorter booking pays the full hourly rate.
            </span>
            <span
              v-if="errors.hourlyLessMinHours"
              class="mt-1 block text-xs text-red-700"
            >{{ errors.hourlyLessMinHours }}</span>
          </label>
        </fieldset>
      </div>
      <p class="mt-2 text-xs text-stone-500">
        Set the less to 0 to turn it off. Otherwise a booking that reaches the day count is reduced by the less times the days, for each unit. A ₱100 less from 3 days removes ₱300 on one unit. The deposit is not reduced. This daily less does not apply to an hourly booking.
      </p>
      <label class="mt-4 block text-sm">
        <span class="mb-1.5 block text-stone-700">Commission per day (₱)</span>
        <UInput
          v-model="form.commissionPerDay"
          class="w-full sm:max-w-xs"
          type="number"
          min="0"
          step="0.01"
          :disabled="pending"
        />
        <span
          v-if="errors.commissionPerDay"
          class="mt-1 block text-xs text-red-700"
        >{{ errors.commissionPerDay }}</span>
        <span class="mt-1 block text-xs text-stone-500">
          What a commissioner earns per day for each unit of this equipment. That total is recorded as an expense when they book. A device assigned to a commissioner storefront does not use this rate.
        </span>
      </label>
      <label class="mt-4 block text-sm">
        <span class="mb-1.5 block text-stone-700">Commissioner price (₱)</span>
        <UInput
          v-model="form.commissionerDailyPrice"
          class="w-full sm:max-w-xs"
          type="number"
          min="0"
          step="0.01"
          :disabled="pending"
        />
        <span
          v-if="errors.commissionerDailyPrice"
          class="mt-1 block text-xs text-red-700"
        >{{ errors.commissionerDailyPrice }}</span>
        <span class="mt-1 block text-xs text-stone-500">
          The lowest daily price a commissioner can post for a device you assign to them. The shop keeps this amount. The commissioner keeps anything they charge above it. Set 0 until a device is assigned.
        </span>
      </label>
    </section>

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <h3 class="text-sm font-medium text-stone-900">
        Inventory
      </h3>
      <div class="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label
          v-for="field in [
            ['quantity', 'Total'],
            ['reservedQuantity', 'Reserved'],
            ['rentedQuantity', 'Rented'],
            ['damagedQuantity', 'Damaged'],
            ['maintenanceQuantity', 'Maintenance'],
            ['lostQuantity', 'Lost'],
          ] as const"
          :key="field[0]"
          class="block text-sm"
        >
          <span class="mb-1.5 block text-stone-700">{{ field[1] }}</span>
          <UInput
            v-model="form[field[0]]"
            type="number"
            min="0"
            :disabled="pending"
          />
        </label>
      </div>
    </section>

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 class="text-sm font-medium text-stone-900">
            Booking add-ons
          </h3>
          <p class="mt-1 text-sm text-stone-500">
            Link paid extras customers can request with this kit. Manage the catalog under Add-ons.
          </p>
        </div>
        <UButton
          to="/admin/addons"
          color="neutral"
          variant="outline"
          size="sm"
        >
          Manage add-ons
        </UButton>
      </div>
      <p
        v-if="addonCatalog && !addonCatalog.ready"
        class="mt-4 text-sm text-stone-600"
      >
        Paste the add-ons SQL in Supabase before linking.
      </p>
      <ul
        v-else-if="addonChoices.length"
        class="mt-4 space-y-2"
      >
        <li
          v-for="group in addonChoiceGroups"
          :key="group.key"
        >
          <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-stone-200 px-3 py-2 text-sm">
            <input
              type="checkbox"
              class="mt-1"
              :checked="isAddonGroupSelected(group.members)"
              :disabled="pending"
              @change="toggleAddonGroup(group.members, ($event.target as HTMLInputElement).checked)"
            >
            <span class="min-w-0">
              <span class="block font-medium text-stone-900">
                {{ addonGroupName(group.members) }}
              </span>
              <span class="mt-0.5 block text-stone-600">
                {{ formatMoney(addonGroupPrice(group.members)) }}
                · {{ addonGroupAvailable(group.members) }} available
                · {{ addonGroupBookable(group.members) ? 'On bookings' : 'Off bookings' }}
              </span>
            </span>
          </label>
        </li>
      </ul>
      <p
        v-else
        class="mt-4 text-sm text-stone-600"
      >
        No active add-ons yet. Create them on the Add-ons page, then come back to bind them here.
      </p>
    </section>

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <h3 class="text-sm font-medium text-stone-900">
        Product page copy
      </h3>
      <p class="mt-1 text-sm text-stone-500">
        These fields are what customers see under About this kit, Specifications, Included accessories, and Rental rules.
      </p>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">About this kit</span>
          <UTextarea
            v-model="form.description"
            :rows="5"
            :disabled="pending"
          />
          <span
            v-if="errors.description"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.description }}</span>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Specifications</span>
          <UTextarea
            v-model="form.specifications"
            :rows="4"
            placeholder="video: 4K60"
            :disabled="pending"
          />
          <span class="mt-1 block text-xs text-stone-500">
            One specification per line as name: value.
          </span>
          <span
            v-if="errors.specifications"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.specifications }}</span>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Included accessories</span>
          <UInput
            v-model="form.accessories"
            placeholder="Battery x2, Charger, Strap"
            :disabled="pending"
          />
          <span class="mt-1 block text-xs text-stone-500">
            Separate items with commas.
          </span>
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Rental rules</span>
          <UTextarea
            v-model="form.rentalRules"
            :rows="3"
            :disabled="pending"
          />
          <span
            v-if="errors.rentalRules"
            class="mt-1 block text-xs text-red-700"
          >{{ errors.rentalRules }}</span>
        </label>
      </div>
    </section>

    <section class="rounded-xl border border-stone-200 bg-white p-5">
      <h3 class="text-sm font-medium text-stone-900">
        Condition and model
      </h3>
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">Condition</span>
          <UInput
            v-model="form.condition"
            :disabled="pending"
          />
        </label>
        <label class="block text-sm">
          <span class="mb-1.5 block text-stone-700">3D model path</span>
          <UInput
            v-model="form.modelPath"
            placeholder="/models/starlink.glb"
            :disabled="pending"
          />
        </label>
      </div>
    </section>

    <UButton
      type="submit"
      class="w-full sm:w-auto"
      :loading="pending"
    >
      Save product
    </UButton>
  </form>
</template>
