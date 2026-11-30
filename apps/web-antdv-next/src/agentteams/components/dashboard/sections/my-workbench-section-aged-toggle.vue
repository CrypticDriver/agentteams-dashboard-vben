<script setup lang="ts">
/**
 * 「另有 N 条更早待处理」的展开开关。待办不再被上限截断后，长期挂着
 * 没人答的条目会一直堆在这里；收起来只为了不让它淹没新一项，展开后仍然
 * 可以点进房间处理。
 *
 * 原版 my-workbench-section.tsx 内的 `AgedToggle`。
 */
import { ChevronDown, ChevronRight } from '@lucide/vue';

const props = defineProps<{
  count: number;
  expanded: boolean;
  timeoutLabel: string;
}>();

const emit = defineEmits<{
  /** 原版 `onToggle`。 */
  toggle: [];
}>();
</script>

<template>
  <button
    type="button"
    :aria-expanded="props.expanded"
    class="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground"
    @click="emit('toggle')"
  >
    <ChevronDown
      v-if="props.expanded"
      class="h-3 w-3 shrink-0"
      aria-hidden="true"
    />
    <ChevronRight v-else class="h-3 w-3 shrink-0" aria-hidden="true" />
    另有 {{ props.count }} 条更早待处理（超过 {{ props.timeoutLabel }}）
  </button>
</template>
