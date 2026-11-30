import type { ClassProp } from '@/components/ui/_shared/types';
import type { DisplayMessage, ReadReceiptEntry } from '@/hooks/use-matrix';
import type { FileRef } from '@/lib/file-refs';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type { MentionEntry } from '../chat-composer';
import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from '../confirmation-reply';
import type { ScrollPanelHandle } from './ScrollPanel';

/**
 * `MessageList.vue` 的类型与纯函数（原版都在 MessageList.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */

/**
 * System notice rendered inline in the message stream (rate-limit / send
 * failure). Carries an optional retry payload so the user can replay the
 * failed send, and an optional auto-retry countdown for rate limits.
 */
export interface ChatSystemNotice {
  id: number;
  kind: 'error' | 'rate-limited';
  message: string;
  createdAt: number;
  /** Rate limits: when an auto-retry is scheduled to fire. */
  retryAfterMs?: number;
  autoRetry: boolean;
  retryPayload?: {
    answer?: ConfirmationAnswerField;
    content: string;
    mentions?: MentionEntry[];
    referenceEventId?: string;
    replyTo?: DisplayMessage | null;
  };
}

/**
 * Locally tracked outbound message while it is still in flight or failed.
 * Rendered below the virtual timeline without disturbing read markers or
 * grouping of the server-backed messages.
 */
export interface LocalOutboundMessage {
  clientId: string;
  sender: string;
  senderShort: string;
  content: string;
  formattedContent?: string;
  timestamp: number;
  status: 'error' | 'sending';
  error?: string;
  /** Retained so a failed send can be replayed with its original mentions. */
  mentions?: MentionEntry[];
  /** Retained so a failed reply can be replayed with its m.in_reply_to target. */
  replyTo?: DisplayMessage | null;
  /** Workspace file references attached to this message (#87). */
  fileRefs?: FileRef[];
}

export function toLocalDisplayMessage(
  local: LocalOutboundMessage,
): DisplayMessage {
  return {
    id: local.clientId,
    sender: local.sender,
    senderShort: local.senderShort,
    content: local.content,
    formattedContent: local.formattedContent,
    timestamp: local.timestamp,
    type: 'm.text',
    isMe: true,
    status: local.status,
    fileRefs: local.fileRefs,
  };
}

/**
 * 接口差异（对原版 `MessageListProps`）：
 * - `onLoadMore` / `onAtBottomChange` / `onRetryNotice` / `onDismissNotice` 改为事件
 *   `loadMore` / `atBottomChange` / `retryNotice` / `dismissNotice`；
 * - 其余 `onXxx`（`onReply` … `onOpenWorkerChats`）保留函数 prop：它们原样透传给
 *   EventTile，而 EventTile 既用"传没传"决定按钮是否出现，也用返回值
 *   （`onCopy` / `onEdit` / `onSendConfirmation`）；
 * - `className` → `class`。
 */
export interface MessageListProps {
  messages: DisplayMessage[];
  /** Locally tracked outbound messages (sending/failed) shown above the composer. */
  localMessages?: LocalOutboundMessage[];
  /** Id of the last read message; a read marker line is rendered after it. */
  readEventId?: null | string;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  loading: boolean;
  class?: ClassProp;
  /** 原版声明了但组件体没有用到（照留，保持接口同名）。 */
  _canSend: boolean;
  /** 原版声明了但组件体没有用到（照留，保持接口同名）。 */
  _onSend: (
    _content: string,
    _options?: { html?: boolean },
    _mentions?: MentionEntry[],
  ) => void;
  onReply?: (_message: DisplayMessage) => void;
  onCopy?: (
    _message: DisplayMessage,
    // oxlint-disable-next-line typescript/no-invalid-void-type -- 同原版签名：旧调用点不回报结果
  ) => boolean | Promise<boolean | void> | void;
  onOpenThread?: (_message: DisplayMessage) => void;
  onEdit?: (
    _message: DisplayMessage,
    _newContent: string,
  ) => Promise<void> | void;
  onDelete?: (_message: DisplayMessage) => void;
  onResend?: (_message: DisplayMessage) => void;
  onCancel?: (_message: DisplayMessage) => void;
  onSendConfirmation?: (
    _content: string,
    _sender?: string,
    _eventId?: string,
    _answer?: ConfirmationAnswerField,
  ) => AnswerSendResult;
  /** Opens the worker files panel for the message's owning worker. */
  onOpenWorkerFiles?: (_message: DisplayMessage) => void;
  memberMap?: Record<string, string>;
  /** System notices (rate-limit / send failures) rendered in the stream. */
  notices?: ChatSystemNotice[];
  /** Latest m.read receipts of every user in the room (for ✓✓ read indicator). */
  readReceipts?: Record<string, ReadReceiptEntry>;
  currentUserId?: null | string;
  /**
   * matrixUserID → live worker session state (A17 avatar dot). Only workers
   * have entries; humans / unknown senders render no dot.
   */
  senderStatusMap?: Record<string, WorkerSessionState>;
  /** Opens a worker's read-only QwenPaw sessions (worker avatar click, C). */
  onOpenWorkerChats?: (_workerName: string) => void;
}

/**
 * Imperative handle exposed to ChatRoom. Everything from ScrollPanelHandle is
 * forwarded verbatim; scrollToEvent adds a jump in the TIMELINE index space
 * (the same items the panel renders, including the unread-divider splice), so
 * reply / search定位 land on the target message instead of one row off (f5-1).
 */
export interface MessageListHandle extends ScrollPanelHandle {
  /** Jump to the first timeline item matching id/eventId/sourceEventIds. Returns false when not found. */
  scrollToEvent: (_eventId: string) => boolean;
}
