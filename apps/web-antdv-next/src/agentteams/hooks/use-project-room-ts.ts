import type { BoardProject } from '@/hooks/use-task-board';

import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import { computed, toValue } from 'vue';

import { useMatrixStore } from '@/lib/matrix-store';
import { fetchProjectRoomTs } from '@/lib/project-room-ts';
import { useQueries } from '@tanstack/vue-query';

/**
 * Room-activity timestamps for board projects that have none of their own
 * (controller projectSummary carries no created_at/updated_at yet, and
 * generated project ids embed no date). Fetches the last Matrix event ts of
 * each project room (limit 1, backward), cached 60 s.
 *
 * `enabled=false` (e.g. when the sort is by name) returns an empty map and
 * issues zero requests. Only projects with `createdAt === 0` and a room are
 * queried; projects with real timestamps never pay a request.
 */
export function useProjectRoomTimestamps(
  projects: MaybeRefOrGetter<BoardProject[]>,
  enabled: MaybeRefOrGetter<boolean>,
): ComputedRef<Map<string, number>> {
  const homeserver = useMatrixStore((s) => s.homeserver);
  const accessToken = useMatrixStore((s) => s.accessToken);
  const isLoggedIn = useMatrixStore((s) => s.isLoggedIn);

  const needTs = computed(() =>
    toValue(enabled)
      ? toValue(projects).filter((p) => !p.createdAt && p.roomId)
      : [],
  );

  const results = useQueries({
    queries: computed(() =>
      needTs.value.map((p) => ({
        queryKey: ['project-room-ts', p.roomId],
        queryFn: () =>
          fetchProjectRoomTs(homeserver.value, accessToken.value, p.roomId),
        enabled: isLoggedIn.value && !!homeserver.value && !!accessToken.value,
        staleTime: 60_000,
        retry: 0,
      })),
    ),
  });

  return computed(() => {
    const m = new Map<string, number>();
    needTs.value.forEach((p, i) => {
      const v = results.value[i]?.data;
      if (v) m.set(p.runId, v);
    });
    return m;
  });
}
