import type { DisplayMessage, useMatrixSendMessage } from '@/hooks/use-matrix';
import type { FileRef } from '@/lib/file-refs';

import type { MaybeRefOrGetter, ShallowRef } from 'vue';

import type { MentionEntry } from '../chat-composer';
import type { ConfirmationAnswerField } from '../confirmation-reply';
import type {
  ChatSystemNotice,
  LocalOutboundMessage,
} from '../structures/MessageList';

import { shallowRef, toValue } from 'vue';

import { FILE_REFS_CONTENT_KEY } from '@/lib/file-refs';
import { getRateLimitRetryDelay, MatrixRequestError } from '@/lib/matrix-api';

import { buildAnswerContent } from '../confirmation-reply';

/**
 * 入参形态（对原版）：`roomId` / `isLoggedIn` / `userId` 随房间与登录态变化，接受
 * ref / getter / 普通值，在各函数被调用时读取当时的值（原版靠 `useCallback` 依赖
 * 每次渲染换新闭包）；`sendMutation` 是 `useMatrixSendMessage()` 的返回值（只用它的
 * `mutate`），`markAllRead` 是普通函数。
 */
interface UseOutboundMessagesParams {
  roomId: MaybeRefOrGetter<string>;
  isLoggedIn: MaybeRefOrGetter<boolean>;
  userId: MaybeRefOrGetter<null | string>;
  sendMutation: ReturnType<typeof useMatrixSendMessage>;
  markAllRead: (_targetOverride?: string) => void;
}

export interface SendOutboundParams {
  content: string;
  options?: { html?: boolean };
  mentions?: MentionEntry[];
  replyTo?: DisplayMessage | null;
  clientId?: string;
  msgtype?: string;
  /** Workspace file references attached to this message (#87). */
  fileRefs?: FileRef[];
  /** Card event this reply answers (HITL correlation via m.reference). */
  referenceEventId?: string;
  /** 干预卡的结构化答复（方案 v3 C-3），并进 content 的自定义字段。 */
  answer?: ConfirmationAnswerField;
}

/**
 * 返回值形态（对原版）：`localMessages` / `systemNotices` 是 ref（原版是 state 数组，
 * 每次更新都换新数组，这里同样整体替换，条目对象的身份保持稳定），其余是普通函数。
 */
export interface UseOutboundMessagesResult {
  localMessages: Readonly<ShallowRef<LocalOutboundMessage[]>>;
  systemNotices: Readonly<ShallowRef<ChatSystemNotice[]>>;
  pushLocal: (_message: LocalOutboundMessage) => void;
  patchLocal: (
    _clientId: string,
    _patch: Partial<LocalOutboundMessage>,
  ) => void;
  removeLocal: (_clientId: string) => void;
  pushSystemNotice: (_notice: ChatSystemNotice) => void;
  removeSystemNotice: (_notice: ChatSystemNotice) => void;
  sendOutbound: (_params: SendOutboundParams) => Promise<boolean>;
  handleRetryNotice: (_notice: ChatSystemNotice) => void;
  buildSystemNotice: typeof buildSystemNoticeFromError;
}

