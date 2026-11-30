import type {
  ReadReceiptEntry,
  RoomMeta,
  TypingUser,
} from '@/lib/matrix-ephemeral-stores';

// Vue Query hooks for Matrix Client-Server API
import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { computed, onScopeDispose, toValue, watch } from 'vue';

import { matrixApi } from '@/lib/matrix-api';
import { recordSearchProbe } from '@/lib/matrix-capabilities';
import {
  useReceiptStore,
  useRoomMetaStore,
  useTypingStore,
} from '@/lib/matrix-ephemeral-stores';
import { mergeRawEventsInto } from '@/lib/matrix-events';
import { useMatrixStore } from '@/lib/matrix-store';
import { consumeBufferedEvents } from '@/lib/matrix-sync-buffer';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';

export {
  useReceiptStore,
  useRoomMetaStore,
  useTypingStore,
} from '@/lib/matrix-ephemeral-stores';
export type {
  ReadReceiptEntry,
  RoomMeta,
  TypingUser,
} from '@/lib/matrix-ephemeral-stores';
export {
  formatMatrixEvent,
  formatMatrixEvents,
  isMatrixAgentStatus,
  isMessageReadByOthers,
  mergeAnswerFragments,
  mergeRawEventsInto,
  mergeTimelineEvents,
} from '@/lib/matrix-events';
export type { DisplayMessage, RoomMember } from '@/lib/matrix-events';

// Helper to get Matrix connection params
function useMatrixParams() {
  return useMatrixStore();
}

// ============ Room Messages (Infinite Scroll) ============

/** Read-only accessor for a single room's meta. */
export function useRoomMeta(
  roomId: MaybeRefOrGetter<null | string>,
): ComputedRef<RoomMeta | undefined> {
  return useRoomMetaStore((s) => {
    const rid = toValue(roomId);
    return rid ? s.meta[rid] : undefined;
  });
}

const EMPTY_RECEIPTS: Record<string, ReadReceiptEntry> = {};

/** Latest m.read receipts of every other user in a room. */
export function useMatrixReadReceipts(
  roomId: MaybeRefOrGetter<null | string>,
): ComputedRef<Record<string, ReadReceiptEntry>> {
  return useReceiptStore(
    (s) => s.receipts[toValue(roomId) ?? ''] ?? EMPTY_RECEIPTS,
  );
}

/**
 * 房间内容全文检索（方案 v3 B-1）。
 *
 * 与消息分页不共用 queryKey：检索词变了不能把已加载的时间线刷掉。
 * `limit` 取 100 是给「命中很多但只想跳过去」的场景一次性多拿一些；再多靠 nextBatch。
 * 最少 2 个字符才发请求：单字在中文房间里几乎必然命中几十条，既慢又没用。
 */
export function useMatrixRoomSearch(
  roomId: MaybeRefOrGetter<null | string>,
  term: MaybeRefOrGetter<string>,
  options: { enabled?: MaybeRefOrGetter<boolean | undefined> } = {},
) {
  const matrix = useMatrixParams();
  const trimmed = computed(() => toValue(term).trim());

  return useQuery({
    queryKey: computed(() => [
      'matrix-room-search',
      toValue(roomId),
      trimmed.value,
    ]),
    queryFn: async () => {
      const { homeserver, accessToken } = matrix.value;
      const rid = toValue(roomId);
      if (!homeserver || !accessToken || !rid)
        return { hits: [], unsupported: false };
      const result = await matrixApi.searchRoomMessages(
        homeserver,
        accessToken,
        rid,
        trimmed.value,
        {
          limit: 100,
        },
      );
      // /search 关掉索引时返回的是错误码而不是空结果，所以只有真发过一次请求
      // 才拿得到确定答案；记下来给能力弹层（B-6）显示「已实测」。
      recordSearchProbe(result.unsupported, result.reason);
      return result;
    },
    enabled: () =>
      toValue(options.enabled) !== false &&
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken &&
      trimmed.value.length >= 2,
    // 搜索是边打字边触发的，同一个房间同一个词短期内不再打上游。
    staleTime: 30_000,
  });
}

/**
 * 跨房间消息检索（方案 v3 B-1 的延伸：命令面板里的 `message` 实体）。
 *
 * 与 useMatrixRoomSearch 的差别只有一处：不带房间约束，服务端在该用户已加入的
 * 全部房间里搜。命中项的房间从 `hit.event.room_id` 上取——`/search` 返回的事件
 * 自带这个字段，所以不需要为每条命中再发一次请求。
 */
