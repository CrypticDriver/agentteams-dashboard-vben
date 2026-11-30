<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import { MessagesSquare } from '@lucide/vue';

/** 原版 RoomContextPanel.tsx 里的文件内子组件 `ThreadList`（`onOpen` 是 `open(message)` 事件）。 */
defineProps<{
  memberMap?: Record<string, string>;
  roots: DisplayMessage[];
}>();

const emit = defineEmits<{ open: [message: DisplayMessage] }>();
</script>

<template>
  <div
    v-if="roots.length === 0"
    class="flex h-full flex-col items-center justify-center gap-2 p-6 text-center"
  >
    <MessagesSquare
      class="h-8 w-8 text-muted-foreground/50"
      aria-hidden="true"
    />
    <p class="text-xs font-medium">本空间暂无回复话题</p>
    <p class="text-xs leading-relaxed text-muted-foreground">
      在任意消息上使用「回复」开启话题，集中讨论同一项工作。
    </p>
  </div>

  <div v-else class="h-full space-y-1.5 overflow-y-auto custom-scrollbar p-2">
    <button
      v-for="root in roots"
      :key="root.id"
      type="button"
      class="w-full rounded-lg border border-border/60 px-2.5 py-2 text-left transition-colors hover:bg-accent/50"
      @click="emit('open', root)"
    >
      <span class="flex items-center justify-between gap-2">
        <span class="truncate text-xs font-medium">
          {{ memberMap?.[root.sender] ?? root.senderShort }}
        </span>
        <span class="shrink-0 font-mono text-xs text-muted-foreground">
          {{ root.replyCount }} 条回复
        </span>
      </span>
      <span class="mt-0.5 block truncate text-xs text-muted-foreground">
        {{ root.content.slice(0, 80) }}
      </span>
    </button>
  </div>
</template>
