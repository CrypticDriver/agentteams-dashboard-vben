import type { DisplayMessage, ReadReceiptEntry } from '@/hooks/use-matrix';
import type { AttachmentPayload, ParsedA2uiBlock } from '@/lib/a2ui/parser';
import type {
  RuntimeConfirmationBlock,
  RuntimeReviewReportBlock,
} from '@/lib/a2ui/protocol';
import type { WorkflowPayload } from '@/lib/a2ui/workflow';
import type { FileRef } from '@/lib/file-refs';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type { ConfirmationCardPayload } from '../confirmation-card';
import type {
  AnswerSendResult,
  ConfirmationAnswerField,
} from '../confirmation-reply';
import type { RunEndingPayload } from '../run-ending-note';
import type { ToolCallPayload } from './toolcalls';

import {
  heuristicToInterventionPayload,
  parseInterventionHeuristic,
} from '@/lib/a2ui/intervention-heuristic';
import { isInterventionConfirmation } from '@/lib/a2ui/protocol';

import { isProcessBlock } from './run-process-disclosure';

/**
 * MessageBubble 的 props。
 *
 * 回调一律保留为函数 prop（`:on-reply="fn"`）而不是 emit：原版每个操作按钮
 * 都以「传没传这个回调」决定渲染与否，`onCopy` / `onEdit` /
 * `onSendConfirmation` 还要 await 或用返回值。由于没有声明同名 emit，
 * 父组件写 `@reply="fn"` 与 `:on-reply="fn"` 等价（都落到 `onReply` prop）。
 */
export interface MessageBubbleProps {
  message: DisplayMessage;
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
  /** Opens the owning worker's files panel (team rooms: multi-worker source). */
  onOpenWorkerFiles?: (_message: DisplayMessage) => void;
  /**
   * Opens the owning worker's read-only QwenPaw sessions (C / #1295).
   * Only worker senders get a clickable avatar; humans do not.
   */
  onOpenWorkerChats?: (_workerName: string) => void;
  senderShort?: string;
  memberMap?: Record<string, string>;
  /** Latest m.read receipts of every user in the room (for ✓✓ read indicator). */
  readReceipts?: Record<string, ReadReceiptEntry>;
  currentUserId?: null | string;
  /**
   * Live session state of the sender, when the sender is a worker (A17
   * status dot on the avatar). Undefined for humans / unknown senders.
   */
  senderStatus?: null | WorkerSessionState;
}

// Stable per-sender palette so different workers in a team room are visually
// distinguishable at a glance (avatar + sender name share the same tone).
export interface SenderTone {
  avatar: string;
  name: string;
}

export const SENDER_PALETTE: readonly SenderTone[] = [
  {
    avatar: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
    name: 'text-sky-600 dark:text-sky-400',
  },
  {
    avatar: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
    name: 'text-violet-600 dark:text-violet-400',
  },
  {
    avatar: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
    name: 'text-amber-600 dark:text-amber-400',
  },
  {
    avatar: 'bg-rose-500/15 text-rose-700 dark:text-rose-300',
    name: 'text-rose-600 dark:text-rose-400',
  },
  {
    avatar: 'bg-teal-500/15 text-teal-700 dark:text-teal-300',
    name: 'text-teal-600 dark:text-teal-400',
  },
  {
    avatar: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
    name: 'text-indigo-600 dark:text-indigo-400',
  },
  {
    avatar: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
    name: 'text-orange-600 dark:text-orange-400',
  },
  {
    avatar: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
    name: 'text-cyan-600 dark:text-cyan-400',
  },
];

function senderPaletteIndex(sender: string): number {
  let hash = 0;
  for (let i = 0; i < sender.length; i++) {
    // oxlint-disable-next-line unicorn/prefer-code-point, unicorn/prefer-math-trunc -- 原版哈希按 UTF-16 码元累加并用 `>>> 0` 回绕到 uint32；codePointAt / Math.trunc 会改变结果
    hash = (hash * 31 + sender.charCodeAt(i)) >>> 0;
  }
  return hash % SENDER_PALETTE.length;
}

export function senderPalette(sender: string): SenderTone {
  // 下标恒在 [0, length) 内；断言只是为了过 noUncheckedIndexedAccess。
  return SENDER_PALETTE[senderPaletteIndex(sender)] as SenderTone;
}

export const ICON_PATHS = {
  reply: 'M9 10 4 15l5 5M4 15h11a5 5 0 0 0 0-10h-3',
  thread: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  edit: 'M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z',
  trash:
    'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z',
  copy: 'M8 10a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2zM4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2',
  cancel: 'M6 6l12 12M18 6L6 18',
  resend: 'M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10',
  folder:
    'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z',
} as const;

export function formatMessageTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface ProcessSegments {
  /** 被折进某个过程段的块下标（段首之外的块不再单独渲染）。 */
  folded: Set<number>;
  /** 段首下标 → 该段连续的过程块。 */
  runs: Map<number, ParsedA2uiBlock[]>;
}

/**
 * Worker messages fold their whole process (thinking + tool calls) into one
 * disclosure per contiguous segment: the avatar anchors a compact summary
 * and the result output stays visible below it. Own messages keep the raw
 * rendering so an edited/echoed bubble never hides what the user typed.
 */
export function buildProcessSegments(
  parsedBlocks: ParsedA2uiBlock[],
  isMe: boolean,
): ProcessSegments {
  const runs = new Map<number, ParsedA2uiBlock[]>();
  const folded = new Set<number>();
  if (isMe) return { runs, folded };
  let idx = 0;
  while (idx < parsedBlocks.length) {
    const head = parsedBlocks[idx];
    if (!head || !isProcessBlock(head)) {
      idx += 1;
      continue;
    }
    const start = idx;
    const run: ParsedA2uiBlock[] = [];
    while (idx < parsedBlocks.length) {
      const block = parsedBlocks[idx];
      if (!block || !isProcessBlock(block)) break;
      run.push(block);
      folded.add(idx);
      idx += 1;
    }
    runs.set(start, run);
  }
  return { runs, folded };
}

