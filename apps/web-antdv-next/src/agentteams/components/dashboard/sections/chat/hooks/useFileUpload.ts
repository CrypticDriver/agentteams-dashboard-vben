import type { DisplayMessage } from '@/hooks/use-matrix';

import type { MaybeRefOrGetter, Ref } from 'vue';

import type { MentionEntry } from '../chat-composer';
import type {
  ChatSystemNotice,
  LocalOutboundMessage,
} from '../structures/MessageList';

import { readonly, ref, toValue } from 'vue';

/**
 * File upload to the Matrix homeserver, then send it as an `m.image` /
 * `m.file` message so it appears in the room timeline like any other
 * message. Extracted from ChatRoom so the upload state machine is unit
 * testable independently of the surrounding UI.
 *
 * The composable owns:
 *   - `isUploading` flag (rendering the spinner)
 *   - Optimistic local message lifecycle (sending → sent → error)
 *   - System notice emission when the upload or send fails
 *
 * It delegates the actual transport to the caller-supplied mutations so the
 * composable stays free of `use-matrix`/`useMatrixStore` imports (easier
 * testing).
 *
 * 入参形态（对原版）：`roomId` / `isLoggedIn` / `userId` 随房间与登录态变化，
 * 接受 ref / getter / 普通值，在 `upload()` 调用时读取当时的值（原版靠
 * `useCallback([input, …])` 每次渲染换新闭包达到同样效果）；其余函数字段是普通函数。
 * 返回值：`isUploading` 是只读 ref，`upload` 是普通函数。
 */
export interface UseFileUploadInput {
  roomId: MaybeRefOrGetter<string>;
  isLoggedIn: MaybeRefOrGetter<boolean>;
  userId: MaybeRefOrGetter<null | string>;
  /** Async resolver for the upload step — typically `useMatrixUploadMedia`. */
  upload: (_input: {
    file: File;
    roomId: string;
  }) => Promise<{ content_uri: string }>;
  /**
   * Fires the final send. `onSuccess`/`onError` let the caller mutate local
   *  message state and propagate errors to the user.
   */
  send: (
    _args: { body: string; extra: Record<string, unknown>; roomId: string },
    _callbacks: {
      onError: (_err: Error) => void;
      onSuccess: () => void;
    },
  ) => void;
  /** Push / patch / remove optimistic local messages. */
  pushLocal: (_message: LocalOutboundMessage) => void;
  patchLocal: (
    _clientId: string,
    _patch: Partial<LocalOutboundMessage>,
  ) => void;
  removeLocal: (_clientId: string) => void;
  /** Emit a system notice (e.g. rate limit, network failure). */
  pushSystemNotice: (_notice: ChatSystemNotice) => void;
  /**
   * Build a system notice from a thrown error (kept as a callback so the
   *  composable does not import the builder directly and stays host-agnostic).
   */
  buildSystemNotice: (
    _err: unknown,
    _payload: {
      content: string;
      mentions?: MentionEntry[];
      replyTo?: DisplayMessage | null;
    },
    _counter: number,
  ) => ChatSystemNotice;
}

export interface UseFileUploadResult {
  isUploading: Readonly<Ref<boolean>>;
  upload: (_file: File) => Promise<void>;
}

export function useFileUpload(input: UseFileUploadInput): UseFileUploadResult {
  const isUploading = ref(false);
  // 原版是 `useState(0)`：不参与渲染，只在 upload 内读写，用普通变量。
  let noticeCounter = 0;

  async function upload(file: File): Promise<void> {
    const roomId = toValue(input.roomId);
    const userId = toValue(input.userId);
    if (!roomId || !toValue(input.isLoggedIn) || !userId) return;
    isUploading.value = true;
    // 原版的 `noticeCounter` 是这次 upload 闭包创建时的 state 值：同一次上传里
    // 失败回调算出的 `next` 都基于它（而不是基于"当前最新值"）。这里在入口处
    // 取一份快照复现同样的取值。
    const counterAtStart = noticeCounter;
    const cid = `local-${Date.now()}-${counterAtStart}`;
    const isImage = file.type.startsWith('image/');
    input.pushLocal({
      clientId: cid,
      sender: userId,
      senderShort: userId.startsWith('@')
        ? (userId.split(':')[0] ?? '').slice(1)
        : userId,
      content: file.name,
      timestamp: Date.now(),
      status: 'sending',
    });
    try {
      const { content_uri } = await input.upload({ roomId, file });
      const extra: Record<string, unknown> = {
        msgtype: isImage ? 'm.image' : 'm.file',
        url: content_uri,
        info: {
          mimetype: file.type || 'application/octet-stream',
          size: file.size,
        },
      };
      input.send(
        { roomId, body: file.name, extra },
        {
          onSuccess: () => input.removeLocal(cid),
          onError: (err) => {
            input.patchLocal(cid, { status: 'error', error: err.message });
            const next = counterAtStart + 1;
            noticeCounter = next;
            input.pushSystemNotice(
              input.buildSystemNotice(err, { content: file.name }, next),
            );
          },
        },
      );
    } catch (error) {
      input.patchLocal(cid, {
        status: 'error',
        error: error instanceof Error ? error.message : '上传失败',
      });
      const next = counterAtStart + 1;
      noticeCounter = next;
      input.pushSystemNotice(
        input.buildSystemNotice(error, { content: file.name }, next),
      );
    } finally {
      isUploading.value = false;
    }
  }

  return { isUploading: readonly(isUploading), upload };
}
