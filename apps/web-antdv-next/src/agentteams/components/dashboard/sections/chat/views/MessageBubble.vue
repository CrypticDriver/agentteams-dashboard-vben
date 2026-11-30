<script setup lang="ts">
import type { ParsedA2uiBlock } from '@/lib/a2ui/parser';

import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from '../confirmation-reply';
import type { MessageBubbleProps } from './MessageBubble';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import WorkerSessionCornerDot from '@/components/worker-session-dot-corner.vue';
import { isMessageReadByOthers } from '@/hooks/use-matrix';
import { normalizeToBlocks } from '@/lib/a2ui/normalize';
import {
  isManagerSender,
  parseWorkerLifecycleNotice,
} from '@/lib/chat-lifecycle-notice';
import { recordToolCalls } from '@/lib/tool-call-counter';
import { Loader2 } from '@lucide/vue';

import A2uiMessage from '../a2ui-message.vue';
import AgentPresenceCard from '../agent-presence-card.vue';
import AttachmentCard from '../attachment-card.vue';
import ConfirmationCard from '../confirmation-card.vue';
import InterventionCard from '../intervention-card.vue';
import MarkdownMessage from '../markdown-message.vue';
import ReviewReportCard from '../review-report-card.vue';
import RunEndingNote from '../run-ending-note.vue';
import StreamingCard from '../streaming-card.vue';
import ThinkingCard from '../thinking-card.vue';
import { useImeGuard } from '../use-ime-guard';
import FileRefChips from './file-ref-chips.vue';
import {
  buildProcessSegments,
  ICON_PATHS,
  resolveBlockView,
  senderPalette,
} from './MessageBubble';
import ActionButton from './MessageBubble-action-button.vue';
import AvatarWithInitials from './MessageBubble-avatar-with-initials.vue';
import MessageCopyAction from './MessageBubble-copy-action.vue';
import DeliveryTicks from './MessageBubble-delivery-ticks.vue';
import LifecycleNoticeRow from './MessageBubble-lifecycle-notice-row.vue';
import MessageTime from './MessageBubble-message-time.vue';
import TurnStateNote from './MessageBubble-turn-state-note.vue';
import RunProcessDisclosure from './run-process-disclosure.vue';
import { ToolCallView } from './toolcalls';
import WorkflowCard from './workflow-card.vue';

const props = defineProps<MessageBubbleProps>();

const isHovered = ref(false);
const ime = useImeGuard();
const showActions = ref(false);
const isEditing = ref(false);
const editValue = ref('');
const editError = ref<null | string>(null);

const showAvatar = computed(() => !props.isContinuation && props.showSender);

// Sender identity, resolved with priority: owning worker name → room member
// display name → MXID localpart. In team rooms several workers talk in the
// same conversation, so surfacing the worker identity (name + runtime badge
// + stable color) is what makes messages distinguishable.
const senderLabel = computed(
  () =>
    props.message.workerName ||
    props.memberMap?.[props.message.sender] ||
    props.senderShort ||
    props.message.senderShort,
);
const senderColor = computed(() => senderPalette(props.message.sender).name);

// The manager bot's container lifecycle lines are rendered as a status
// notice rather than a conversation bubble.
const lifecycleNotice = computed(() => {
  if (props.message.isMe || props.message.isStreaming) return null;
  const label =
    props.message.workerName ||
    props.memberMap?.[props.message.sender] ||
    senderLabel.value;
  return isManagerSender(props.message.sender, label)
    ? parseWorkerLifecycleNotice(props.message.content)
    : null;
});

