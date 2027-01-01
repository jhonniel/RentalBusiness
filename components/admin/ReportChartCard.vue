<script setup lang="ts">
withDefaults(defineProps<{
  title: string
  icon: string
  iconClass?: string
  description?: string
}>(), {
  iconClass: 'bg-sky-50 text-sky-700',
  description: '',
})
</script>

<template>
  <section class="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
    <div class="flex items-start gap-3">
      <span
        class="inline-flex size-8 shrink-0 items-center justify-center rounded-lg"
        :class="iconClass"
      >
        <UIcon
          :name="icon"
          class="size-4"
        />
      </span>
      <div class="min-w-0">
        <h3 class="text-sm font-semibold text-stone-900">
          {{ title }}
        </h3>
        <p
          v-if="description"
          class="mt-0.5 text-xs text-stone-500"
        >
          {{ description }}
        </p>
      </div>
    </div>
    <div class="mt-4">
      <slot />
    </div>
  </section>
</template>
