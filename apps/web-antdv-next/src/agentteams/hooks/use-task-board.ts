import type {
  BoardTask,
  TaskStatus,
  TeamTasksResponse,
} from '@/lib/task-board-types';

import type { MaybeRefOrGetter } from 'vue';

import { computed, toValue, watch } from 'vue';

import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { useTaskStore } from '@/lib/task-store';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

export { boardTaskToEntry } from '@/lib/task-board-types';
export type {
  BoardProject,
  BoardTask,
  PhasePlan,
  PlanItem,
  ProjectStatus,
  TaskOutcome,
  TaskStatus,
  TeamTasksResponse,
} from '@/lib/task-board-types';

const QUERY_KEY = ['team-tasks'] as const;

/**
 * Hook: load the task board data from `/api/agentteams/team-tasks/`.
 *
 * The server reads `shared/tasks/{id}/meta.json`,
 * `shared/projects/{id}/{meta.json,plan.md}`, and
 * `agents/{worker}/task-history.json` out of the configured MinIO bucket
 * and returns a normalized list of BoardTask + BoardProject records.
 *
 * While a real task is missing, the response can be empty (no real data
 * has been synced to MinIO yet). We fall back to in-memory Matrix
 * workflow events collected by `useTaskStore` so the board still shows
 * recent activity.
 */
export function useTaskBoard(
  options: {
    enabled?: MaybeRefOrGetter<boolean | undefined>;
    refetchInterval?: MaybeRefOrGetter<false | number | undefined>;
  } = {},
) {
  return useQuery<TeamTasksResponse>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await atFetch(apiUrl('/api/agentteams/team-tasks/'), {
        cache: 'no-store',
      });
      if (!res.ok) {
        return {
          tasks: [],
          projects: [],
          scannedKeys: [],
          matchedPrefixes: [],
          bucket: null,
          scannedAt: Date.now(),
          error: `HTTP ${res.status}`,
        };
      }
      return (await res.json()) as TeamTasksResponse;
    },
    enabled: () => toValue(options.enabled) ?? true,
    refetchInterval: computed(() => toValue(options.refetchInterval) ?? 8000),
    retry: 1,
    placeholderData: (prev) => prev,
    throwOnError: false,
  });
}

/** Convenience: invalidates the task board query. */
export function useInvalidateTaskBoard() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: QUERY_KEY });
}

/** One-time dev logging for the task board scan. */
export function useLogTaskBoardScan(
  matched: MaybeRefOrGetter<string[]>,
  scanned: MaybeRefOrGetter<string[]>,
  bucket: MaybeRefOrGetter<null | string>,
  error?: MaybeRefOrGetter<string | undefined>,
): void {
  watch(
    [
      () => toValue(matched),
      () => toValue(scanned),
      () => toValue(bucket),
      () => toValue(error),
    ],
    ([matchedValue, scannedValue, bucketValue, errorValue]) => {
      if (process.env.NODE_ENV !== 'development') return;
      if (errorValue) {
        console.warn('[useTaskBoard] error:', errorValue);
        return;
      }
      if (matchedValue.length > 0 || scannedValue.length > 0) {
        console.warn('[useTaskBoard] debug', {
          bucket: bucketValue,
          matched: matchedValue,
          scannedCount: scannedValue.length,
        });
      }
    },
    { immediate: true },
  );
}

/**
 * Combined view: persistent (MinIO) board data + live Matrix workflow
 * events. Persistent data wins on runId conflict because it represents
 * the controller's canonical state.
 */
export function useMergedTaskBoard(
  options: {
    enabled?: MaybeRefOrGetter<boolean | undefined>;
    refetchInterval?: MaybeRefOrGetter<false | number | undefined>;
  } = {},
) {
  const board = useTaskBoard(options);
  const live = useTaskStore((s) => s.tasks);

  const merged = computed(() => {
    const byId = new Map<string, BoardTask>();
    // Persistent board first
    for (const t of board.data.value?.tasks ?? []) byId.set(t.runId, t);
    // Live Matrix workflow events fill in any runIds the board doesn't
    // know about, and refresh the updatedAt timestamp so live ones sort
    // first.
    for (const [, e] of Object.entries(live.value)) {
      const existing = byId.get(e.runId);
      const liveTask: BoardTask = {
        runId: e.runId,
        title: e.title,
        status: e.status as TaskStatus,
        assignedTo: e.senderMatrixUserId,
        roomId: e.roomId,
        projectId: existing?.projectId,
        dependsOn: existing?.dependsOn ?? [],
        createdAt: e.createdAt,
        completedAt: existing?.completedAt,
        outcome: existing?.outcome ?? null,
        spec: existing?.spec,
        source: 'matrix-live',
      };
      byId.set(
        e.runId,
        existing ? { ...existing, status: liveTask.status } : liveTask,
      );
    }
    return [...byId.values()].toSorted((a, b) => b.createdAt - a.createdAt);
  });

  return {
    tasks: merged,
    projects: computed(() => board.data.value?.projects ?? []),
    scannedKeys: computed(() => board.data.value?.scannedKeys ?? []),
    matchedPrefixes: computed(() => board.data.value?.matchedPrefixes ?? []),
    bucket: computed(() => board.data.value?.bucket ?? null),
    scannedAt: computed(() => board.data.value?.scannedAt ?? 0),
    error: computed(() => board.data.value?.error),
    isLoading: board.isLoading,
    refetch: () => {
      board.refetch();
    },
  };
}
