<script setup lang="ts">
import { ChevronRight } from '@lucide/vue';

/**
 * Resource card = entry point only. Clicking it opens the full panel in a
 * dialog (same modal pattern as the workbench plugin); the drawer never
 * expands panel content inline and never nests a second drawer.
 */
const props = defineProps<{
  desc: string;
  title: string;
}>();

const emit = defineEmits<{
  open: [];
}>();
</script>

<template>
  <button
    type="button"
    :aria-label="props.title"
    class="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-lg border p-2.5 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
    @click="emit('open')"
  >
    <span class="min-w-0 flex-1">
      <span class="block text-xs font-semibold">{{ props.title }}</span>
      <span
        class="block truncate text-xs text-muted-foreground"
        :title="props.desc"
      >
        {{ props.desc }}
      </span>
    </span>
    <ChevronRight
      class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
  </button>
</template>
