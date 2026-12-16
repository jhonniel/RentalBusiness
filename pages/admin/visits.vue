<script setup lang="ts">
definePageMeta({
  layout: 'admin',
  middleware: 'admin',
})

await navigateTo({ path: '/admin/audit-logs', query: { tab: 'ips' } }, { replace: true })
</script>

<template>
  <div />
</template>
