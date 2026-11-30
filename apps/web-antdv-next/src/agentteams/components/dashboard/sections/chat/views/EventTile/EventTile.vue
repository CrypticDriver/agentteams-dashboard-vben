<script setup lang="ts">
import type { EventTileProps } from './index';

import MessageBubble from '../MessageBubble.vue';

/** 时间线上的一条消息：原样把 props 透传给 MessageBubble（`_message` → `message`）。 */
const props = defineProps<EventTileProps>();
</script>

<template>
  <MessageBubble
    :message="props._message"
    :show-sender="props.showSender"
    :is-continuation="props.isContinuation"
    :on-reply="props.onReply"
    :on-copy="props.onCopy"
    :on-open-thread="props.onOpenThread"
    :on-edit="props.onEdit"
    :on-delete="props.onDelete"
    :on-resend="props.onResend"
    :on-cancel="props.onCancel"
    :on-send-confirmation="props.onSendConfirmation"
    :on-open-worker-files="props.onOpenWorkerFiles"
    :member-map="props.memberMap"
    :read-receipts="props.readReceipts"
    :current-user-id="props.currentUserId"
    :sender-status="props.senderStatus"
    :on-open-worker-chats="props.onOpenWorkerChats"
  />
</template>
