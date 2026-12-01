<script setup lang="ts">
import { computed, ref } from 'vue'

const props = defineProps<{ scope?: string; count?: number }>()
const key = computed(() => 'task-overdue-fold:' + props.scope)
function readOpen() {
  try { return localStorage.getItem(key.value) === 'open' } catch { return false }
}
const open = ref(readOpen())

function remember(event: Event) {
  const details = event.currentTarget as HTMLDetailsElement
  if (!details.isConnected) return
  open.value = details.open
  try { localStorage.setItem(key.value, open.value ? 'open' : 'closed') } catch {}
}
</script>

<template>
  <details class="mw-late-section" data-managed-overdue-fold :open="open" @toggle="remember">
    <summary>延期待办（{{count}}）</summary>
    <slot />
  </details>
</template>
