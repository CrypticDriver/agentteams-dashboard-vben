<script setup lang="ts">
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    label?: string;
    /** Number of unread messages below the divider (locally computed). */
    unreadCount?: number;
  }>(),
  { label: '未读消息', unreadCount: undefined },
);

const displayLabel = computed(() =>
  typeof props.unreadCount === 'number' && props.unreadCount > 0
    ? `${props.label} · ${props.unreadCount} 条`
    : props.label,
);
</script>

<template>
  <div
    class="flex items-center gap-2 px-4 py-2 select-none"
    role="separator"
    :aria-label="displayLabel"
  >
    <div
      class="h-px flex-1 bg-gradient-to-r from-transparent to-primary/40"
    ></div>
    <span
      class="text-xs font-medium uppercase tracking-wider text-primary/50 whitespace-nowrap"
    >
      {{ displayLabel }}
    </span>
    <div
      class="h-px flex-1 bg-gradient-to-l from-transparent to-primary/40"
    ></div>
  </div>
</template>
