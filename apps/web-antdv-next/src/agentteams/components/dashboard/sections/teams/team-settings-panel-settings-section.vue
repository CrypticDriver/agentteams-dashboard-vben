<script setup lang="ts">
// 原 team-settings-panel.tsx 内部的 SettingsSection：可折叠分区（收起时不渲染
// 内容，与原版 `expanded && …` 一致——收起即卸载，分区内草稿随之丢弃）。
//
// 接口（对原版）：`onToggle` → `@toggle`。
import type { Component } from 'vue';

import { ChevronDown } from '@lucide/vue';

const props = defineProps<{
  expanded: boolean;
  icon: Component;
  title: string;
}>();

const emit = defineEmits<{
  toggle: [];
}>();
</script>

<template>
  <section class="min-w-0 rounded-lg border">
    <div class="flex min-w-0 items-center gap-1 pr-1.5">
      <button
        type="button"
        :aria-expanded="props.expanded"
        class="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 p-2.5 text-left text-xs font-semibold hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        @click="emit('toggle')"
      >
        <component
          :is="props.icon"
          class="size-4 shrink-0 text-muted-foreground"
          aria-hidden="true"
        />
        <span class="truncate">{{ props.title }}</span>
        <ChevronDown
          :class="`ml-auto size-3.5 shrink-0 transition-transform ${
            props.expanded ? 'rotate-180' : ''
          }`"
          aria-hidden="true"
        />
      </button>
    </div>
    <div v-if="props.expanded" class="min-w-0 border-t p-2.5">
      <slot></slot>
    </div>
  </section>
</template>
