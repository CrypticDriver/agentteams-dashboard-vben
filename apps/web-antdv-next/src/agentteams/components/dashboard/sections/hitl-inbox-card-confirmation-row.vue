<script setup lang="ts">
// 原版 hitl-inbox-card.tsx 内的 `ConfirmationRow`。
// F2.1/F2.3：干预条目（带结构化提问）与工具审批二态分形态渲染；
// 点击都直达房间处理，收件箱与会话内卡片状态互通。
import type { HitlConfirmation } from '@/lib/hitl-inbox';

import { computed } from 'vue';

import { openChatRoom } from '@/lib/open-chat-room';
import { MessageSquare } from '@lucide/vue';

const props = defineProps<{ item: HitlConfirmation; roomLabel: string }>();

function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return `${Math.max(1, Math.floor(diff / 1000))}秒前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`;
  return `${Math.floor(diff / 86_400_000)}天前`;
}

const isIntervention = computed(() => Boolean(props.item.question));
</script>

<template>
  <button
    type="button"
    :class="`w-full text-left rounded-lg border px-3 py-2 transition-colors ${
      isIntervention
        ? 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10'
        : 'border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10'
    }`"
    @click="openChatRoom(props.item.roomId)"
  >
    <div class="flex items-center justify-between gap-2">
      <span class="text-sm font-medium truncate">
        {{ isIntervention ? '执行中提问 · ' : '工具审批 · '
        }}{{ isIntervention ? props.item.question : props.item.toolName }}
      </span>
      <span class="text-xs text-muted-foreground whitespace-nowrap">
        {{ formatRelativeTime(props.item.timestamp) }}
      </span>
    </div>
    <div class="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
      <MessageSquare class="w-3 h-3 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ props.roomLabel }}</span>
      <span v-if="props.item.triggeredBy" class="truncate">
        · {{ props.item.triggeredBy }}
      </span>
    </div>
  </button>
</template>
