import type {
  WorkerAgentStatusInfo,
  WorkerSessionState,
} from '@/lib/worker-session-state';

import type { ComputedRef, MaybeRefOrGetter, ShallowRef } from 'vue';

import { computed, toValue } from 'vue';

import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useRoomMetaStore, useTypingStore } from '@/hooks/use-matrix';
import { useExternalStore } from '@/lib/use-external-store';
import {
  roomWorkerState,
  TICK_MS,
  workerSessionState,
} from '@/lib/worker-session-state';

/**
 * matrixUserID → runtime task-level status, from the polled worker list
 * (15s). Older controllers (no worker-agent-status fields) yield entries
 * with all fields undefined — the derivation then falls back to typing +
 * message age. Consumed by the per-sender message-bubble dots in ChatRoom.
 */
export function useWorkerAgentStatusMap(): ComputedRef<
  Record<string, WorkerAgentStatusInfo & { phase?: string }>
> {
  const { data: workers } = useWorkers();
  return computed(() => {
    const map: Record<string, WorkerAgentStatusInfo & { phase?: string }> = {};
    for (const w of workers.value ?? []) {
      if (!w.matrixUserID) continue;
      map[w.matrixUserID] = {
        agentStatus: w.agentStatus,
        runningTaskCount: w.runningTaskCount,
        lastFinishAt: w.lastFinishAt,
        lastRunAt: w.lastRunAt,
        phase: w.phase,
      };
    }
    return map;
  });
}

/**
 * Shared 60s clock driving the done→idle aging of the session dots.
 * (Re-derivation only — no network; see worker-session-state.ts.)
 *
 * Module-level single interval with subscriber counting (FUNC-09): the
 * timer runs only while at least one consumer is mounted, and every
 * consumer re-derives from the same tick instead of N separate
 * intervals firing N re-renders.
 */
const tickListeners = new Set<() => void>();
let sharedTickNow = Date.now();
let tickTimer: null | ReturnType<typeof setInterval> = null;

function subscribeTick(onStoreChange: () => void): () => void {
  tickListeners.add(onStoreChange);
  if (tickTimer === null) {
    tickTimer = setInterval(() => {
      sharedTickNow = Date.now();
      for (const listener of tickListeners) listener();
    }, TICK_MS);
  }
  return () => {
    tickListeners.delete(onStoreChange);
    if (tickListeners.size === 0 && tickTimer !== null) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  };
}

export function useSessionTick(): Readonly<ShallowRef<number>> {
  return useExternalStore(subscribeTick, () => sharedTickNow);
}

/**
 * Three-state session dot for a worker (worker list rows, 1:1 room
 * cards). The worker's 1:1 room is the only room where done/idle is
 * meaningful (a DM room is structurally just the worker + the human).
 *
 * Store selectors return primitives only — stable subscriptions.
 */
export function useWorkerSessionState(
  worker: MaybeRefOrGetter<{
    matrixUserID?: string;
    phase?: string;
    roomID?: string;
  }>,
  nowArg?: MaybeRefOrGetter<number | undefined>,
): ComputedRef<WorkerSessionState> {
  const tick = useSessionTick();
  // (the worker identity may change while the list row stays mounted)
  const isTyping = useTypingStore((s) => {
    const w = toValue(worker);
    const room = w.roomID ? s.typingUsers[w.roomID] : undefined;
    if (!room || !w.matrixUserID) return false;
    return room.some((u) => u.userId === w.matrixUserID);
  });
  const lastMessageTs = useRoomMetaStore((s) => {
    const w = toValue(worker);
    return w.roomID ? s.meta[w.roomID]?.lastMessageTs : undefined;
  });
  return computed(() => {
    const w = toValue(worker);
    const now = toValue(nowArg) ?? tick.value;
    return workerSessionState(
      w.matrixUserID,
      [
        {
          typing: isTyping.value && w.matrixUserID ? [w.matrixUserID] : [],
          lastMessageTs: lastMessageTs.value,
          memberIds: w.matrixUserID ? [w.matrixUserID] : [],
        },
      ],
      now,
      w.phase,
    );
  });
}

const EMPTY_TYPING: ReadonlyArray<{ displayName: string; userId: string }> = [];

/**
 * Session state for a single-worker (1:1) room from its room id —
 * used where the worker object is not at hand (sidebar worker rooms,
 * the 1:1 chat header).
 */
export function useRoomSessionState(
  roomId: MaybeRefOrGetter<string | undefined>,
  workerMxid: MaybeRefOrGetter<string | undefined>,
  nowArg?: MaybeRefOrGetter<number | undefined>,
): ComputedRef<WorkerSessionState> {
  const tick = useSessionTick();
  // The empty constant keeps the snapshot reference stable when the room
  // has no typing.
  const typing = useTypingStore((s) => {
    const rid = toValue(roomId);
    return rid ? (s.typingUsers[rid] ?? EMPTY_TYPING) : EMPTY_TYPING;
  });
  const lastMessageTs = useRoomMetaStore((s) => {
    const rid = toValue(roomId);
    return rid ? s.meta[rid]?.lastMessageTs : undefined;
  });
  return computed(() => {
    const rid = toValue(roomId);
    const mxid = toValue(workerMxid);
    const now = toValue(nowArg) ?? tick.value;
    if (!rid || !mxid) return 'idle';
    return roomWorkerState(
      {
        typing: typing.value.map((u) => u.userId),
        lastMessageTs: lastMessageTs.value,
      },
      new Set([mxid]),
      now,
    );
  });
}

/**
 * Team rooms: running only (any of the room's workers typing). Never
 * done/idle — v1.51 decision (no per-user last-sender data for team
 * rooms; human messages must not trigger green).
 */
export function useRoomRunningState(
  roomId: MaybeRefOrGetter<string | undefined>,
  workerMatrixUserIds: MaybeRefOrGetter<string[] | undefined>,
): ComputedRef<boolean> {
  return useTypingStore((s) => {
    const rid = toValue(roomId);
    const ids = toValue(workerMatrixUserIds);
    if (!rid || !ids || ids.length === 0) return false;
    const room = s.typingUsers[rid];
    if (!room) return false;
    const set = new Set(ids);
    return room.some((u) => set.has(u.userId));
  });
}

/**
 * Chat header: three-state for a 1:1 room (exactly one worker MXID),
 * running-only for a team room (multiple workers). Both subscriptions
 * are unconditional — the unneeded one simply idles.
 */
export function useChatRoomSessionState(
  roomId: MaybeRefOrGetter<string | undefined>,
  workerMatrixUserIds: MaybeRefOrGetter<string[] | undefined>,
): {
  runningOnly: ComputedRef<boolean>;
  state: ComputedRef<WorkerSessionState>;
} {
  const now = useSessionTick();
  const runningOnly = computed(
    () => (toValue(workerMatrixUserIds)?.length ?? 0) > 1,
  );
  const running = useRoomRunningState(roomId, workerMatrixUserIds);
  const single = useRoomSessionState(
    roomId,
    () => toValue(workerMatrixUserIds)?.[0],
    now,
  );
  return {
    state: computed<WorkerSessionState>(() => {
      if (runningOnly.value) return running.value ? 'running' : 'idle';
      return single.value;
    }),
    runningOnly,
  };
}
