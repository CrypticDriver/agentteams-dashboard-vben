<script setup lang="ts">
// 产物树的一行（原 artifacts-section.tsx 内的 TreeRow）。
import type { Component } from 'vue';

const props = withDefaults(
  defineProps<{
    depth?: number;
    icon: Component;
    label: string;
    selected: boolean;
    trailing?: string;
  }>(),
  { depth: 0, trailing: undefined },
);

const emit = defineEmits<{
  /** 原版 `onClick`。 */
  click: [];
}>();
</script>

<template>
  <div
    :class="`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs cursor-pointer hover:bg-muted ${
      props.selected ? 'bg-muted font-medium' : ''
    }`"
    :style="{ marginLeft: `${props.depth * 12}px` }"
    @click="emit('click')"
  >
    <component
      :is="props.icon"
      class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
      aria-hidden="true"
    />
    <span class="truncate">{{ props.label }}</span>
    <span v-if="props.trailing" class="ml-auto text-xs text-muted-foreground">
      {{ props.trailing }}
    </span>
  </div>
</template>
