<script setup lang="ts">
import type {
  ChatSystemNotice,
  MessageListHandle,
  MessageListProps,
} from './MessageList';
import type { ScrollPanelHandle } from './ScrollPanel';

import { computed, shallowRef } from 'vue';

import { MessageSquare } from '@lucide/vue';

import { coalesceWorkerTurns } from '../grouper/AgentTurnGrouper';
import { buildGroupedMessages } from '../grouper/MainGrouper';
import { CHAT_COLUMN_CLASS } from '../layout';
import { EventTile } from '../views/EventTile';
import { toLocalDisplayMessage } from './MessageList';
import SystemNoticeItem from './MessageList-system-notice-item.vue';
import { buildTimelineItems } from './TimelinePanel';
import TimelinePanel from './TimelinePanel.vue';

/**
 * 消息列表：顶部分页状态 + 虚拟时间线 + 系统提示 + 本地在途消息。
 *
 * 对外接口（详见 `MessageList.ts` 的 `MessageListProps` / `MessageListHandle`）：
 * - 事件 `loadMore` / `atBottomChange(atBottom)` / `retryNotice(notice)` /
 *   `dismissNotice(notice)`（原版 `onLoadMore` / `onAtBottomChange` /
 *   `onRetryNotice` / `onDismissNotice`）；
 * - 其余 `onXxx` 是函数 prop，原样透传给 EventTile；
 * - `defineExpose({ scrollToBottom, scrollToIndex, scrollToItem, scrollToEvent })`。
 */
const props = withDefaults(defineProps<MessageListProps>(), {
  localMessages: () => [],
  notices: () => [],
});

const emit = defineEmits<{
  /** Called whenever the scroller enters or leaves the bottom position. */
  atBottomChange: [atBottom: boolean];
  dismissNotice: [notice: ChatSystemNotice];
  loadMore: [];
  retryNotice: [notice: ChatSystemNotice];
}>();

// Workers stream one turn as many Matrix events (placeholder, per-step
// notices, tool calls, final answer). Coalesce them first so the timeline
// shows one avatar + one process disclosure per turn instead of a strip of
// disconnected bubbles.
const displayMessages = computed(() => coalesceWorkerTurns(props.messages));
const grouped = computed(() => buildGroupedMessages(displayMessages.value));

// f5-1: timeline index space used by scrollToEvent. Same pure function and
// same inputs as TimelinePanel's internal computation (fold on chatIr.messages
// is identity; the read-marker splice is the only offset), so indexes here
// match what the panel actually renders.
const timelineItems = computed(() =>
  buildTimelineItems(grouped.value, props.readEventId),
);

// Top-edge pagination status: older messages are prepended at the top, so
// the spinner/button lives at the top instead of the footer (where it would
// fight with the latest messages at the bottom).
const HEADER_CLASS = `mx-auto flex w-full ${CHAT_COLUMN_CLASS} justify-center px-4 py-2`;

// f5-1: self-held inner ref — forwards every ScrollPanelHandle method and
// adds scrollToEvent over the timeline items.
const timelineRef = shallowRef<null | ScrollPanelHandle>(null);

defineExpose<MessageListHandle>({
  scrollToBottom: (options) => timelineRef.value?.scrollToBottom(options),
  scrollToIndex: (index) => timelineRef.value?.scrollToIndex(index),
  scrollToItem: (key) => timelineRef.value?.scrollToItem(key),
  scrollToEvent: (eventId) => {
    const index = timelineItems.value.findIndex(
      (item) =>
        item.kind === 'message' &&
        (item.gm.message.id === eventId ||
          item.gm.message.eventId === eventId ||
          (item.gm.message.sourceEventIds?.includes(eventId) ?? false)),
    );
    if (index === -1) return false;
    timelineRef.value?.scrollToIndex(index);
    return true;
  },
});
</script>

<template>
  <div class="flex flex-col h-full" :class="[props.class]">
    <div v-if="isFetchingNextPage" :class="HEADER_CLASS">
      <span class="text-xs text-muted-foreground animate-pulse">
        正在加载更早的消息...
      </span>
    </div>
    <div v-else-if="hasNextPage" :class="HEADER_CLASS">
      <button
        class="text-xs text-muted-foreground hover:text-foreground transition-colors"
        @click="emit('loadMore')"
      >
        加载更早消息
      </button>
    </div>
    <div v-else-if="grouped.length > 0" :class="HEADER_CLASS">
      <span class="text-xs text-muted-foreground/60">已经到最早的消息了</span>
    </div>
    <div v-else></div>
    <TimelinePanel
      ref="timelineRef"
      :items="grouped"
      :read-event-id="readEventId"
      :has-next-page="hasNextPage"
      :is-fetching-next-page="isFetchingNextPage"
      :loading="loading"
      @load-more="emit('loadMore')"
      @at-bottom-change="(atBottom) => emit('atBottomChange', atBottom)"
    >
      <template #itemContent="{ item: gm }">
        <EventTile
          v-if="gm"
          :key="gm.message.id"
          :_message="gm.message"
          :show-sender="gm.showSender"
          :is-continuation="gm.isContinuation"
          :on-reply="onReply"
          :on-copy="onCopy"
          :on-open-thread="onOpenThread"
          :on-edit="onEdit"
          :on-delete="onDelete"
          :on-resend="onResend"
          :on-cancel="onCancel"
          :on-send-confirmation="onSendConfirmation"
          :on-open-worker-files="onOpenWorkerFiles"
          :member-map="memberMap"
          :read-receipts="readReceipts"
          :current-user-id="currentUserId"
          :sender-status="senderStatusMap?.[gm.message.sender] ?? null"
          :on-open-worker-chats="onOpenWorkerChats"
        />
      </template>
      <template #emptyContent>
        <div
          class="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground"
        >
          <div
            class="w-12 h-12 rounded-full bg-muted flex items-center justify-center"
          >
            <MessageSquare
              class="w-6 h-6 text-muted-foreground/60"
              aria-hidden="true"
            />
          </div>
          <p class="text-sm">还没有消息</p>
          <p class="text-xs">发送第一条消息开始对话</p>
        </div>
      </template>
    </TimelinePanel>
    <!-- System notices (rate-limit / send failures) sit at the end of the
         message stream, above the composer, so they read as conversation
         entries while keeping the virtual list untouched. -->
    <div v-if="notices.length > 0" class="shrink-0">
      <SystemNoticeItem
        v-for="notice in notices"
        :key="notice.id"
        :notice="notice"
        @retry="(n) => emit('retryNotice', n)"
        @dismiss="(n) => emit('dismissNotice', n)"
      />
    </div>
    <!-- Locally tracked outbound messages (sending / failed) sit above the
         composer, outside the virtual list so they never fight with read
         markers or pagination. -->
    <div
      v-if="localMessages.length > 0"
      class="shrink-0 border-t border-border/40 bg-background/40"
    >
      <div
        v-for="local in localMessages"
        :key="local.clientId"
        :class="`mx-auto w-full ${CHAT_COLUMN_CLASS} px-4`"
      >
        <EventTile
          :_message="toLocalDisplayMessage(local)"
          show-sender
          :is-continuation="false"
          :on-delete="onDelete"
          :on-resend="onResend"
          :on-cancel="onCancel"
        />
      </div>
    </div>
  </div>
</template>
