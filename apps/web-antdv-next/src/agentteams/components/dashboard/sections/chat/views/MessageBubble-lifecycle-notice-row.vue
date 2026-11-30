<script setup lang="ts">
import type { WorkerLifecycleNotice } from '@/lib/chat-lifecycle-notice';

import { computed } from 'vue';

import { PauseCircle, PlayCircle } from '@lucide/vue';

import MessageTime from './MessageBubble-message-time.vue';

/**
 * Controller lifecycle announcements (worker container paused / resumed) are
 * status, not conversation: show a compact centered notice instead of a
 * sender bubble, while keeping the original text in the hover title.
 */
const props = defineProps<{
  notice: WorkerLifecycleNotice;
  timestamp: number;
}>();

const icon = computed(() =>
  props.notice.kind === 'paused' ? PauseCircle : PlayCircle,
);
const label = computed(() =>
  props.notice.kind === 'paused'
    ? '已自动暂停，指派任务后将自动恢复'
    : '已自动恢复',
);
</script>

<template>
  <div
    class="flex justify-center py-1"
    :data-lifecycle-notice="props.notice.kind"
  >
    <div
      role="status"
      :title="props.notice.body"
      class="flex max-w-[92%] items-start gap-1.5 rounded-md border border-border/40 bg-muted/30 px-2.5 py-1 text-xs leading-relaxed text-muted-foreground"
    >
      <component
        :is="icon"
        class="mt-[1px] h-3 w-3 shrink-0"
        aria-hidden="true"
      />
      <span class="min-w-0 break-words">
        <span
          class="font-medium text-foreground/80"
          v-text="`Worker ${props.notice.worker}`"
        ></span>
        {{ label }}
      </span>
      <MessageTime :timestamp="props.timestamp" />
    </div>
  </div>
</template>
