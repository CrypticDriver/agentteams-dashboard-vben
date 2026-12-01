<script setup lang="ts">
import type { DisplayMessage, RoomMember } from '@/hooks/use-matrix';
import type { FileRef } from '@/lib/file-refs';
import type { MatrixEvent } from '@/lib/matrix-api';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type { MentionEntry } from './chat-composer';
import type { ChatContextPanel, ChatRoomProps } from './ChatRoom';
import type { RoomContextTab } from './components/RoomContextPanel';
import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from './confirmation-reply';
import type { MessageListHandle } from './structures/MessageList';

import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';

import WorkerChatsPanel from '@/components/dashboard/sections/workers/worker-chats-panel.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { onHashChange } from '@/core/router-bridge';
import {
  formatMatrixEvents,
  useMatrixEditMessage,
  useMatrixReadMarker,
  useMatrixReadReceipts,
  useMatrixRedactMessage,
  useMatrixRoomMembers,
  useMatrixRoomMessages,
  useMatrixRoomState,
  useMatrixSendMessage,
  useMatrixSendReadReceipt,
  useMatrixSetReadMarker,
  useMatrixTypingUsers,
  useMatrixUploadMedia,
  useRoomMetaStore,
  useTypingNotification,
} from '@/hooks/use-matrix';
import {
  useChatRoomSessionState,
  useSessionTick,
  useWorkerAgentStatusMap,
} from '@/hooks/use-worker-session-state';
import { assembleChatTimeline } from '@/lib/chat-ir/assemble';
import { withFileReferences } from '@/lib/file-refs';
import { MatrixRequestError } from '@/lib/matrix-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { useCopyToClipboard } from '@/lib/use-copy-to-clipboard';
import { deriveWorkerSessionState } from '@/lib/worker-session-state';
import { ArrowDown, PanelRightClose } from '@lucide/vue';

import AgentActivityTrack from './agent-activity-track.vue';
import ChatComposer from './chat-composer.vue';
import { EDIT_WINDOW_MS, takeRoomSearchDeepLink } from './ChatRoom';
import { useChatStore } from './ChatStore';
import ChatRoomHeader from './components/ChatRoomHeader.vue';
import DragDropOverlay from './components/DragDropOverlay.vue';
import RoomContextPanel from './components/RoomContextPanel.vue';
import { parseOutboundCommand } from './composer-commands';
import { buildConfirmationReply } from './confirmation-reply';
import { useFileDropZone } from './hooks/useFileDropZone';
import { useFileUpload } from './hooks/useFileUpload';
import { useOutboundMessages } from './hooks/useOutboundMessages';
import { usePersistedDraft } from './hooks/usePersistedDraft';
import { useWorkerFileOptions } from './hooks/useWorkerFileOptions';
import RoomSearchBar from './room-search-bar.vue';
import { useRuntimeMap } from './runtime-map-context';
import MessageList from './structures/MessageList.vue';
import TypingIndicator from './typing-indicator.vue';

const props = withDefaults(defineProps<ChatRoomProps>(), {
  agentRole: undefined,
  avatar: undefined,
  canSend: true,
  class: undefined,
  contextPanel: undefined,
  defaultWorkerName: undefined,
  integratedSidebar: false,
  members: () => [],
  onSendMessage: undefined,
  roomPhase: undefined,
  roomRuntime: undefined,
  rooms: undefined,
  team: undefined,
  topic: undefined,
  workerMatrixUserIds: undefined,
});

const emit = defineEmits<{ contextPanelChange: [panel: ChatContextPanel] }>();

defineSlots<{
  headerActions?: () => unknown;
  headerLeading?: () => unknown;
  headerTitle?: () => unknown;
}>();

const { setAutoScroll } = useChatStore();
const autoScroll = ref(true);
const newMessagesCount = ref(0);
const internalContextPanel = ref<ChatContextPanel>(null);
const contextPanel = computed<ChatContextPanel>(() =>
  props.contextPanel === undefined
    ? internalContextPanel.value
    : props.contextPanel,
);
function setContextPanel(panel: ChatContextPanel): void {
  internalContextPanel.value = panel;
  emit('contextPanelChange', panel);
}
const replyTo = shallowRef<DisplayMessage | null>(null);
const activeThread = shallowRef<DisplayMessage | null>(null);
const mentions = shallowRef<MentionEntry[]>([]);
const {
  value: inputValue,
  setValue: setInputValue,
  setValueLocal: setInputValueLocal,
  clear: clearDraft,
} = usePersistedDraft(() => props.roomId);
// Composer edit session (ArrowUp on empty input → edit my latest message)
const editSession = shallowRef<null | {
  eventId: string;
  initialText: string;
}>(null);
const actionError = ref<null | string>(null);
// C (#1295): worker avatar click → read-only QwenPaw sessions dialog.
const chatsWorkerName = ref<null | string>(null);
function handleOpenWorkerChats(name: string): void {
  chatsWorkerName.value = name;
}

