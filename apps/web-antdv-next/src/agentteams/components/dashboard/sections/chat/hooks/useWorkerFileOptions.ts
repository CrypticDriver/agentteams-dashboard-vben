import type { RoomMember } from '@/hooks/use-matrix';
import type { TeamResponse } from '@/lib/agentteams-api';

import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue';

import type { WorkerFileOption } from '../components/WorkersFilesSidebar';
import type { RuntimeMap } from '../runtime-map-context';

import { computed, ref, toValue } from 'vue';

import { RUNTIME_LABELS } from '@/lib/phase-colors';

/**
 * 入参形态（对原版）：四个字段都随房间变化，接受 ref / getter / 普通值。
 * 返回值：`workerOptions` / `effectiveSelectedWorker` / `selectedIsTeamShared` 是
 * computed，`selectedWorker` 是 ref，`setSelectedWorker` 是普通函数（同原版 setter）。
 */
interface UseWorkerFileOptionsParams {
  team?: MaybeRefOrGetter<TeamResponse | undefined>;
  roomMembers: MaybeRefOrGetter<RoomMember[]>;
  runtimeMap: MaybeRefOrGetter<RuntimeMap>;
  defaultWorkerName?: MaybeRefOrGetter<string | undefined>;
}

export interface UseWorkerFileOptionsResult {
  workerOptions: ComputedRef<WorkerFileOption[]>;
  effectiveSelectedWorker: ComputedRef<null | string>;
  selectedIsTeamShared: ComputedRef<boolean>;
  selectedWorker: Ref<null | string>;
  setSelectedWorker: (_worker: null | string) => void;
}

const TEAM_SHARED_VALUE = '__team_shared__';

export function useWorkerFileOptions(
  params: UseWorkerFileOptionsParams,
): UseWorkerFileOptionsResult {
  // Worker rooms default to the owning worker so the files panel opens on
  // "the current worker's" directory instead of an empty picker.
  // 同原版 `useState(defaultWorkerName ?? null)`：只取初值，之后 defaultWorkerName
  // 变化不会改写已有的选择。
  const selectedWorker = ref<null | string>(
    toValue(params.defaultWorkerName) ?? null,
  );

  // Worker options for the files panel. Team rooms lead with the team shared
  // workspace (agentteams layout: teams/{team}/shared/ — tasks/projects
  // produced by TeamHarness MCP) followed by the authoritative
  // `team.workerNames` roster (Matrix member lists may miss workers that
  // never spoke in the room due to lazy-loaded membership); other rooms fall
  // back to runtimeMap-resolved room members.
  const workerOptions = computed<WorkerFileOption[]>(() => {
    const team = toValue(params.team);
    const roomMembers = toValue(params.roomMembers);
    const runtimeMap = toValue(params.runtimeMap);
    const defaultWorkerName = toValue(params.defaultWorkerName);

    const byWorkerName = new Map(
      Object.values(runtimeMap).map((entry) => [entry.workerName, entry]),
    );
    const toOption = (
      workerName: string,
      userId?: string,
    ): null | WorkerFileOption => {
      const entry =
        byWorkerName.get(workerName) ??
        (userId ? runtimeMap[userId] : undefined);
      if (!entry) return null;
      const runtimeLabel = RUNTIME_LABELS[entry.runtime] || entry.runtime;
      return {
        userId: userId ?? `worker:${workerName}`,
        workerName,
        label: `${workerName} · ${runtimeLabel}`,
      };
    };
    const teamOption = team
      ? {
          userId: TEAM_SHARED_VALUE,
          workerName: TEAM_SHARED_VALUE,
          label: `团队共享空间 · teams/${team.name}/shared`,
        }
      : null;
    const workerEntries: WorkerFileOption[] = [];
    if (team?.workerNames?.length) {
      const mxidByWorkerName = new Map<string, string>();
      for (const m of roomMembers) {
        const entry = runtimeMap[m.userId];
        if (entry) mxidByWorkerName.set(entry.workerName, m.userId);
      }
      for (const name of team.workerNames) {
        const opt = toOption(name, mxidByWorkerName.get(name));
        if (opt) workerEntries.push(opt);
      }
    } else {
      for (const m of roomMembers) {
        const entry = runtimeMap[m.userId];
        if (!entry) continue;
        const opt = toOption(entry.workerName, m.userId);
        if (opt) workerEntries.push(opt);
      }
    }
    const options = teamOption ? [teamOption, ...workerEntries] : workerEntries;
    // Manager rooms (and any runtimeMap miss) have a workspace owner from
    // defaultWorkerName but no runtimeMap entry — surface it as a plain
    // option so the picker is not stuck on the placeholder (#87).
    if (options.length === 0 && defaultWorkerName) {
      return [
        {
          userId: `worker:${defaultWorkerName}`,
          workerName: defaultWorkerName,
          label: `${defaultWorkerName} · 工作空间`,
        },
      ];
    }
    return options;
  });

  // Team rooms open on the shared workspace (the team's own space); worker
  // rooms keep their owning worker; other rooms fall back to the first option.
  const effectiveSelectedWorker = computed<null | string>(
    () =>
      selectedWorker.value ??
      (toValue(params.team) ? TEAM_SHARED_VALUE : undefined) ??
      toValue(params.defaultWorkerName) ??
      workerOptions.value[0]?.workerName ??
      null,
  );
  const selectedIsTeamShared = computed(
    () => effectiveSelectedWorker.value === TEAM_SHARED_VALUE,
  );

  function setSelectedWorker(worker: null | string): void {
    selectedWorker.value = worker;
  }

  return {
    workerOptions,
    effectiveSelectedWorker,
    selectedIsTeamShared,
    selectedWorker,
    setSelectedWorker,
  };
}