export function useMatrixMessageSearch(
  term: MaybeRefOrGetter<string>,
  options: { enabled?: MaybeRefOrGetter<boolean | undefined> } = {},
) {
  const matrix = useMatrixParams();
  const trimmed = computed(() => toValue(term).trim());

  return useQuery({
    queryKey: computed(() => ['matrix-message-search', trimmed.value]),
    queryFn: () =>
      matrixApi
        .searchRoomMessages(
          matrix.value.homeserver ?? '',
          matrix.value.accessToken ?? '',
          null,
          trimmed.value,
          {
            limit: 20,
          },
        )
        // 与房间内检索同一个口径：跑过一次就记下实测结论（B-6）。
        .then((result) => {
          recordSearchProbe(result.unsupported, result.reason);
          return result;
        }),
    enabled: () =>
      toValue(options.enabled) !== false &&
      matrix.value.isLoggedIn &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken &&
      trimmed.value.length >= 2,
    staleTime: 30_000,
  });
}

export function useMatrixRoomMessages(roomId: MaybeRefOrGetter<null | string>) {
  const matrix = useMatrixParams();

  return useInfiniteQuery({
    queryKey: computed(() => ['matrix-messages', toValue(roomId)]),
    queryFn: async ({ pageParam }) => {
      const { homeserver, accessToken } = matrix.value;
      const rid = toValue(roomId);
      if (!homeserver || !accessToken || !rid) {
        return { chunk: [], start: '', end: '' };
      }
      const data = await matrixApi.getRoomMessages(
        homeserver,
        accessToken,
        rid,
        {
          dir: 'b',
          limit: 50,
          from: pageParam as string | undefined,
        },
      );
      // Element-style realtime: replay the /sync events that arrived while
      // this room had no message cache (buffered by useGlobalMatrixSync).
      // Only the first page (latest events) participates — history pages
      // fetched via "load more" are immutable.
      if (pageParam === undefined) {
        const buffered = consumeBufferedEvents(rid);
        if (buffered.length > 0) {
          data.chunk = mergeRawEventsInto(data.chunk, buffered);
        }
      }
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.end || undefined,
    enabled: () =>
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken,
    staleTime: 5000,
  });
}

// ============ Room Members ============

export function useMatrixRoomMembers(roomId: MaybeRefOrGetter<null | string>) {
  const matrix = useMatrixParams();

  return useQuery({
    queryKey: computed(() => ['matrix-members', toValue(roomId)]),
    queryFn: async () => {
      const { homeserver, accessToken } = matrix.value;
      const rid = toValue(roomId);
      if (!homeserver || !accessToken || !rid) return { chunk: [] };
      return matrixApi.getRoomMembers(homeserver, accessToken, rid);
    },
    enabled: () =>
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken,
    staleTime: 30_000,
  });
}

// ============ Room State ============

export function useMatrixRoomState(roomId: MaybeRefOrGetter<null | string>) {
  const matrix = useMatrixParams();

  return useQuery({
    queryKey: computed(() => ['matrix-state', toValue(roomId)]),
    queryFn: async () => {
      const { homeserver, accessToken } = matrix.value;
      const rid = toValue(roomId);
      if (!homeserver || !accessToken || !rid) return [];
      return matrixApi.getRoomState(homeserver, accessToken, rid);
    },
    enabled: () =>
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken,
    staleTime: 60_000,
  });
}

export function useMatrixSendMessage() {
  const queryClient = useQueryClient();
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({
      roomId,
      body,
      formattedBody,
      extra,
      mentions,
      relatesTo,
    }: {
      body: string;
      extra?: Record<string, unknown>;
      formattedBody?: string;
      mentions?: { user_ids: string[] };
      relatesTo?: {
        event_id?: string;
        'm.in_reply_to'?: { event_id: string };
        rel_type?: string;
      };
      roomId: string;
    }) => {
      const { homeserver, accessToken } = matrix.value;
      if (!homeserver || !accessToken)
        throw new Error('Not logged in to Matrix');
      return matrixApi.sendMessage(homeserver, accessToken, roomId, body, {
        format: formattedBody ? 'org.matrix.custom.html' : undefined,
        formattedBody,
        mentions,
        relatesTo,
        ...extra,
      });
    },
    onSuccess: (_, variables) => {
      // Invalidate messages query to refetch
      queryClient.invalidateQueries({
        queryKey: ['matrix-messages', variables.roomId],
      });
      // Thread replies must refresh the thread view too.
      if (variables.relatesTo?.rel_type === 'm.thread') {
        queryClient.invalidateQueries({
          queryKey: [
            'matrix-thread',
            variables.roomId,
            variables.relatesTo.event_id,
          ],
        });
      }
    },
  });
}