const matrix = useMatrixStore();
const userId = computed(() => matrix.value.userId);
const isLoggedIn = computed(() => matrix.value.isLoggedIn);
const sendMutation = useMatrixSendMessage();
const uploadMutation = useMatrixUploadMedia();
const editMutation = useMatrixEditMessage();
const redactMutation = useMatrixRedactMessage();
const setReadMarkerMutation = useMatrixSetReadMarker();
const sendReceiptMutation = useMatrixSendReadReceipt();
const readMarkerQuery = useMatrixReadMarker(() => props.roomId);
const { notifyTyping, stopTyping } = useTypingNotification(() => props.roomId);
const typingUsers = useMatrixTypingUsers(() => props.roomId);
// Session dot (A17): 1:1 rooms three states, team rooms running-only.
const sessionDotState = useChatRoomSessionState(
  () => props.roomId,
  () => props.workerMatrixUserIds,
);
const sessionDot = computed(() => ({
  runningOnly: sessionDotState.runningOnly.value,
  state: sessionDotState.state.value,
}));
// Live typing indicators, read receipts and room meta are fed by the global
// useGlobalMatrixSync loop mounted at dashboard level — no per-room loop here.
// f5-1: MessageList 的 imperative handle（timeline 索引空间，含未读分割线
// splice 的 +1 偏移修正）。
const scrollRef = useTemplateRef<MessageListHandle>('scroll');
let prevMsgCount = 0;
let prevMsgLastId: null | string = null;
let atBottom = true;
let didInitialScroll = false;

const messagesQuery = useMatrixRoomMessages(() => props.roomId);
const membersQuery = useMatrixRoomMembers(() => props.roomId);
const stateQuery = useMatrixRoomState(() => props.roomId);
const membershipDenied = computed(() => {
  const ownMembership = stateQuery.data.value?.find(
    (event) =>
      event.type === 'm.room.member' && event.state_key === userId.value,
  )?.content?.membership;
  const stateError = stateQuery.error.value;
  return (
    (ownMembership !== undefined && ownMembership !== 'join') ||
    (stateError instanceof MatrixRequestError && stateError.status === 403)
  );
});

// Element-style realtime: messages arrive through the global /sync loop,
// so a failed initial fetch (or refetch) is the main way the list can go
// stale — surface it explicitly with the exact cause instead of a silent
// "no messages" state.
const messagesLoadError = computed(() => {
  const e = messagesQuery.error.value as null | {
    errcode?: string;
    message?: string;
    status?: number;
  };
  if (!e) return null;
  if (e.status === 401 || e.errcode === 'M_UNKNOWN_TOKEN')
    return '登录已过期，请重新登录后再试';
  if (e.status === 403) return '当前登录账号不在该房间，或无权读取消息';
  if (e.status === 404) return '房间不存在或已被删除';
  if (e.status === 429) return '刷新过于频繁，请稍后重试';
  return `消息加载失败：${e.message || '未知错误'}`;
});
// Dismissal tracks the *error instance*, not a boolean: a fresh failure
// (new Error object from a retry/focus refetch) is a different instance
// than the dismissed one, so the banner re-raises itself without any
// effect.
const dismissedLoadError = shallowRef<unknown>(null);
const showLoadErrorBanner = computed(
  () =>
    messagesLoadError.value !== null &&
    dismissedLoadError.value !== messagesQuery.error.value,
);

// Latest m.read receipts of every member, used for the ✓✓ read indicator.
const readReceipts = useMatrixReadReceipts(() => props.roomId);
// MXID → owning worker runtime (empty outside ChatSection's provider).
const runtimeMap = useRuntimeMap();

const allEvents = computed<MatrixEvent[]>(() => {
  if (!messagesQuery.isSuccess.value || !messagesQuery.data.value) return [];
  const events: MatrixEvent[] = [];
  for (const page of messagesQuery.data.value.pages) {
    if (page.chunk) events.push(...page.chunk);
  }
  return events;
});

// A17 task status dots on worker avatars in the group chat.
// Data sources, in priority order: worker heartbeat agentStatus (15s
// poll, unbounded "running"), live Matrix typing, then message age with
// a 10-min done→idle decay. Humans get no dot (no map entry).
const agentStatusMap = useWorkerAgentStatusMap();
const sessionTick = useSessionTick();
const senderStatusMap = computed<Record<string, WorkerSessionState>>(() => {
  const map: Record<string, WorkerSessionState> = {};
  const typingSet = new Set(typingUsers.value.map((u) => u.userId));
  // Per-sender latest message ts in this room (for the done decay when
  // the controller predates the heartbeat status fields).
  const lastTsBySender: Record<string, number> = {};
  for (const e of allEvents.value) {
    if (!e.sender) continue;
    if ((e.origin_server_ts ?? 0) > (lastTsBySender[e.sender] ?? 0)) {
      lastTsBySender[e.sender] = e.origin_server_ts;
    }
  }
  for (const [mxId, info] of Object.entries(agentStatusMap.value)) {
    map[mxId] = deriveWorkerSessionState({
      agentStatus: info,
      isTyping: typingSet.has(mxId),
      lastMessageTs: lastTsBySender[mxId],
      now: sessionTick.value,
      phase: info.phase,
    });
  }
  return map;
});

