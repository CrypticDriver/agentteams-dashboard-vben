// Phase Change Detection Hook
// Watches the query cache for worker/team/manager phase transitions
// and fires notifications when phases change

import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import { watch } from 'vue';

import { useManagers } from '@/hooks/use-agentteams-managers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { resourceHash } from '@/lib/nav-hash';
import { useNotificationStore } from '@/lib/notification-store';

function detectWorkerChanges(prev: WorkerResponse[], curr: WorkerResponse[]) {
  const prevMap = new Map(prev.map((w) => [w.name, w]));
  const notifications: Array<{
    message: string;
    severity: 'error' | 'info' | 'warning';
    title: string;
  }> = [];

  for (const w of curr) {
    const p = prevMap.get(w.name);
    if (!p) {
      // New worker
      continue;
    }
    if (p.phase !== w.phase) {
      const severity =
        w.phase === 'Failed'
          ? 'error'
          : w.phase === 'Running' || w.phase === 'Ready'
            ? 'info'
            : 'warning';
      notifications.push({
        title: `Worker "${w.name}" 状态变更`,
        message: `${p.phase} → ${w.phase}`,
        severity,
      });
    }
  }

  // Detect deleted workers
  const currMap = new Map(curr.map((w) => [w.name, w]));
  for (const p of prev) {
    if (!currMap.has(p.name)) {
      notifications.push({
        title: `Worker "${p.name}" 已移除`,
        message: '该 Worker 已从集群中删除',
        severity: 'warning',
      });
    }
  }

  return notifications;
}

function detectTeamChanges(prev: TeamResponse[], curr: TeamResponse[]) {
  const prevMap = new Map(prev.map((t) => [t.name, t]));
  const notifications: Array<{
    message: string;
    severity: 'error' | 'info' | 'warning';
    title: string;
  }> = [];

  for (const t of curr) {
    const p = prevMap.get(t.name);
    if (!p) continue;
    if (p.phase !== t.phase) {
      const severity =
        t.phase === 'Failed'
          ? 'error'
          : t.phase === 'Active'
            ? 'info'
            : 'warning';
      notifications.push({
        title: `团队 "${t.teamName || t.name}" 状态变更`,
        message: `${p.phase} → ${t.phase}`,
        severity,
      });
    }
  }

  return notifications;
}

export function usePhaseWatcher() {
  const { data: workers } = useWorkers();
  const { data: teams } = useTeams();
  const { data: managers } = useManagers();
  const addNotification = useNotificationStore.getState().addNotification;

  let prevWorkers: undefined | WorkerResponse[];
  let prevTeams: TeamResponse[] | undefined;
  let initialized = false;

  watch(
    [workers, teams, managers],
    ([currWorkers, currTeams]) => {
      // Skip the first run to avoid false positives on page load
      if (!initialized) {
        prevWorkers = currWorkers;
        prevTeams = currTeams;
        initialized = true;
        return;
      }

      // Detect worker changes
      if (currWorkers && prevWorkers) {
        const changes = detectWorkerChanges(prevWorkers, currWorkers);
        for (const c of changes) {
          addNotification({
            type:
              c.severity === 'error'
                ? 'error'
                : c.severity === 'warning'
                  ? 'warning'
                  : 'info',
            title: c.title,
            message: c.message,
            origin: 'system',
            actionUrl: resourceHash('workers'),
          });
        }
      }

      // Detect team changes
      if (currTeams && prevTeams) {
        const changes = detectTeamChanges(prevTeams, currTeams);
        for (const c of changes) {
          addNotification({
            type:
              c.severity === 'error'
                ? 'error'
                : c.severity === 'warning'
                  ? 'warning'
                  : 'info',
            title: c.title,
            message: c.message,
            origin: 'system',
            actionUrl: resourceHash('teams'),
          });
        }
      }

      // Update refs
      prevWorkers = currWorkers ?? undefined;
      prevTeams = currTeams ?? undefined;
    },
    { immediate: true },
  );
}