// ============ Thread Messages ============

/**
 * Fetches the replies in a thread (relations of type m.thread pointing at the
 * root event). Used by ThreadPanel; thread replies are excluded from the main
 * timeline by formatMatrixEvents.
 */
export function useMatrixThreadMessages(
  roomId: MaybeRefOrGetter<null | string>,
  threadId: MaybeRefOrGetter<null | string>,
) {
  const matrix = useMatrixParams();

  return useQuery({
    queryKey: computed(() => [
      'matrix-thread',
      toValue(roomId),
      toValue(threadId),
    ]),
    queryFn: async () => {
      const { homeserver, accessToken } = matrix.value;
      const rid = toValue(roomId);
      const tid = toValue(threadId);
      if (!homeserver || !accessToken || !rid || !tid) {
        return { chunk: [], next_batch: '' };
      }
      return matrixApi.getRoomRelations(
        homeserver,
        accessToken,
        rid,
        tid,
        'm.thread',
        {
          limit: 50,
        },
      );
    },
    enabled: () =>
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!toValue(threadId) &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken,
    staleTime: 5000,
  });
}

// ============ Read Marker (m.fully_read) ============

export function useMatrixReadMarker(roomId: MaybeRefOrGetter<null | string>) {
  const matrix = useMatrixParams();

  return useQuery({
    queryKey: computed(() => ['matrix-read-marker', toValue(roomId)]),
    queryFn: async () => {
      const { homeserver, accessToken, userId } = matrix.value;
      const rid = toValue(roomId);
      if (!homeserver || !accessToken || !userId || !rid)
        return { event_id: '' };
      return matrixApi.getReadMarker(homeserver, accessToken, userId, rid);
    },
    enabled: () =>
      matrix.value.isLoggedIn &&
      !!toValue(roomId) &&
      !!matrix.value.userId &&
      !!matrix.value.homeserver &&
      !!matrix.value.accessToken,
    staleTime: 30_000,
  });
}

export function useMatrixSetReadMarker() {
  const queryClient = useQueryClient();
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({
      roomId,
      eventId,
    }: {
      eventId: string;
      roomId: string;
    }) => {
      const { homeserver, accessToken, userId } = matrix.value;
      if (!homeserver || !accessToken || !userId) return;
      return matrixApi.setReadMarker(
        homeserver,
        accessToken,
        userId,
        roomId,
        eventId,
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['matrix-read-marker', variables.roomId],
      });
    },
  });
}

/**
 * Sends an m.read receipt for a message. Best-effort: failures are logged and
 * never disturb the UI (the read position still flows through m.fully_read).
 */
export function useMatrixSendReadReceipt() {
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({
      roomId,
      eventId,
    }: {
      eventId: string;
      roomId: string;
    }) => {
      const { homeserver, accessToken } = matrix.value;
      if (!homeserver || !accessToken) return;
      return matrixApi.sendReadReceipt(
        homeserver,
        accessToken,
        roomId,
        eventId,
      );
    },
    onError: (err) => {
      console.warn('Failed to send read receipt:', err);
    },
  });
}

// ============ Edit / Redact Message Mutations ============

export function useMatrixEditMessage() {
  const queryClient = useQueryClient();
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({
      roomId,
      eventId,
      body,
      msgtype,
    }: {
      body: string;
      eventId: string;
      msgtype?: string;
      roomId: string;
    }) => {
      const { homeserver, accessToken } = matrix.value;
      if (!homeserver || !accessToken)
        throw new Error('Not logged in to Matrix');
      return matrixApi.editMessage(
        homeserver,
        accessToken,
        roomId,
        eventId,
        body,
        { msgtype },
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['matrix-messages', variables.roomId],
      });
      queryClient.invalidateQueries({
        queryKey: ['matrix-thread', variables.roomId],
      });
    },
  });
}

export function useMatrixRedactMessage() {
  const queryClient = useQueryClient();
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({
      roomId,
      eventId,
      reason,
    }: {
      eventId: string;
      reason?: string;
      roomId: string;
    }) => {
      const { homeserver, accessToken } = matrix.value;
      if (!homeserver || !accessToken)
        throw new Error('Not logged in to Matrix');
      return matrixApi.redactMessage(
        homeserver,
        accessToken,
        roomId,
        eventId,
        reason,
      );
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({
        queryKey: ['matrix-messages', variables.roomId],
      });
      queryClient.invalidateQueries({
        queryKey: ['matrix-thread', variables.roomId],
      });
    },
  });
}

// ============ Upload Media Mutation ============