// ChatIR: format raw Matrix events once, then assemble runtime turns. The
// assembly adds turn ids, canonical/latest event ids (receipts), runtime
// states and attachment placement on top of the formatted timeline.
const chatIr = computed(() =>
  assembleChatTimeline(
    formatMatrixEvents(allEvents.value, userId.value),
    allEvents.value,
    { currentUserId: userId.value, runtimeMap: runtimeMap.value },
  ),
);
const formattedMessages = computed(() => chatIr.value.messages);

// 话题 tab 的根消息来自 Matrix 已同步事件的聚合回复数；底座只有
// 「按 root event 查 relations」接口，没有房间级话题列表，所以这里
// 只展示当前已同步、确有回复的根消息，不另造索引。
//
// Pure worker-run threads (every participant is a worker MXID) are runs,
// not conversations: they stay in the timeline and out of the topic list.
// Detached roots are always listed so their replies remain reachable.
const threadRoots = computed(() =>
  formattedMessages.value.filter((message) => {
    if (message.detached) return true;
    if ((message.replyCount ?? 0) === 0) return false;
    const participants = chatIr.value.threadParticipants[message.id] ?? [];
    if (participants.length === 0) return true;
    return participants.some((sender) => !runtimeMap.value[sender]);
  }),
);

async function loadMore(): Promise<void> {
  if (
    !messagesQuery.hasNextPage.value ||
    messagesQuery.isFetchingNextPage.value
  )
    return;
  await messagesQuery.fetchNextPage();
}

// 与原版的偏差（绕开共享层问题）：平滑定位（点时间线刻度、搜索跳转）途中前插更早一页，
// virtua 会把位置补偿一直压着不落地（时间线留白、最早的消息滚不到），列表还会被拉回
// 底部。所以程序化滚动（近期没有滚轮 / 触摸 / 键盘输入的滚动）停稳之前先不加载更早一页；
// 用户自己滚到顶的加载时机不变。
const TIMELINE_SETTLE_MS = 250;
const USER_SCROLL_INPUT_MS = 600;
let timelineScrollAt = 0;
let userScrollInputAt = 0;
let loadMoreTimer: ReturnType<typeof setTimeout> | undefined;

function noteTimelineScroll(): void {
  timelineScrollAt = Date.now();
}

function noteUserScrollInput(): void {
  userScrollInputAt = Date.now();
}

function loadMoreWhenSettled(): void {
  if (loadMoreTimer !== undefined) return;
  const now = Date.now();
  const wait = TIMELINE_SETTLE_MS - (now - timelineScrollAt);
  if (wait <= 0 || now - userScrollInputAt <= USER_SCROLL_INPUT_MS) {
    void loadMore();
    return;
  }
  const roomId = props.roomId;
  loadMoreTimer = setTimeout(() => {
    loadMoreTimer = undefined;
    if (props.roomId === roomId) loadMoreWhenSettled();
  }, wait);
}

const roomMembers = computed<RoomMember[]>(() => {
  // m.room.member events carry the affected user id in `state_key` (the
  // sender is whoever updated the membership, which is not necessarily the
  // member themselves). Only joined members are shown / mentionable.
  const memberChunk = membersQuery.data.value?.chunk;
  if (memberChunk) {
    return memberChunk
      .filter(
        (e) => e.type === 'm.room.member' && e.content?.membership === 'join',
      )
      .map((e) => ({
        userId: e.state_key || '',
        displayName: String(
          e.content?.displayname || e.state_key?.split(':')[0]?.slice(1) || '',
        ),
        membership: 'join',
      }));
  }
  const stateEvents = stateQuery.data.value;
  if (stateEvents) {
    return stateEvents
      .filter(
        (e) => e.type === 'm.room.member' && e.content?.membership === 'join',
      )
      .map((e) => ({
        userId: e.state_key || e.sender || '',
        displayName: String(
          e.content?.displayname ||
            e.state_key?.split(':')[0]?.slice(1) ||
            e.sender ||
            '',
        ),
        membership: 'join',
      }));
  }
  return props.members;
});

// m.fully_read account-data marker → anchor for the "unread" divider line.
const readEventId = computed(
  () => readMarkerQuery.data.value?.event_id ?? null,
);

// Persist the read marker and send an m.read receipt whenever the user is
// pinned to the bottom (on arrival of new messages or on scroll-back-down).
// Dual-write: m.read makes the homeserver clear the unread counter and tells
// other members where we read up to; m.fully_read records our private read
// position. Both are best-effort — the sidebar badge is cleared optimistically
// and UNREAD_GRACE_MS suppresses stale counters until the server confirms.
function markAllRead(targetOverride?: string): void {
  // m.fully_read follows the latest raw event (including edit revisions);
  // m.read must stay on a top-level event so the homeserver clears the
  // room's unread counter. Folded turns no longer collapse these targets.
  const latest = targetOverride || chatIr.value.latestEventId;
  if (!latest) return;
  const receiptTarget =
    targetOverride || chatIr.value.latestTopLevelEventId || latest;
  if (latest === readEventId.value || setReadMarkerMutation.isPending.value)
    return;
  // Optimistically clear the sidebar badge so the UI feels snappy;
  // the next /sync cycle will confirm the server-side reset.
  useRoomMetaStore.getState().clearUnread(props.roomId);
  sendReceiptMutation.mutate({ roomId: props.roomId, eventId: receiptTarget });
  setReadMarkerMutation.mutate(
    { roomId: props.roomId, eventId: latest },
    {
      onError: (err) => {
        // m.fully_read may not be supported by all homeservers; silently ignore
        const code = (err as { errcode?: string })?.errcode;
        if (code !== 'M_BAD_JSON')
          console.warn('Failed to set read marker:', err);
      },
    },
  );
}

