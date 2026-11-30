<script setup lang="ts">
import type { ReplayTimelineProps } from './replay-timeline';

import { computed } from 'vue';

import MessageBubble from '@/components/dashboard/sections/chat/views/MessageBubble.vue';
import { assembleReplayTimeline } from '@/lib/replay/assemble-replay';
import { ShieldCheck } from '@lucide/vue';

import { auditTraceSuffix, buildReplayRows } from './replay-timeline';

const props = withDefaults(defineProps<ReplayTimelineProps>(), {
  auditEvents: () => [],
  highlightEventId: undefined,
});

const messages = computed(() => assembleReplayTimeline(props.events));

const rows = computed(() =>
  buildReplayRows(messages.value, props.auditEvents, props.highlightEventId),
);
</script>

<template>
  <div
    v-if="messages.length === 0"
    class="rounded-lg border border-border/60 bg-card/40 p-8 text-center text-sm text-muted-foreground"
  >
    该回放包中未包含可展示的时间线消息。
  </div>
  <div v-else class="space-y-3">
    <div
      v-for="row in rows"
      :id="row.anchorId"
      :key="row.key"
      class="transition-colors rounded-lg"
      :class="
        row.isHighlighted ? 'bg-primary/5 ring-1 ring-primary/30 p-1.5' : ''
      "
    >
      <!-- 只读回放模式下不提供编辑/重发/删除等修改回调 -->
      <MessageBubble
        :message="row.message"
        :show-sender="!row.isContinuation"
        :is-continuation="row.isContinuation"
        current-user-id=""
      />
      <div
        v-if="row.relatedAudit"
        class="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 border border-border/50 rounded-md px-2 py-0.5 w-fit"
      >
        <ShieldCheck
          class="h-3 w-3 text-status-done shrink-0"
          aria-hidden="true"
        />
        <span>
          审计追溯：<strong class="font-medium text-foreground">{{
            row.relatedAudit.actor ?? '系统'
          }}</strong>
          {{ auditTraceSuffix(row.relatedAudit) }}
        </span>
      </div>
    </div>
  </div>
</template>
