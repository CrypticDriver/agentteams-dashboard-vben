<script setup lang="ts">
import type { ChatSpec } from './worker-chats-panel';

import { Badge } from '@/components/ui/badge';
import { MessageSquare } from '@lucide/vue';

import { formatTs } from './worker-chats-panel';

const props = defineProps<{
  list: ChatSpec[];
}>();

const emit = defineEmits<{
  open: [chatId: string];
}>();
</script>

<template>
  <div class="space-y-1">
    <p
      v-if="props.list.length === 0"
      class="px-2 py-1 text-xs text-muted-foreground"
    >
      当前账号在此 Worker 的可见范围内没有会话（L2 仅自己所在房间）。
    </p>
    <button
      v-for="c in props.list"
      :key="c.id"
      type="button"
      class="flex w-full items-center gap-2 rounded-md border border-border/60 px-2 py-1.5 text-left hover:bg-muted/50"
      @click="emit('open', c.id)"
    >
      <MessageSquare
        class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <span class="truncate text-xs font-medium">
            {{ c.name || c.id.slice(0, 8) }}
          </span>
          <Badge v-if="c.pinned" variant="secondary" class="h-4 px-1 text-xs">
            置顶
          </Badge>
          <Badge
            v-if="c.archived"
            variant="outline"
            class="h-4 px-1 text-xs text-muted-foreground"
          >
            已归档
          </Badge>
        </div>
        <p class="truncate font-mono text-xs text-muted-foreground">
          {{ c.id }}{{ c.channel ? ` · ${c.channel}` : ''
          }}{{ c.updated_at ? ` · ${formatTs(c.updated_at)}` : '' }}
        </p>
      </div>
    </button>
  </div>
</template>