// React 的 effect 子先父后；Vue 的 post watcher 按组件 uid 排（父先子后）。下面两个
// effect 原版都排在 ScrollPanel 的首屏落位之后，所以让到本轮 flush 结束再跑。
function afterChildEffects(run: () => void): () => void {
  return () => {
    void nextTick(run);
  };
}

// 与原版的偏差（绕开共享层问题）：scrollToItem 是平滑滚动，virtua 在还没量到视口时
// 收到平滑 scrollToIndex 会把后续的位置修正一直压着不落地（滚轮一动时间线整片空白）。
// 原版 Virtuoso 没有这个问题；这里把分割线落位推迟到首帧布局之后。
function afterFirstLayout(run: () => void): void {
  requestAnimationFrame(() => requestAnimationFrame(run));
}

// Single watcher for newly appended messages: scroll down when pinned to
// the bottom, otherwise accumulate a "new messages" counter for the badge.
function trackAppendedMessages(): void {
  const list = formattedMessages.value;
  const lastId = list.at(-1)?.id ?? null;

  if (lastId !== prevMsgLastId) {
    const added = Math.max(0, list.length - prevMsgCount);
    if (autoScroll.value && atBottom) {
      // followOutput already pins the list; this nudge covers media/resize.
      // scrollToBottom reports "at bottom", which is the read-advance trigger.
      scrollRef.value?.scrollToBottom({ smooth: false });
    } else if (added > 0) {
      newMessagesCount.value += added;
    }
  }

  prevMsgCount = list.length;
  prevMsgLastId = lastId;
}
onMounted(trackAppendedMessages);
watch(
  [formattedMessages, autoScroll],
  afterChildEffects(trackAppendedMessages),
  { flush: 'post' },
);

// Landing position for a freshly opened room: if the read marker is behind
// the latest message, land on the unread divider without advancing the read
// position; otherwise land on the latest message. ScrollPanel's own initial
// mount effect already does this, this effect is a fallback for when the
// read marker query resolves after the message list.
function landOnOpen(): void {
  if (!messagesQuery.isSuccess.value || formattedMessages.value.length === 0)
    return;
  if (!readMarkerQuery.isSuccess.value && !readMarkerQuery.isError.value)
    return;
  if (didInitialScroll) return;
  didInitialScroll = true;
  const lastId = chatIr.value.latestEventId;
  const hasUnreadDivider = Boolean(
    readEventId.value && lastId && readEventId.value !== lastId,
  );
  if (hasUnreadDivider) {
    const markerKey = `read-marker-${readEventId.value}`;
    afterFirstLayout(() => scrollRef.value?.scrollToItem(markerKey));
  } else {
    scrollRef.value?.scrollToBottom({ smooth: false });
  }
}
onMounted(landOnOpen);
watch(
  [
    messagesQuery.isSuccess,
    formattedMessages,
    readEventId,
    () => chatIr.value.latestEventId,
    readMarkerQuery.isSuccess,
    readMarkerQuery.isError,
  ],
  afterChildEffects(landOnOpen),
  { flush: 'post' },
);

// Outbound message cluster (optimistic bubbles + system notices + send),
// extracted verbatim; markAllRead is injected because sending a message
// advances the read position to the sent event.
const {
  localMessages,
  systemNotices,
  pushLocal,
  patchLocal,
  removeLocal,
  pushSystemNotice,
  removeSystemNotice,
  sendOutbound,
  handleRetryNotice,
  buildSystemNotice: buildSystemNoticeFromError,
} = useOutboundMessages({
  roomId: () => props.roomId,
  isLoggedIn,
  userId,
  sendMutation,
  markAllRead,
});

// Upload a file to the Matrix homeserver, then send it as an m.image /
// m.file message so it appears in the room timeline like any other message.
const { isUploading, upload: handleFileUpload } = useFileUpload({
  roomId: () => props.roomId,
  isLoggedIn,
  userId,
  upload: (input) => uploadMutation.mutateAsync(input),
  send: (args, callbacks) => sendMutation.mutate(args, callbacks),
  pushLocal,
  patchLocal,
  removeLocal,
  pushSystemNotice,
  buildSystemNotice: buildSystemNoticeFromError,
});

