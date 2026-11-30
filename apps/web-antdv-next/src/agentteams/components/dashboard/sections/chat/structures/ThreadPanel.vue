<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import type { ConfirmationAnswerField } from '../confirmation-reply';

import { computed, ref } from 'vue';

import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  formatMatrixEvent,
  useMatrixEditMessage,
  useMatrixRedactMessage,
  useMatrixSendMessage,
  useMatrixThreadMessages,
} from '@/hooks/use-matrix';
import { useMatrixStore } from '@/lib/matrix-store';
import { Send } from '@lucide/vue';

import {
  buildAnswerContent,
  buildConfirmationReply,
} from '../confirmation-reply';
import { useImeGuard } from '../use-ime-guard';
import MessageBubble from '../views/MessageBubble.vue';

/** 话题 body（无面板外框）：根消息 + Matrix m.thread 回复 + 回复框。 */
const props = defineProps<{
  memberMap?: Record<string, string>;
  roomId: string;
  rootMessage: DisplayMessage;
  workerMatrixUserIds?: string[];
}>();

const userId = useMatrixStore((s) => s.userId);
const isLoggedIn = useMatrixStore((s) => s.isLoggedIn);
const inputValue = ref('');
const { isImeKey, onCompositionStart, onCompositionEnd } = useImeGuard();
const actionError = ref<null | string>(null);

const threadQuery = useMatrixThreadMessages(
  () => props.roomId,
  () => props.rootMessage.id,
);
const { isError: isThreadError, isLoading: isThreadLoading } = threadQuery;
const sendMutation = useMatrixSendMessage();
const {
  error: sendError,
  isError: isSendError,
  isPending: isSending,
} = sendMutation;
const editMutation = useMatrixEditMessage();
const redactMutation = useMatrixRedactMessage();

async function handleEdit(
  message: DisplayMessage,
  newContent: string,
): Promise<void> {
  if (!message.isMe) return;
  actionError.value = null;
  await editMutation.mutateAsync({
    roomId: props.roomId,
    eventId: message.eventId || message.id,
    body: newContent,
  });
}

function handleDelete(message: DisplayMessage): void {
  if (!message.isMe) return;
  // oxlint-disable-next-line no-alert -- 原版就是浏览器原生确认框（照留）
  if (!window.confirm('确定删除这条消息吗？此操作不可撤销。')) return;
  actionError.value = null;
  redactMutation.mutate(
    { roomId: props.roomId, eventId: message.eventId || message.id },
    {
      onError: (err) => {
        actionError.value = err.message;
      },
    },
  );
}

const replies = computed<DisplayMessage[]>(() => {
  const chunk = threadQuery.data.value?.chunk ?? [];
  const messages: DisplayMessage[] = [];
  for (const event of chunk) {
    const formatted = formatMatrixEvent(event, userId.value);
    if (formatted) messages.push(formatted);
  }
  return messages.toSorted((a, b) => a.timestamp - b.timestamp);
});

const rootSender = computed(
  () =>
    props.memberMap?.[props.rootMessage.sender] ??
    props.rootMessage.senderShort,
);

function handleSend(): void {
  const trimmed = inputValue.value.trim();
  if (!trimmed || !isLoggedIn.value || isSending.value) return;
  sendMutation.mutate({
    roomId: props.roomId,
    body: trimmed,
    relatesTo: { rel_type: 'm.thread', event_id: props.rootMessage.id },
  });
  inputValue.value = '';
}

function handleSendConfirmation(
  content: string,
  sender?: string,
  _eventId?: string,
  answer?: ConfirmationAnswerField,
): Promise<boolean> {
  if (!isLoggedIn.value || isSending.value) return Promise.resolve(false);
  const reply = buildConfirmationReply(
    content,
    sender,
    props.workerMatrixUserIds,
  );
  let formattedBody: string | undefined;
  if (reply.mentions?.length) {
    formattedBody = reply.content;
    for (const mention of reply.mentions) {
      const link = `<a href="https://matrix.to/#/${encodeURIComponent(mention.userId)}">${mention.displayName}</a>`;
      formattedBody = formattedBody.replaceAll(mention.placeholder, link);
    }
  }
  return new Promise<boolean>((resolve) => {
    sendMutation.mutate(
      {
        roomId: props.roomId,
        body: reply.content,
        formattedBody,
        extra: buildAnswerContent(answer),
        mentions: reply.mentions?.length
          ? { user_ids: reply.mentions.map((mention) => mention.userId) }
          : undefined,
        relatesTo: { rel_type: 'm.thread', event_id: props.rootMessage.id },
      },
      {
        onSuccess: () => resolve(true),
        onError: () => resolve(false),
      },
    );
  });
}