export function useMatrixUploadMedia() {
  const matrix = useMatrixParams();

  return useMutation({
    mutationFn: async ({ roomId, file }: { file: File; roomId: string }) => {
      const { homeserver, accessToken } = matrix.value;
      if (!homeserver || !accessToken)
        throw new Error('Not logged in to Matrix');
      return matrixApi.uploadMedia(homeserver, accessToken, roomId, file);
    },
  });
}

interface TypingTarget {
  accessToken: null | string;
  homeserver: null | string;
  isLoggedIn: boolean;
  roomId: null | string;
  userId: null | string;
}

/**
 * Higher-level typing notifier that mirrors element-web behaviour:
 * - `notifyTyping()` starts (or refreshes) a typing notification and arms an
 *   idle timer that automatically sends `typing: false` after the user stops
 *   typing. It also throttles refresh notifications so we never send more
 *   than one `typing: true` per throttle window.
 * - `stopTyping()` immediately sends `typing: false` and disarms the timer.
 *
 * The caller MUST invoke `stopTyping()` on unmount / room switch so the
 * homeserver does not keep showing a stale "typing" state for up to 30s.
 */
export function useTypingNotification(
  roomId: MaybeRefOrGetter<null | string>,
  options: { idleMs?: number; throttleMs?: number } = {},
) {
  const { idleMs = 4000, throttleMs = 4000 } = options;
  const matrix = useMatrixParams();
  let idleTimer: null | ReturnType<typeof setTimeout> = null;
  let lastSent = 0;
  let isTyping = false;

  const currentTarget = (): TypingTarget => ({
    homeserver: matrix.value.homeserver,
    accessToken: matrix.value.accessToken,
    userId: matrix.value.userId,
    roomId: toValue(roomId),
    isLoggedIn: matrix.value.isLoggedIn,
  });

  const clearIdleTimer = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const send = (typing: boolean, target: TypingTarget = currentTarget()) => {
    const { homeserver, accessToken, userId, isLoggedIn } = target;
    if (!homeserver || !accessToken || !userId || !target.roomId || !isLoggedIn)
      return;
    matrixApi
      .sendTyping(homeserver, accessToken, target.roomId, userId, typing)
      .catch(() => {
        // fire-and-forget
      });
  };

  const stopTypingFor = (target?: TypingTarget) => {
    clearIdleTimer();
    if (isTyping) {
      isTyping = false;
      send(false, target);
    }
  };

  const stopTyping = () => stopTypingFor();

  const notifyTyping = () => {
    const now = Date.now();
    if (!isTyping || now - lastSent >= throttleMs) {
      isTyping = true;
      lastSent = now;
      send(true);
    }
    clearIdleTimer();
    idleTimer = setTimeout(() => {
      isTyping = false;
      send(false);
    }, idleMs);
  };

  // Stop typing on unmount / room switch
  watch(
    [
      () => matrix.value.homeserver,
      () => matrix.value.accessToken,
      () => matrix.value.userId,
      () => toValue(roomId),
      () => matrix.value.isLoggedIn,
    ],
    ([homeserver, accessToken, userId, rid, isLoggedIn], _prev, onCleanup) => {
      onCleanup(() =>
        stopTypingFor({
          homeserver,
          accessToken,
          userId,
          roomId: rid,
          isLoggedIn,
        }),
      );
    },
    { immediate: true, flush: 'sync' },
  );

  return { notifyTyping, stopTyping };
}

// ============ Typing Users Hook ============

const EMPTY_TYPING_USERS: TypingUser[] = [];

export function useMatrixTypingUsers(
  roomId: MaybeRefOrGetter<string>,
): ComputedRef<TypingUser[]> {
  const userId = useMatrixStore((s) => s.userId);
  const typingUsers = useTypingStore(
    (s) => s.typingUsers[toValue(roomId)] ?? EMPTY_TYPING_USERS,
  );

  // Clear expired typing indicators periodically
  const interval = setInterval(() => {
    useTypingStore.getState().clearExpired();
  }, 5000);
  onScopeDispose(() => clearInterval(interval));

  // Filter out current user
  return computed(() =>
    typingUsers.value.filter((u) => u.userId !== userId.value),
  );
}

// ============ Login Mutation ============

export function useMatrixLogin() {
  const login = useMatrixStore.getState().login;
  return useMutation({
    mutationFn: async ({
      homeserver,
      username,
      password,
    }: {
      homeserver: string;
      password: string;
      username: string;
    }) => {
      const success = await login(homeserver, username, password);
      if (!success) throw new Error('Login failed');
      return true;
    },
  });
}