function handleSend(
  content: string,
  _options?: { html?: boolean },
  sendMentions?: MentionEntry[],
  fileRefs?: FileRef[],
): void {
  if (membershipDenied.value) return;
  const typed = content.trim();
  // A message may carry only file references (#87); it then falls back to a
  // short body so the send route's non-empty body contract still holds.
  if (!typed && !fileRefs?.length) return;
  let trimmed = withFileReferences(
    typed || `引用 ${fileRefs?.length ?? 0} 个工作空间文件`,
    fileRefs,
  );
  // element-style outbound commands: /me (m.emote) and /shrug
  const parsed = parseOutboundCommand(trimmed);
  if (parsed) trimmed = parsed.body;
  const msgtype = parsed?.msgtype;
  // Matrix runtimes may classify a two-party Leader room as a group until
  // m.direct account data converges. Address the assistant explicitly so
  // a normal chat message also works with requireMention enabled.
  const addressed =
    props.agentRole === 'leader' && !sendMentions?.length
      ? buildConfirmationReply(
          trimmed,
          props.workerMatrixUserIds?.[0],
          props.workerMatrixUserIds,
        )
      : { content: trimmed, mentions: sendMentions };

  if (props.onSendMessage) {
    props.onSendMessage(addressed.content, _options, addressed.mentions);
    clearDraft();
    return;
  }
  if (!props.roomId || !isLoggedIn.value) return;

  void sendOutbound({
    content: addressed.content,
    options: _options,
    mentions: addressed.mentions,
    replyTo: replyTo.value,
    msgtype,
    fileRefs,
  });
  // Sending a message immediately ends the typing state, otherwise other
  // members keep seeing "typing" for up to the full timeout window.
  stopTyping();
  clearDraft();
  mentions.value = [];
  replyTo.value = null;
}

function handleInputChange(content: string): void {
  setInputValue(content);
  if (content.trim()) {
    notifyTyping();
  } else {
    stopTyping();
  }
}

// ---- Composer edit session (ArrowUp flow) ----
function handleRequestEditLast(): void {
  const list = formattedMessages.value;
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (
      m &&
      m.isMe &&
      !m.status &&
      m.eventId &&
      m.content?.trim() &&
      Date.now() - m.timestamp < EDIT_WINDOW_MS
    ) {
      editSession.value = { eventId: m.eventId, initialText: m.content };
      setInputValueLocal(m.content);
      return;
    }
  }
}

async function handleComposerEditSubmit(text: string): Promise<void> {
  const session = editSession.value;
  if (!session) return;
  const trimmed = text.trim();
  if (!trimmed) return;
  actionError.value = null;
  try {
    await editMutation.mutateAsync({
      roomId: props.roomId,
      eventId: session.eventId,
      body: trimmed,
    });
    editSession.value = null;
    clearDraft();
  } catch (error) {
    // Keep the edit session open so the user can retry.
    actionError.value = error instanceof Error ? error.message : '编辑消息失败';
  }
}

function handleCancelEdit(): void {
  editSession.value = null;
  setInputValueLocal('');
}

// ---- Drag-and-drop file upload (overlay on the whole room area) ----
const { dragActive, dropZoneProps } = useFileDropZone({
  onFiles: (files) => {
    for (const file of files) void handleFileUpload(file);
  },
});

function handleAutoScrollChange(auto: boolean): void {
  autoScroll.value = auto;
  setAutoScroll(auto);
}

function handleJumpToNew(): void {
  newMessagesCount.value = 0;
  handleAutoScrollChange(true);
  scrollRef.value?.scrollToBottom({ smooth: true });
}

function handleAtBottomChange(isAtBottom: boolean): void {
  atBottom = isAtBottom;
  if (isAtBottom) {
    // Reaching the bottom marks everything as read.
    newMessagesCount.value = 0;
    markAllRead();
    if (!autoScroll.value) handleAutoScrollChange(true);
  } else if (autoScroll.value) {
    handleAutoScrollChange(false);
  }
}

function handleReply(message: DisplayMessage): void {
  replyTo.value = message;
  // f5-1: 定位改走 timeline 索引空间（scrollToEvent 匹配 id/eventId/
  // sourceEventIds），未读分割线的 +1 偏移由 MessageList 修正；找不到时
  // 维持原来的回底兜底。
  if (!scrollRef.value?.scrollToEvent(message.eventId || message.id)) {
    scrollRef.value?.scrollToBottom({ smooth: true });
  }
}

const { copy: copyToClipboard } = useCopyToClipboard({ resetMs: 1600 });

// 写入走 @/lib/use-copy-to-clipboard：内网 http 部署没有 navigator.clipboard，
// 那边留了 execCommand 兜底，并把成没成如实回到气泡上的按钮（方案 v3 B-4）。
function handleCopy(message: DisplayMessage): Promise<boolean> {
  return copyToClipboard(message.content);
}

// ── 房间内容搜索（方案 v3 B-1）─────────────────────────────────────────
const searchOpen = ref(false);
// 深链带进来的检索词（从命令面板的消息命中跳进来才有）。
const deepLinkTerm = ref<null | string>(null);