const parsedBlocks = computed<ParsedA2uiBlock[]>(() => {
  const message = props.message;
  // Turn-coalesced messages carry blocks already normalized from their
  // constituent Matrix events (placeholder + process notices + answer).
  if (message.precomputedBlocks) return message.precomputedBlocks;
  // Same guard as hitl-inbox: relation-only / structured-run events may
  // arrive without a string body (#1436).
  return normalizeToBlocks({
    body: typeof message.content === 'string' ? message.content : '',
    formattedBody:
      typeof message.formattedContent === 'string'
        ? message.formattedContent
        : undefined,
    content: {
      ...message.rawContent,
      ...(message.fileRefs?.length
        ? { 'com.agentteams.file_refs': { refs: message.fileRefs } }
        : {}),
    },
    isStreaming: !!message.isStreaming,
    isMine: message.isMe,
    runtime: message.runtime ?? null,
  });
});

// Worker messages fold their whole process (thinking + tool calls) into one
// disclosure per contiguous segment: the avatar anchors a compact summary
// and the result output stays visible below it. Own messages keep the raw
// rendering so an edited/echoed bubble never hides what the user typed.
const processSegments = computed(() =>
  buildProcessSegments(parsedBlocks.value, props.message.isMe),
);

// 原版 `parsedBlocks.map` 里那串按顺序的 if：每块解析成一个渲染分支。
const blockViews = computed(() =>
  parsedBlocks.value.map((block, idx) =>
    resolveBlockView(block, idx, {
      canConfirm: !!props.onSendConfirmation,
      message: props.message,
      segments: processSegments.value,
    }),
  ),
);

// Feed the Worker card vitals strip: count this message's tool_call blocks
// once it is final (delta-guarded per event id, so revisions don't double
// count). Best-effort — never blocks rendering.
const toolCallBlockCount = computed(
  () => parsedBlocks.value.filter((block) => block.type === 'tool_call').length,
);
watch(
  [
    () => props.message.workerName,
    () => props.message.eventId,
    toolCallBlockCount,
    () => props.message.isStreaming,
  ],
  ([workerName, eventId, count, isStreaming]) => {
    if (workerName && eventId && count > 0 && !isStreaming) {
      recordToolCalls(workerName, eventId, count);
    }
  },
  { immediate: true },
);

// 干预卡答复：额外把结构化回写字段（confirmation_id / answer / actor）递上去，
// 并把「是否真的写进了房间」回传给卡片（方案 v3 C-3）。
function handleConfirmationApprove(
  reply: string,
  answer?: ConfirmationAnswerField,
): AnswerSendResult {
  if (!props.onSendConfirmation) return false;
  return props.onSendConfirmation(
    reply,
    props.message.sender,
    props.message.eventId,
    answer,
  );
}

// 旧确认卡的「批准」只带回复文本（卡片 emit 不带 answer，也不看返回值）。
function handleConfirmationCardApprove(reply: string) {
  void handleConfirmationApprove(reply);
}

function handleConfirmationReject(reply: string) {
  if (!props.onSendConfirmation) return;
  void props.onSendConfirmation(
    reply,
    props.message.sender,
    props.message.eventId,
  );
}

// 审查报告卡的降级通道：没传 onSendConfirmation 就不给 onSend（「派发修复」禁用）。
const reviewSend = computed(() => {
  const send = props.onSendConfirmation;
  if (!send) return undefined;
  return (content: string) => {
    void send(content, props.message.sender, props.message.eventId);
  };
});

const actionsVisible = computed(() => isHovered.value || showActions.value);

// element-web style delivery state for my own messages:
// sending → spinner, sent → single ✓, read by another member → double ✓✓.
const isReadByOthers = computed(() =>
  props.message.isMe && !props.message.status && !!props.readReceipts
    ? isMessageReadByOthers(
        props.message,
        props.currentUserId,
        props.readReceipts,
      )
    : false,
);

function startEdit() {
  editValue.value = props.message.content;
  editError.value = null;
  isEditing.value = true;
  showActions.value = false;
}

function cancelEdit() {
  isEditing.value = false;
  editError.value = null;
}

async function submitEdit() {
  const trimmed = editValue.value.trim();
  if (!trimmed || !props.onEdit) return;
  try {
    await props.onEdit(props.message, trimmed);
    isEditing.value = false;
    editError.value = null;
  } catch (error) {
    editError.value = error instanceof Error ? error.message : '编辑失败';
  }
}

