<script setup lang="ts">
import type { PublicAddonOffer } from '~/types/addon'
import { addonGroupName, groupAddonOffers } from '~/utils/addon'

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
const groups = computed(() => groupAddonOffers(props.offers))

function available(offer: PublicAddonOffer) {
  return props.availableOf ? props.availableOf(offer) : offer.available
}

function groupAvailable(members: PublicAddonOffer[]) {
  return Math.min(...members.map(member => available(member)))
}

function isChecked(members: PublicAddonOffer[]) {
  return members.some(member => (props.selected[member.uuid] ?? 0) > 0)
}

function isComplimentary(members: PublicAddonOffer[]) {
  return members.every(member => Boolean(props.complimentary[member.uuid]))
}

function setChecked(members: PublicAddonOffer[], checked: boolean, stock: number) {
  const next = { ...props.selected }
  const nextFree = { ...props.complimentary }
  for (const member of members) {
    next[member.uuid] = checked && stock > 0 ? 1 : 0
    if (!checked) {
      nextFree[member.uuid] = false
    }
  }
  emit('update:selected', next)
  if (!checked) {
    emit('update:complimentary', nextFree)
  }
}

function setComplimentary(members: PublicAddonOffer[], free: boolean) {
  const next = { ...props.complimentary }
  for (const member of members) {
    next[member.uuid] = free
  }
  emit('update:complimentary', next)
}

function groupPrice(members: PublicAddonOffer[]) {
  return members.reduce((sum, member) => sum + member.unitPrice, 0)
}
</script>

<template>
  <ul class="mt-4 space-y-3">
    <li
      v-for="group in groups"
      :key="group.key"
    >
      <div class="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          class="mt-1 size-4 rounded border-stone-300 text-lumen-700 focus:ring-lumen-600"
          :checked="isChecked(group.members)"
          :disabled="disabled || (!isChecked(group.members) && (groupAvailable(group.members) < 1 || !group.bookable))"
          :aria-label="`Add ${addonGroupName(group.members)}`"
          @change="setChecked(group.members, ($event.target as HTMLInputElement).checked, groupAvailable(group.members))"
        >
        <span class="flex min-w-0 flex-1 items-start gap-2">
          <span class="flex shrink-0 -space-x-2">
            <AddonImageThumb
              v-for="member in group.members"
              :key="member.uuid"
              :name="member.name"
              :image-url="member.imageUrl"
            />
          </span>
          <span class="min-w-0 flex-1">
            <span class="font-medium text-stone-900">{{ addonGroupName(group.members) }}</span>
            <span class="mt-0.5 block text-xs text-stone-500">
              <template v-if="groupPrice(group.members) > 0 && !(isChecked(group.members) && isComplimentary(group.members))">
                {{ formatMoney(group.unitPrice) }} flat
              </template>
              <template v-else>
                No charge
              </template>
              <template v-if="!group.bookable || groupAvailable(group.members) < 1">
                ·
                {{ isChecked(group.members) ? 'On this booking' : 'Not available' }}
              </template>
            </span>
            <span
              v-if="group.members.length > 1"
              class="mt-1 block text-xs text-stone-500"
            >
              These add-ons rent together.
            </span>
            <label
              v-if="isChecked(group.members) && groupPrice(group.members) > 0"
              class="mt-2 flex cursor-pointer items-center gap-2 text-xs text-stone-700"
            >
              <input
                type="checkbox"
                class="size-3.5 rounded border-stone-300 text-lumen-700 focus:ring-lumen-600"
                :checked="isComplimentary(group.members)"
                :disabled="disabled"
                @change="setComplimentary(group.members, ($event.target as HTMLInputElement).checked)"
              >
              Give this add-on for free
            </label>
          </span>
        </span>
      </div>
    </li>
  </ul>
</template>
