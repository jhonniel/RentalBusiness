<script setup lang="ts">
import type { PublicAddonOffer } from '~/types/addon'

const props = defineProps<{
  offers: PublicAddonOffer[]
  selected: Record<string, number>
  complimentary: Record<string, boolean>
  disabled?: boolean
  availableOf?: (offer: PublicAddonOffer) => number
}>()

const emit = defineEmits<{
  'update:selected': [value: Record<string, number>]
  'update:complimentary': [value: Record<string, boolean>]
}>()

const { formatMoney } = useCurrency()

function available(offer: PublicAddonOffer) {
  return props.availableOf ? props.availableOf(offer) : offer.available
}

function isChecked(uuid: string) {
  return (props.selected[uuid] ?? 0) > 0
}

function setChecked(uuid: string, checked: boolean, stock: number) {
  emit('update:selected', {
    ...props.selected,
    [uuid]: checked && stock > 0 ? 1 : 0,
  })
  if (!checked && props.complimentary[uuid]) {
    emit('update:complimentary', {
      ...props.complimentary,
      [uuid]: false,
    })
  }
}

function setComplimentary(uuid: string, free: boolean) {
  emit('update:complimentary', {
    ...props.complimentary,
    [uuid]: free,
  })
}
</script>

<template>
  <ul class="mt-4 space-y-3">
    <li
      v-for="addon in offers"
      :key="addon.uuid"
    >
      <div class="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          class="mt-1 size-4 rounded border-stone-300 text-lumen-700 focus:ring-lumen-600"
          :checked="isChecked(addon.uuid)"
          :disabled="disabled || (!isChecked(addon.uuid) && available(addon) < 1)"
          :aria-label="`Add ${addon.name}`"
          @change="setChecked(addon.uuid, ($event.target as HTMLInputElement).checked, available(addon))"
        >
        <span class="flex min-w-0 flex-1 items-start gap-2">
          <AddonImageThumb
            :name="addon.name"
            :image-url="addon.imageUrl"
          />
          <span class="min-w-0 flex-1">
            <span class="font-medium text-stone-900">{{ addon.name }}</span>
            <span class="mt-0.5 block text-xs text-stone-500">
              <template v-if="addon.unitPrice > 0 && !(isChecked(addon.uuid) && complimentary[addon.uuid])">
                {{ formatMoney(addon.unitPrice) }} flat
              </template>
              <template v-else>
                No charge
              </template>
              <template v-if="!addon.bookable || available(addon) < 1">
                ·
                {{ isChecked(addon.uuid) ? 'On this booking' : 'Not available' }}
              </template>
            </span>
            <label
              v-if="isChecked(addon.uuid) && addon.unitPrice > 0"
              class="mt-2 flex cursor-pointer items-center gap-2 text-xs text-stone-700"
            >
              <input
                type="checkbox"
                class="size-3.5 rounded border-stone-300 text-lumen-700 focus:ring-lumen-600"
                :checked="Boolean(complimentary[addon.uuid])"
                :disabled="disabled"
                @change="setComplimentary(addon.uuid, ($event.target as HTMLInputElement).checked)"
              >
              Give this add-on for free
            </label>
          </span>
        </span>
      </div>
    </li>
  </ul>
</template>