/**
 * 一个块最终渲染成什么。原版是 `parsedBlocks.map` 里一串按顺序的 `if … return`，
 * 这里把同一串判断原序搬成纯函数，模板只按 `kind` 分支，顺序与条件一条不改。
 */
export type BubbleBlockView =
  | {
      after: string;
      before: string;
      kind: 'heuristic';
      payload: RuntimeConfirmationBlock['payload'];
    }
  | {
      content: string;
      isStreaming: boolean | undefined;
      kind: 'thinking';
      runtime: string | undefined;
    }
  | { kind: 'a2ui'; messages: NonNullable<ParsedA2uiBlock['messages']> }
  | { kind: 'a2ui-streaming' }
  | { kind: 'attachment'; payload: AttachmentPayload }
  | { kind: 'card'; payload: Record<string, unknown> }
  | { kind: 'confirmation'; payload: ConfirmationCardPayload }
  | { kind: 'error'; payload: RunEndingPayload }
  | { kind: 'file_refs'; refs: FileRef[] }
  | { kind: 'intervention'; payload: RuntimeConfirmationBlock['payload'] }
  | { kind: 'none' }
  | { kind: 'process'; run: ParsedA2uiBlock[] }
  | { kind: 'review'; payload: RuntimeReviewReportBlock['payload'] }
  | { kind: 'text'; text: string }
  | { kind: 'tool_call'; payload: ToolCallPayload; runtime: string | undefined }
  | { kind: 'workflow'; payload: WorkflowPayload };

export function resolveBlockView(
  block: ParsedA2uiBlock,
  idx: number,
  ctx: {
    /** 是否传了 onSendConfirmation（决定确认卡 / 启发式干预卡出不出）。 */
    canConfirm: boolean;
    message: DisplayMessage;
    segments: ProcessSegments;
  },
): BubbleBlockView {
  const { canConfirm, message, segments } = ctx;
  const processRun = segments.runs.get(idx);
  if (processRun) return { kind: 'process', run: processRun };
  if (segments.folded.has(idx)) return { kind: 'none' };
  if (block.type === 'confirmation' && canConfirm) {
    // F2.1 分流：v2 结构化提问（question/options/questions）走
    // 选项式干预卡；v1 二态工具确认保持原卡（向后兼容）。
    if (isInterventionConfirmation(block)) {
      return {
        kind: 'intervention',
        payload: (block as RuntimeConfirmationBlock).payload,
      };
    }
    return {
      kind: 'confirmation',
      payload: block.payload as unknown as ConfirmationCardPayload,
    };
  }
  if (block.type === 'review.report') {
    // F3.1 结构化审查报告卡；无结构时本分支不触发，
    // 消息照常走 Markdown 渲染（降级不丢内容）。
    return {
      kind: 'review',
      payload: block.payload as unknown as RuntimeReviewReportBlock['payload'],
    };
  }
  if (block.type === 'tool_call') {
    return {
      kind: 'tool_call',
      payload: block.payload as ToolCallPayload,
      runtime: block.runtimeHint,
    };
  }
  if (block.type === 'workflow') {
    return { kind: 'workflow', payload: block.payload as WorkflowPayload };
  }
  if (block.type === 'thinking') {
    return {
      kind: 'thinking',
      content: block.content || '',
      isStreaming: block.isStreaming ?? message.isStreaming,
      runtime: block.runtimeHint,
    };
  }
  if (block.type === 'error' && block.payload) {
    return {
      kind: 'error',
      payload: block.payload as unknown as RunEndingPayload,
    };
  }
  if (block.type === 'card') {
    return { kind: 'card', payload: block.payload as Record<string, unknown> };
  }
  if (block.type === 'a2ui' && block.isStreaming) {
    return { kind: 'a2ui-streaming' };
  }
  if (block.type === 'a2ui' && block.messages) {
    return { kind: 'a2ui', messages: block.messages };
  }
  if (block.type === 'attachment' && block.payload) {
    return {
      kind: 'attachment',
      payload: block.payload as unknown as AttachmentPayload,
    };
  }
  if (block.type === 'file_refs' && block.refs && block.refs.length > 0) {
    return { kind: 'file_refs', refs: block.refs };
  }
  if (block.type === 'text' && block.text) {
    // F2.1 降级完整形态：上游未发 v2 块时，Agent 文本回复中的
    // 「问句 + 编号选项」升格为选项式干预卡（提交转自然语言
    // 消息回房间）。发卡片能力在 Dashboard 侧，不依赖上游。
    // 按 text block 逐个判定：多块消息里每块各自渲染，避免
    // 整条消息判定后同一张卡在多个块上重复出现。block.text
    // 可能是 formatted_body 的 HTML 片段，解析器内部会先剥标签。
    const heuristic =
      !message.isMe && !message.isStreaming
        ? parseInterventionHeuristic(block.text)
        : null;
    if (heuristic && canConfirm) {
      return {
        kind: 'heuristic',
        before: heuristic.before,
        after: heuristic.after,
        payload: heuristicToInterventionPayload(
          heuristic,
          `heuristic:${message.eventId ?? message.id}:${idx}`,
        ),
      };
    }
    return { kind: 'text', text: block.text };
  }
  return { kind: 'none' };
}

/** 复制回调（必传形态），供 `MessageBubble-copy-action.vue` 声明 prop。 */
export type MessageCopyHandler = NonNullable<MessageBubbleProps['onCopy']>;
