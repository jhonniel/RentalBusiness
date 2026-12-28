<script setup lang="ts">
const props = defineProps<{
  status: string
  color?: 'success' | 'info' | 'warning' | 'error' | 'neutral'
}>()

const color = computed(() => {
  if (props.color) {
    return props.color
  }
  if (['active', 'available', 'paid', 'approved', 'completed', 'done'].includes(props.status)) {
    return 'success' as const
  }
  if (props.status === 'upcoming') {
    return 'info' as const
  }
  if (['draft', 'pending', 'hidden', 'coming_soon', 'reserved', 'rented', 'in_use', 'personal_use', 'in_merchant', 'maintenance', 'awaiting_payment', 'paused', 'scheduled', 'return'].includes(props.status)) {
    return 'warning' as const
  }
  if (['archived', 'lost', 'retired', 'damaged', 'cancelled', 'rejected', 'overdue', 'void', 'disabled', 'expired'].includes(props.status)) {
    return 'error' as const
  }
  return 'neutral' as const
})
</script>

<template>
  <UBadge
    :color="color"
    variant="subtle"
    class="w-fit max-w-full capitalize"
  >
    {{ status === 'coming_soon' ? 'available soon' : status.replaceAll('_', ' ') }}
  </UBadge>
</template>
