import type { DisplayMessage, ReadReceiptEntry } from '@/hooks/use-matrix';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from '../../confirmation-reply';

/**
 * EventTile 的 props（回调保留为函数 prop，理由同 MessageBubbleProps：
 * 传没传决定操作按钮是否渲染；`@reply="fn"` 与 `:on-reply="fn"` 等价）。
 */
export interface EventTileProps {
  _message: DisplayMessage;
  showSender: boolean;
  isContinuation: boolean;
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
  onOpenWorkerFiles?: (_message: DisplayMessage) => void;
  memberMap?: Record<string, string>;
  readReceipts?: Record<string, ReadReceiptEntry>;
  currentUserId?: null | string;
  /** Live session state of the sender when it is a worker (A17 dot). */
  senderStatus?: null | WorkerSessionState;
  /** Opens a worker's read-only QwenPaw sessions (avatar click, C / #1295). */
  onOpenWorkerChats?: (_workerName: string) => void;
}

export { default as EventTile } from './EventTile.vue';