export function useOutboundMessages({
  roomId,
  isLoggedIn,
  userId,
  sendMutation,
  markAllRead,
}: UseOutboundMessagesParams): UseOutboundMessagesResult {
  const localMessages = shallowRef<LocalOutboundMessage[]>([]);
  const systemNotices = shallowRef<ChatSystemNotice[]>([]);
  let noticeCounter = 0;
  let localCounter = 0;

  function removeLocal(clientId: string): void {
    localMessages.value = localMessages.value.filter(
      (m) => m.clientId !== clientId,
    );
  }

  function pushLocal(message: LocalOutboundMessage): void {
    localMessages.value = [...localMessages.value, message];
  }

  function patchLocal(
    clientId: string,
    patch: Partial<LocalOutboundMessage>,
  ): void {
    localMessages.value = localMessages.value.map((m) =>
      m.clientId === clientId ? { ...m, ...patch } : m,
    );
  }

  function pushSystemNotice(notice: ChatSystemNotice): void {
    const prev = systemNotices.value;
    // De-duplicate on identical messages: refresh the countdown instead of
    // stacking an endless pile of banners on repeated throttling.
    const existing = prev.find(
      (n) => n.kind === notice.kind && n.message === notice.message,
    );
    systemNotices.value = existing
      ? prev.map((n) =>
          n.id === existing.id
            ? {
                ...n,
                createdAt: Date.now(),
                retryAfterMs: notice.retryAfterMs,
                autoRetry: notice.autoRetry,
              }
            : n,
        )
      : [...prev, notice];
  }

  function sendOutbound(params: SendOutboundParams): Promise<boolean> {
    const currentRoomId = toValue(roomId);
    const currentUserId = toValue(userId);
    // 返回值 = 「这条消息是否真的进了房间」。干预卡靠它决定该不该翻成已答复，
    // 所以未登录 / 没有房间时也必须是明确的 false，而不是 undefined。
    if (!currentRoomId || !toValue(isLoggedIn) || !currentUserId) {
      return Promise.resolve(false);
    }
    const {
      content,
      options,
      mentions,
      replyTo,
      clientId,
      msgtype,
      fileRefs,
      referenceEventId,
      answer,
    } = params;

    // Only mentions that still appear in the final text are sent (the user may
    // have typed more after inserting them, or deleted the placeholder again).
    const activeMentions = (mentions ?? []).filter((m) =>
      content.includes(m.placeholder),
    );
    const mentionUserIds = activeMentions.map((m) => m.userId);
    const mentionData =
      mentionUserIds.length > 0
        ? { 'm.mentions': { user_ids: mentionUserIds } }
        : {};

    // Build a Matrix-compatible formatted body with clickable mention links
    // (https://matrix.to/#/userId). Without these the receiver only sees the
    // raw "@name" text and the mention is not actionable.
    let formattedBody: string | undefined = options?.html ? content : undefined;
    if (activeMentions.length > 0) {
      let body = formattedBody ?? content;
      for (const m of activeMentions) {
        const link = `<a href="https://matrix.to/#/${encodeURIComponent(m.userId)}">${m.displayName}</a>`;
        body = body.replaceAll(m.placeholder, link);
      }
      formattedBody = body;
    }
    const cid = clientId ?? `local-${Date.now()}-${++localCounter}`;

    // First attempt renders an optimistic "sending" bubble; a retry keeps the
    // existing entry and flips it back to sending.
    if (!clientId) {
      localMessages.value = [
        ...localMessages.value,
        {
          clientId: cid,
          sender: currentUserId,
          senderShort: currentUserId.startsWith('@')
            ? (currentUserId.split(':')[0] ?? '').slice(1)
            : currentUserId,
          content,
          formattedContent:
            formattedBody ?? (options?.html ? content : undefined),
          mentions,
          replyTo,
          fileRefs,
          timestamp: Date.now(),
          status: 'sending' as const,
        },
      ];
    }

    return new Promise<boolean>((resolve) => {
      sendMutation.mutate(
        {
          roomId: currentRoomId,
          body: content,
          formattedBody,
          extra: {
            ...mentionData,
            ...(msgtype ? { msgtype } : {}),
            ...(fileRefs && fileRefs.length > 0
              ? { [FILE_REFS_CONTENT_KEY]: { refs: fileRefs } }
              : {}),
            ...buildAnswerContent(answer),
          },
          relatesTo: replyTo
            ? { 'm.in_reply_to': { event_id: replyTo.eventId || replyTo.id } }
            : referenceEventId
              ? { rel_type: 'm.reference', event_id: referenceEventId }
              : undefined,
        },
        {
          onSuccess: (data) => {
            removeLocal(cid);
            // Sending a message advances the read position to the sent event.
            markAllRead(data?.event_id);
            resolve(true);
          },
          onError: (err) => {
            patchLocal(cid, { status: 'error', error: err.message });
            pushSystemNotice(
              buildSystemNoticeFromError(
                err,
                { content, mentions, replyTo, referenceEventId, answer },
                ++noticeCounter,
              ),
            );
            // 失败不 reject：调用方都是 fire-and-forget，reject 会变成未处理的
            // Promise rejection；用 false 让干预卡能显示「未写入房间」并允许重试。
            resolve(false);
          },
        },
      );
    });
  }

  function removeSystemNotice(notice: ChatSystemNotice): void {
    systemNotices.value = systemNotices.value.filter((n) => n.id !== notice.id);
  }

  function handleRetryNotice(notice: ChatSystemNotice): void {
    const payload = notice.retryPayload;
    systemNotices.value = systemNotices.value.filter((n) => n.id !== notice.id);
    if (payload && toValue(roomId) && toValue(isLoggedIn) && toValue(userId)) {
      // 同原版：重试是 fire-and-forget，结果由 sendOutbound 内部的回调处理。
      void sendOutbound({
        content: payload.content,
        mentions: payload.mentions,
        replyTo: payload.replyTo,
        referenceEventId: payload.referenceEventId,
        answer: payload.answer,
      });
    }
  }

  return {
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
  };
}

function buildSystemNoticeFromError(
  err: unknown,
  payload: {
    answer?: ConfirmationAnswerField;
    content: string;
    mentions?: MentionEntry[];
    referenceEventId?: string;
    replyTo?: DisplayMessage | null;
  },
  id: number,
): ChatSystemNotice {
  const retryAfterMs = getRateLimitRetryDelay(err);
  const isRateLimited = err instanceof MatrixRequestError && err.isRateLimited;
  if (isRateLimited) {
    return {
      id,
      kind: 'rate-limited',
      message: `消息发送失败：服务商限流中，${Math.ceil(retryAfterMs / 1000)} 秒后自动重试`,
      createdAt: Date.now(),
      retryAfterMs,
      autoRetry: true,
      retryPayload: payload,
    };
  }
  return {
    id,
    kind: 'error',
    message: `消息发送失败：${err instanceof Error ? err.message : '未知错误'}`,
    createdAt: Date.now(),
    autoRetry: false,
    retryPayload: payload,
  };
}