// 深链消费：除了挂载读一次，还听 hashchange——已经在同一个房间里再次从面板点
// 命中时组件不会重挂载，只改地址。读法与 tasks-section 的 `?project=` 一致。
function applySearchDeepLink(): void {
  const term = takeRoomSearchDeepLink();
  if (!term) return;
  deepLinkTerm.value = term;
  searchOpen.value = true;
}

// Ctrl/⌘+F 开房间搜索，同时拦掉浏览器自己的「在本页查找」：不拦的话用户按习惯
// 按下的是另一个东西，而它只能看到已渲染的虚拟列表。
function onGlobalKey(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    searchOpen.value = true;
  }
}

let offHashChange: (() => void) | null = null;
onMounted(() => {
  applySearchDeepLink();
  offHashChange = onHashChange(applySearchDeepLink);
  window.addEventListener('keydown', onGlobalKey);
});
onBeforeUnmount(() => {
  if (loadMoreTimer !== undefined) clearTimeout(loadMoreTimer);
  offHashChange?.();
  window.removeEventListener('keydown', onGlobalKey);
});

function closeSearch(): void {
  searchOpen.value = false;
  deepLinkTerm.value = null;
}

// 搜索条会 await 加载更旧一页之后再回头定位，那一刻它手里的下标表必须是新的，
// 所以放在渲染后更新的变量里而不是闭包里的 formattedMessages（跨 await 会读到旧数组）。
let messageIndex = new Map<string, number>();
watch(
  formattedMessages,
  (list) => {
    const map = new Map<string, number>();
    list.forEach((m, i) => {
      const key = m.eventId || m.id;
      if (!map.has(key)) map.set(key, i);
    });
    messageIndex = map;
  },
  { flush: 'post', immediate: true },
);

let lastRevealedEventId: null | string = null;

function handleRevealEvent(eventId: string): boolean {
  // messageIndex 仍作存在性判断/返回值；定位本身走 timeline 索引空间
  // （f5-1：未读分割线的 +1 偏移由 MessageList.scrollToEvent 修正）。
  if (messageIndex.get(eventId) === undefined) return false;
  const revealed = scrollRef.value?.scrollToEvent(eventId) ?? false;
  // 与原版的偏差（绕开共享层问题）：命中列表一出现时间线视口就变矮，贴底状态下虚拟
  // 列表会立刻"重新钉底"，把同一轮里刚发起的平滑定位打断（高亮了但没滚过去）。
  // 这里在布局稳定后补发一次定位。
  if (revealed) {
    lastRevealedEventId = eventId;
    afterFirstLayout(() => {
      if (lastRevealedEventId === eventId)
        scrollRef.value?.scrollToEvent(eventId);
    });
  }
  return revealed;
}