function handleKeyDown(e: KeyboardEvent): void {
  if (isImeKey(e)) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
}

// 原版是受控 textarea（onChange 在输入法组字期间也更新 state）；v-model 在组字期间
// 不更新，会让"发送"按钮的禁用态晚一拍，所以这里用 :value + @input 逐字对应。
function handleInput(e: Event): void {
  inputValue.value = (e.target as HTMLTextAreaElement).value;
}

function retryThread(): void {
  void threadQuery.refetch();
}

function isContinuationAt(index: number): boolean {
  const prev = replies.value[index - 1];
  const current = replies.value[index];
  return !!prev && !!current && prev.sender === current.sender;
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col overflow-hidden">
    <!-- Root summary; the tab strip already carries the panel title. -->
    <div class="shrink-0 border-b border-border px-3 py-2">
      <div class="flex min-w-0 items-start gap-2">
        <Avatar class="w-5 h-5 shrink-0">
          <div
            class="w-full h-full rounded-full flex items-center justify-center text-xs font-medium bg-muted text-muted-foreground"
          >
            {{ rootMessage.senderShort.slice(0, 2).toUpperCase() }}
          </div>
        </Avatar>
        <p class="text-xs text-muted-foreground min-w-0">
          <span class="font-medium text-foreground">{{ rootSender }}</span>
          <span class="block truncate">{{
            rootMessage.content.slice(0, 80)
          }}</span>
        </p>
      </div>
    </div>

    <!-- Messages: root + thread replies -->
    <div class="flex-1 overflow-y-auto custom-scrollbar min-h-0">
      <div v-if="actionError" class="px-3 py-1.5 text-xs text-red-500">
        {{ actionError }}
      </div>
      <MessageBubble
        :message="rootMessage"
        show-sender
        :is-continuation="false"
        :on-edit="handleEdit"
        :on-delete="handleDelete"
        :on-send-confirmation="handleSendConfirmation"
        :member-map="memberMap"
      />
      <div
        v-if="isThreadLoading"
        class="px-3 py-2 text-xs text-muted-foreground"
      >
        加载话题回复...
      </div>
      <div
        v-else-if="isThreadError"
        class="px-3 py-2 flex flex-col items-start gap-1.5"
      >
        <span class="text-xs text-red-500">话题加载失败</span>
        <Button
          size="sm"
          variant="ghost"
          class="h-6 px-2 text-xs"
          @click="retryThread"
        >
          重试
        </Button>
      </div>
      <div
        v-else-if="replies.length === 0"
        class="px-3 py-2 text-xs text-muted-foreground"
      >
        暂无回复，成为第一个回复的人
      </div>
      <template v-else>
        <MessageBubble
          v-for="(reply, idx) in replies"
          :key="reply.id"
          :message="reply"
          :show-sender="!isContinuationAt(idx)"
          :is-continuation="isContinuationAt(idx)"
          :on-edit="handleEdit"
          :on-delete="handleDelete"
          :on-send-confirmation="handleSendConfirmation"
          :member-map="memberMap"
        />
      </template>
      <div v-if="isSendError" class="px-3 py-1.5 text-xs text-red-500">
        发送失败: {{ sendError?.message }}
      </div>
    </div>

    <!-- Composer -->
    <div class="border-t border-border px-3 py-2 shrink-0 bg-card/20">
      <textarea
        :value="inputValue"
        :placeholder="
          isLoggedIn
            ? '回复此话题... (Enter 发送, Shift+Enter 换行)'
            : '请先登录后再回复'
        "
        :disabled="!isLoggedIn"
        rows="1"
        class="w-full resize-none rounded-lg border border-border bg-background/50 px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring min-h-[36px] max-h-[120px] placeholder:text-muted-foreground/50 disabled:opacity-50"
        @input="handleInput"
        @keydown="handleKeyDown"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
      ></textarea>
      <div class="flex items-center justify-between mt-1.5">
        <span class="text-xs text-muted-foreground">
          {{ replies.length }} 条回复
        </span>
        <Button
          size="sm"
          class="h-7 px-2.5"
          :disabled="!inputValue.trim() || !isLoggedIn || isSending"
          @click="handleSend"
        >
          <span v-if="isSending" class="animate-pulse">发送中</span>
          <template v-else>
            <Send class="w-3 h-3 mr-1" aria-hidden="true" />
            发送
          </template>
        </Button>
      </div>
    </div>
  </div>
</template>