function onEditInput(event: Event) {
  editValue.value = (event.target as HTMLTextAreaElement).value;
}

function onEditKeydown(event: KeyboardEvent) {
  if (ime.isImeKey(event)) return;
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    void submitEdit();
  }
  if (event.key === 'Escape') cancelEdit();
}

// 原版 textarea 的 autoFocus：进入编辑态（挂载）时聚焦一次。
const vAutoFocus = {
  mounted: (el: HTMLElement) => el.focus(),
};

// 文本消息使用贴合内容的对话气泡；卡片/文件消息仍占满阅读列。
// 配色沿用 2026-10 装验口径：自己=emerald 浅底，Agent=中性浅底，无阴影。
// 同组续接消息收紧间距与上圆角，避免一串气泡看起来像独立卡片。
const isTextBubble = computed(
  () => props.message.type === 'm.text' && !props.message.mediaUrl,
);
const bubbleClasses = computed(() => {
  const message = props.message;
  let corner = '';
  if (isTextBubble.value && !props.isContinuation) {
    corner = message.isMe ? 'rounded-tr-md' : 'rounded-tl-md';
  }
  let surface = '';
  if (isTextBubble.value) {
    surface = message.isMe
      ? 'bg-primary/5 text-foreground border-primary/10'
      : 'bg-muted/60 text-foreground border-border/40';
  }
  return [
    'break-words text-sm leading-relaxed text-foreground',
    isTextBubble.value
      ? 'w-fit max-w-full rounded-2xl border px-3.5 py-2'
      : 'w-full',
    corner,
    surface,
    message.status === 'error' ? 'ring-1 ring-status-failed/70' : '',
    message.status === 'sending' ? 'opacity-70' : '',
  ].join(' ');
});

// C (#1295)：只有 Worker 发送者且传了 onOpenWorkerChats 时头像才可点。
const canOpenWorkerChats = computed(
  () => !!props.message.workerName && !!props.onOpenWorkerChats,
);
const avatarLabel = computed(() =>
  canOpenWorkerChats.value ? `查看 ${senderLabel.value} 的会话` : undefined,
);

function onRootClick() {
  // Mobile: tap the message to toggle the action bar (desktop uses hover).
  if (window.matchMedia?.('(hover: none)').matches) {
    showActions.value = !showActions.value;
  }
}

function onAvatarClick(event: MouseEvent) {
  event.stopPropagation();
  if (props.message.workerName && props.onOpenWorkerChats) {
    props.onOpenWorkerChats(props.message.workerName);
  }
}

function onReplyCountClick(event: MouseEvent) {
  event.stopPropagation();
  props.onOpenThread?.(props.message);
}
</script>