async function handleEditSubmit(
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
  // Locally tracked (failed) messages are dropped without a server call.
  if (message.status === 'error' || message.id.startsWith('local-')) {
    removeLocal(message.id);
    return;
  }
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

function handleResendLocal(message: DisplayMessage): void {
  const local = localMessages.value.find((m) => m.clientId === message.id);
  if (!local) return;
  actionError.value = null;
  patchLocal(local.clientId, { status: 'sending', error: undefined });
  void sendOutbound({
    content: local.content,
    options: local.formattedContent ? { html: true } : undefined,
    mentions: local.mentions,
    replyTo: local.replyTo,
    clientId: local.clientId,
  });
}

function handleSendConfirmation(
  content: string,
  sender?: string,
  eventId?: string,
  answer?: ConfirmationAnswerField,
): AnswerSendResult {
  if (membershipDenied.value) return Promise.resolve(false);
  const reply = buildConfirmationReply(
    content,
    sender,
    props.workerMatrixUserIds,
  );
  // answer 为空时只发自然语言（v1 工具确认 / 启发式卡），非空时额外带
  // com.agentteams.answer，让运行时能按 confirmation_id 对上本次选择。
  return sendOutbound({ ...reply, referenceEventId: eventId, answer });
}

function handleCancelLocal(message: DisplayMessage): void {
  removeLocal(message.id);
}

const memberMap = computed(() =>
  Object.fromEntries(roomMembers.value.map((m) => [m.userId, m.displayName])),
);
const composerMembers = computed(() =>
  roomMembers.value.map((m) => ({
    userId: m.userId,
    displayName: m.displayName,
  })),
);

const {
  workerOptions,
  effectiveSelectedWorker,
  selectedIsTeamShared,
  setSelectedWorker,
} = useWorkerFileOptions({
  team: () => props.team,
  roomMembers,
  runtimeMap,
  defaultWorkerName: () => props.defaultWorkerName,
});

// Workspace space the composer can reference files from (#87): the selected
// worker's private space, or the team's shared space when shared is selected
// or no worker is resolvable in this room.
const fileRefTarget = computed(() => {
  if (effectiveSelectedWorker.value && !selectedIsTeamShared.value) {
    return {
      kind: 'worker' as const,
      ownerName: effectiveSelectedWorker.value,
    };
  }
  return props.team?.name
    ? { kind: 'team' as const, ownerName: props.team.name }
    : undefined;
});

// "查看工作目录" on an agent bubble: open the worker files panel with that
// message's sender pre-selected (resolved via the runtime map).
function handleOpenWorkerFiles(message: DisplayMessage): void {
  const workerName =
    message.workerName || runtimeMap.value[message.sender]?.workerName;
  if (!workerName) return;
  setSelectedWorker(workerName);
  activeThread.value = null;
  setContextPanel('files');
}

function handleOpenThread(message: DisplayMessage): void {
  setSelectedWorker(null);
  activeThread.value = message;
  setContextPanel('thread');
}

function handleTogglePanel(panel: RoomContextTab): void {
  setContextPanel(contextPanel.value === panel ? null : panel);
}

function handlePanelOpenThread(message: DisplayMessage): void {
  activeThread.value = message;
  setContextPanel('thread');
}

function handleSlashCommand(command: string): void {
  if (command === 'members') handleTogglePanel('members');
}

const composerPlaceholder = computed(() => {
  if (replyTo.value) return `回复 ${replyTo.value.senderShort}…`;
  if (props.agentRole === 'operations')
    return '描述你的运维目标，或询问平台运行情况…';
  if (props.agentRole === 'leader') return '告诉团队助手，你想推进什么…';
  return `发送消息给 ${props.roomName}…`;
});
</script>

<template>
  <div
    class="flex h-full relative"
    :class="[props.class]"
    v-bind="dropZoneProps"
  >
    <!-- Drag-and-drop upload overlay -->
    <DragDropOverlay
      :active="dragActive"
      label="松开以上传文件"
      :description="`支持多文件，发送到 ${roomName}`"
    />
    <!-- Main chat area -->
    <div class="flex-1 flex flex-col min-w-0 min-h-0">
      <ChatRoomHeader
        :compact="integratedSidebar"
        :agent-role="agentRole"
        :room-name="roomName"
        :team="team"
        :topic="topic"
        :avatar="avatar"
        :room-phase="roomPhase"
        :room-runtime="roomRuntime"
        :worker-matrix-user-ids="workerMatrixUserIds"
        :session-dot="sessionDot"
        :member-count="roomMembers.length"
        :thread-count="threadRoots.length"
        :active-panel="contextPanel"
        @toggle-panel="handleTogglePanel"
      >
        <template v-if="$slots.headerActions" #headerActions>
          <slot name="headerActions"></slot>
        </template>
        <template v-if="$slots.headerLeading" #headerLeading>
          <slot name="headerLeading"></slot>
        </template>
        <template v-if="$slots.headerTitle" #headerTitle>
          <slot name="headerTitle"></slot>
        </template>
      </ChatRoomHeader>
      <div class="flex-1 overflow-hidden flex flex-col min-h-0">
        <div
          v-if="showLoadErrorBanner"
          class="flex items-center gap-2 px-4 py-1.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-600 dark:text-red-400 shrink-0"
        >
          <span class="truncate flex-1">{{ messagesLoadError }}</span>
          <Button
            variant="ghost"
            size="sm"
            class="h-5 px-2 shrink-0 hover:text-red-700"
            @click="messagesQuery.refetch()"
          >
            重试
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-5 w-5 p-0 shrink-0 hover:text-red-700"
            @click="dismissedLoadError = messagesQuery.error.value"
          >
            <PanelRightClose class="w-3 h-3" />
          </Button>
        </div>
        <div
          v-if="actionError"
          class="flex items-center gap-2 px-4 py-1.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-600 dark:text-red-400 shrink-0"
        >
          <span class="truncate flex-1">{{ actionError }}</span>
          <Button
            variant="ghost"
            size="sm"
            class="h-5 w-5 p-0 shrink-0 hover:text-red-700"
            @click="actionError = null"
          >
            <PanelRightClose class="w-3 h-3" />
          </Button>
        </div>
        <div
          v-if="replyTo"
          class="flex items-center gap-2 px-4 py-1.5 bg-muted/60 border-b border-border text-xs text-muted-foreground shrink-0"
        >
          <span>回复 {{ replyTo.senderShort }}:</span>
          <span class="truncate flex-1">{{
            replyTo.content.slice(0, 80)
          }}</span>
          <Button
            variant="ghost"
            size="sm"
            class="h-5 w-5 p-0 shrink-0 text-muted-foreground hover:text-foreground"
            @click="replyTo = null"
          >
            <PanelRightClose class="w-3 h-3" />
          </Button>
        </div>
        <!-- 换一次深链就重挂载搜索条：预填词是它的初始值，不追打外部变化；
             关掉搜索条时清掉深链词，手动 Ctrl/⌘+F 重新开出来的是空条。 -->
        <RoomSearchBar
          v-if="searchOpen"
          :key="deepLinkTerm ?? 'manual'"
          :initial-term="deepLinkTerm ?? undefined"
          :room-id="roomId"
          :loaded-events="allEvents"
          :member-map="memberMap"
          :on-reveal="handleRevealEvent"
          :on-load-earlier="loadMore"
          @close="closeSearch"
        />
        <MessageList
          ref="scroll"
          :messages="formattedMessages"
          :local-messages="localMessages"
          :read-event-id="readEventId"
          :has-next-page="messagesQuery.hasNextPage.value || false"
          :is-fetching-next-page="messagesQuery.isFetchingNextPage.value"
          :loading="messagesQuery.isLoading.value"
          :_can-send="canSend && isLoggedIn && !membershipDenied"
          :_on-send="handleSend"
          :on-reply="handleReply"
          :on-copy="handleCopy"
          :on-open-thread="handleOpenThread"
          :on-edit="handleEditSubmit"
          :on-delete="handleDelete"
          :on-resend="handleResendLocal"
          :on-cancel="handleCancelLocal"
          :on-send-confirmation="handleSendConfirmation"
          :on-open-worker-files="handleOpenWorkerFiles"
          :member-map="memberMap"
          :notices="systemNotices"
          :read-receipts="readReceipts"
          :current-user-id="userId"
          :sender-status-map="senderStatusMap"
          :on-open-worker-chats="handleOpenWorkerChats"
          class="flex-1 min-h-0"
          @load-more="loadMoreWhenSettled"
          @scroll.capture.passive="noteTimelineScroll"
          @wheel.capture.passive="noteUserScrollInput"
          @touchmove.capture.passive="noteUserScrollInput"
          @keydown.capture="noteUserScrollInput"
          @at-bottom-change="handleAtBottomChange"
          @retry-notice="handleRetryNotice"
          @dismiss-notice="removeSystemNotice"
        />
        <!-- C (#1295): worker 会话只读面板——头像点击开（「补头」入口；
             内容 = 会话列表 → agent 上下文详情；404 版本门占位） -->
        <Dialog
          :open="chatsWorkerName !== null"
          @update:open="
            (open) => {
              if (!open) chatsWorkerName = null;
            }
          "
        >
          <DialogContent class="w-full max-w-[min(100%-2rem,72rem)]">
            <DialogHeader>
              <DialogTitle>Worker 会话 — {{ chatsWorkerName }}</DialogTitle>
              <DialogDescription>
                只读：该 Worker 的 QwenPaw 会话（Agent
                上下文，可能含压缩历史与未发送的工具输出）。
              </DialogDescription>
            </DialogHeader>
            <WorkerChatsPanel
              v-if="chatsWorkerName"
              :worker-name="chatsWorkerName"
            />
          </DialogContent>
        </Dialog>
        <!-- Floating "new messages" badge, element-web style jump-to-latest -->
        <div v-if="newMessagesCount > 0" class="relative shrink-0">
          <button
            class="absolute bottom-2 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1.5 rounded-full bg-primary text-primary-foreground px-3 py-1.5 text-xs shadow-lg hover:bg-primary/90 transition-colors"
            @click="handleJumpToNew"
          >
            <ArrowDown class="w-3 h-3" />
            {{ newMessagesCount }} 条新消息
          </button>
        </div>
        <AgentActivityTrack :room-id="roomId" />
        <TypingIndicator :users="typingUsers" />
        <p
          v-if="membershipDenied"
          role="status"
          class="px-5 py-2 text-sm text-muted-foreground"
        >
          你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。
        </p>
        <ChatComposer
          :room-id="roomId"
          :value="inputValue"
          :is-sending="sendMutation.isPending.value"
          :send-error="sendMutation.error.value?.message ?? null"
          :placeholder="composerPlaceholder"
          :disabled="!canSend || !isLoggedIn || membershipDenied"
          :members="composerMembers"
          :file-ref-target="fileRefTarget"
          :on-file-upload="handleFileUpload"
          :is-uploading="isUploading"
          :edit-session="editSession"
          @update:value="handleInputChange"
          @send="(refs) => handleSend(inputValue, undefined, mentions, refs)"
          @slash-command="handleSlashCommand"
          @mentions-change="(next) => (mentions = next)"
          @submit-edit="handleComposerEditSubmit"
          @cancel-edit="handleCancelEdit"
          @request-edit-last="handleRequestEditLast"
        />
      </div>
    </div>

    <button
      v-if="contextPanel !== null"
      type="button"
      aria-label="关闭上下文遮罩"
      class="fixed inset-0 z-30 bg-background/70 lg:hidden"
      @click="setContextPanel(null)"
    ></button>

    <RoomContextPanel
      v-if="contextPanel !== null"
      :show-members="!agentRole"
      :room-id="roomId"
      :team="team"
      :active-tab="contextPanel"
      :room-members="roomMembers"
      :sender-status-map="senderStatusMap"
      :worker-options="workerOptions"
      :effective-selected-worker="effectiveSelectedWorker"
      :selected-is-team-shared="selectedIsTeamShared"
      :active-thread="activeThread"
      :thread-roots="threadRoots"
      :member-map="memberMap"
      :worker-matrix-user-ids="workerMatrixUserIds"
      @tab-change="setContextPanel"
      @close="setContextPanel(null)"
      @select-worker="setSelectedWorker"
      @open-thread="handlePanelOpenThread"
    />
  </div>
</template>