<template>
  <LifecycleNoticeRow
    v-if="lifecycleNotice"
    :notice="lifecycleNotice"
    :timestamp="props.message.timestamp"
  />
  <div
    v-else
    :data-chat-message="props.message.isMe ? 'user' : 'agent'"
    :class="`group/message relative flex gap-3 py-0.5 ${!props.isContinuation ? 'mt-3' : ''} ${props.message.isMe ? 'flex-row-reverse' : ''}`"
    @click="onRootClick"
  >
    <!-- Avatar column: mirrors the bubble side (own messages on the right).
         C (#1295): worker senders' avatars are clickable → read-only
         QwenPaw sessions of that worker ("补头": the headless worker's
         sessions, viewable from the room).
         C-5: AgentPresenceCard 只在这一处包一层 hover/焦点悬浮卡。它包的是
         按钮外面（不是替按钮做 trigger），所以上面那句“可点”与 disabled
         规则一点没动；没 workerName 的人类发送者由卡片自己原样透出默认插槽。 -->
    <div data-chat-avatar="true" class="w-[30px] shrink-0">
      <AgentPresenceCard
        v-if="showAvatar"
        :sender="props.message.sender"
        :worker-name="props.message.workerName"
        :sender-label="senderLabel"
        :sender-status="props.senderStatus"
      >
        <button
          type="button"
          :disabled="!canOpenWorkerChats"
          :title="avatarLabel"
          :aria-label="avatarLabel"
          :class="
            canOpenWorkerChats
              ? 'relative h-[30px] w-[30px] cursor-pointer rounded-[9px] transition-opacity hover:opacity-80 focus:outline-none focus:ring-2 focus:ring-primary/50'
              : 'relative h-[30px] w-[30px]'
          "
          @click="onAvatarClick"
        >
          <AvatarWithInitials
            :sender="props.message.sender"
            :label="senderLabel"
            :is-me="props.message.isMe"
          />
          <WorkerSessionCornerDot
            v-if="props.senderStatus && !props.message.isMe"
            :state="props.senderStatus"
          />
        </button>
      </AgentPresenceCard>
    </div>

    <div
      :class="`flex min-w-0 flex-1 flex-col ${props.message.isMe ? 'items-end' : 'items-start'}`"
      @mouseleave="isHovered = false"
    >
      <div
        v-if="showAvatar"
        data-chat-message-meta="true"
        :class="`mb-1 flex w-full min-w-0 items-baseline gap-2 ${props.message.isMe ? 'justify-end' : ''}`"
      >
        <span
          :class="`min-w-0 truncate text-sm font-semibold ${props.message.isMe ? 'text-primary' : senderColor}`"
          :title="senderLabel"
        >
          {{ senderLabel }}
        </span>
        <span
          v-if="props.message.isEdited"
          class="shrink-0 text-xs text-muted-foreground italic"
          :title="
            props.message.revisionCount
              ? `已编辑 ${props.message.revisionCount} 次`
              : '已编辑（服务端未回报编辑次数）'
          "
        >
          已编辑
        </span>
        <span
          v-if="props.message.status === 'sending'"
          class="shrink-0 text-xs text-muted-foreground italic"
          v-text="'发送中...'"
        ></span>
        <span
          v-if="props.message.status === 'error'"
          class="shrink-0 text-xs text-status-failed italic"
          v-text="'发送失败'"
        ></span>
        <!-- Keep the timestamp and receipt next to the sender on either side. -->
        <span class="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
          <MessageTime :timestamp="props.message.timestamp" />
          <DeliveryTicks
            :message="props.message"
            :is-read-by-others="isReadByOthers"
          />
        </span>
      </div>

      <div
        data-chat-message-body="true"
        :class="`flex w-full items-start gap-2 ${props.message.isMe ? 'flex-row-reverse' : ''}`"
        @mouseenter="isHovered = true"
      >
        <div
          v-if="isEditing"
          :class="`w-full ${props.message.isMe ? 'items-end' : 'items-start'} flex flex-col gap-1.5`"
        >
          <textarea
            v-auto-focus
            :value="editValue"
            rows="2"
            class="w-full min-w-[280px] resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
            @input="onEditInput"
            @keydown="onEditKeydown"
            @compositionstart="ime.onCompositionStart"
            @compositionend="ime.onCompositionEnd"
          ></textarea>
          <span v-if="editError" class="text-xs text-red-500">{{
            editError
          }}</span>
          <div class="flex items-center gap-1.5">
            <Button size="sm" class="h-6 px-2 text-xs" @click="submitEdit">
              保存
            </Button>
            <Button
              size="sm"
              variant="ghost"
              class="h-6 px-2 text-xs"
              @click="cancelEdit"
            >
              取消
            </Button>
          </div>
        </div>
        <div
          v-else
          :class="`flex w-full min-w-0 flex-col gap-1.5 ${props.message.isMe ? 'items-end' : 'items-start'}`"
        >
          <template v-for="(view, idx) in blockViews" :key="idx">
            <div v-if="view.kind === 'process'" class="w-full">
              <RunProcessDisclosure
                :blocks="view.run"
                :is-streaming="!!props.message.isStreaming"
                :active="
                  props.message.turnState
                    ? props.message.turnState === 'pending' ||
                      props.message.turnState === 'running'
                    : undefined
                "
                :runtime="props.message.runtime ?? null"
                :event-id="props.message.eventId"
                :revision-count="props.message.revisionCount"
              />
            </div>
            <div v-else-if="view.kind === 'intervention'" class="w-full">
              <InterventionCard
                :payload="view.payload"
                :on-answer="handleConfirmationApprove"
              />
            </div>
            <div v-else-if="view.kind === 'confirmation'" class="w-full">
              <ConfirmationCard
                :payload="view.payload"
                @approve="handleConfirmationCardApprove"
                @reject="handleConfirmationReject"
              />
            </div>
            <div v-else-if="view.kind === 'review'" class="w-full">
              <ReviewReportCard
                :payload="view.payload"
                :event-id="props.message.eventId"
                :on-send="reviewSend"
              />
            </div>
            <div v-else-if="view.kind === 'tool_call'" class="w-full">
              <ToolCallView
                :payload="view.payload"
                :runtime="view.runtime"
                :event-id="props.message.eventId"
                :revision-count="props.message.revisionCount"
              />
            </div>
            <WorkflowCard
              v-else-if="view.kind === 'workflow'"
              :payload="view.payload"
            />
            <div v-else-if="view.kind === 'thinking'" class="w-full">
              <ThinkingCard
                :content="view.content"
                :is-streaming="view.isStreaming"
                :runtime="view.runtime"
                :event-id="props.message.eventId"
                :revision-count="props.message.revisionCount"
              />
            </div>
            <div v-else-if="view.kind === 'error'" class="w-full">
              <RunEndingNote :payload="view.payload" />
            </div>
            <div v-else-if="view.kind === 'card'" class="w-full">
              <StreamingCard :payload="view.payload" />
            </div>
            <div
              v-else-if="view.kind === 'a2ui-streaming'"
              class="w-full rounded-xl border border-border/60 bg-card/70 px-3 py-1 shadow-sm"
            >
              <div
                class="flex items-center gap-2 py-1 text-xs text-muted-foreground"
              >
                <Loader2 class="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>正在生成交互内容...</span>
              </div>
            </div>
            <div
              v-else-if="view.kind === 'a2ui'"
              class="w-full rounded-xl border border-border/60 bg-card/70 px-3 py-1 shadow-sm"
            >
              <A2uiMessage :messages="view.messages" />
            </div>
            <div v-else-if="view.kind === 'attachment'" class="w-full">
              <AttachmentCard :payload="view.payload" />
            </div>
            <div v-else-if="view.kind === 'file_refs'" class="w-full">
              <FileRefChips
                :refs="view.refs"
                :class="props.message.isMe ? 'items-end' : 'items-start'"
              />
            </div>
            <div
              v-else-if="view.kind === 'heuristic'"
              class="w-full space-y-1.5"
            >
              <!-- 引言（选项块之前）原样保留 -->
              <div
                v-if="view.before"
                data-chat-bubble="true"
                :class="bubbleClasses"
              >
                <MarkdownMessage
                  :content="view.before"
                  :msg-type="props.message.type"
                  :media-url="props.message.mediaUrl"
                  :media-info="props.message.mediaInfo"
                  :member-map="props.memberMap"
                />
              </div>
              <InterventionCard
                :payload="view.payload"
                :on-answer="handleConfirmationApprove"
              />
              <!-- 同一条消息里的其它问题（选项块之后）原样保留 -->
              <div
                v-if="view.after"
                data-chat-bubble="true"
                :class="bubbleClasses"
              >
                <MarkdownMessage
                  :content="view.after"
                  :msg-type="props.message.type"
                  :media-url="props.message.mediaUrl"
                  :media-info="props.message.mediaInfo"
                  :member-map="props.memberMap"
                />
              </div>
            </div>
            <div
              v-else-if="view.kind === 'text'"
              data-chat-bubble="true"
              :class="bubbleClasses"
            >
              <MarkdownMessage
                :content="view.text"
                :formatted-content="
                  props.message.formattedContent ? view.text : undefined
                "
                :msg-type="props.message.type"
                :media-url="props.message.mediaUrl"
                :media-info="props.message.mediaInfo"
                :member-map="props.memberMap"
                :is-streaming="props.message.isStreaming"
              />
            </div>
          </template>
        </div>

        <TurnStateNote
          :state="props.message.turnState"
          :has-blocks="parsedBlocks.length > 0"
        />
      </div>

      <!-- Continuations keep metadata below the content, including on touch screens. -->
      <div
        v-if="!showAvatar"
        data-chat-message-footer="true"
        class="mt-1 flex items-center gap-1 text-xs"
      >
        <MessageTime :timestamp="props.message.timestamp" />
        <!-- element-web style delivery ticks for my own messages -->
        <DeliveryTicks
          :message="props.message"
          :is-read-by-others="isReadByOthers"
        />
      </div>

      <!-- 原版写的是 `message.replyCount && message.replyCount > 0 && onOpenThread && (…)`：
           replyCount 恰为 0 时 React 会把这个 0 当文本渲染出来。原版缺陷，照留。 -->
      <template v-if="props.message.replyCount === 0">0</template>
      <button
        v-else-if="
          props.message.replyCount &&
          props.message.replyCount > 0 &&
          props.onOpenThread
        "
        class="mt-1 inline-flex items-center gap-1 rounded-full border border-border/60 bg-card px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:text-primary"
        title="在话题中查看回复"
        @click="onReplyCountClick"
      >
        <span>↩</span>
        {{ props.message.replyCount }} 条回复
      </button>

      <div
        role="group"
        aria-label="消息操作"
        :class="`mt-1 flex min-h-7 items-center gap-1 text-muted-foreground ${actionsVisible ? 'visible' : 'invisible'} ${props.message.isMe ? 'self-end' : 'self-start'}`"
        @mouseenter="isHovered = true"
        @click.stop
      >
        <ActionButton
          v-if="props.message.status === 'sending' && props.onCancel"
          title="取消发送"
          :icon="ICON_PATHS.cancel"
          @click="props.onCancel?.(props.message)"
        />
        <ActionButton
          v-if="props.message.status === 'error' && props.onResend"
          title="重新发送"
          :icon="ICON_PATHS.resend"
          @click="props.onResend?.(props.message)"
        />
        <ActionButton
          v-if="props.message.status === 'error' && props.onDelete"
          title="移除"
          :icon="ICON_PATHS.trash"
          @click="props.onDelete?.(props.message)"
        />
        <ActionButton
          v-if="props.message.isMe && !props.message.status && props.onEdit"
          title="编辑"
          :icon="ICON_PATHS.edit"
          @click="startEdit"
        />
        <ActionButton
          v-if="props.message.isMe && !props.message.status && props.onDelete"
          title="删除"
          :icon="ICON_PATHS.trash"
          @click="props.onDelete?.(props.message)"
        />
        <ActionButton
          v-if="props.onReply"
          title="回复"
          :icon="ICON_PATHS.reply"
          @click="props.onReply?.(props.message)"
        />
        <ActionButton
          v-if="props.onOpenThread"
          title="在话题中回复"
          :icon="ICON_PATHS.thread"
          @click="props.onOpenThread?.(props.message)"
        />
        <MessageCopyAction
          v-if="props.onCopy"
          :message="props.message"
          :on-copy="props.onCopy"
        />
        <ActionButton
          v-if="
            props.onOpenWorkerFiles &&
            !props.message.isMe &&
            (props.message.workerName || props.message.sender)
          "
          title="查看工作目录"
          :icon="ICON_PATHS.folder"
          @click="props.onOpenWorkerFiles?.(props.message)"
        />
      </div>
    </div>
  </div>
</template>
