// 「模块更新」tab 的类型、常量与纯函数（millforge-modules-tab.vue 与
// millforge-modules-tab-module-row.vue 共用；原版都在 millforge-modules-tab.tsx 里）。

import type { MillforgeIndexQuery } from '@/lib/agentteams-api';
import type { IndexModule, ModuleUpdateState } from '@/lib/module-updates';

import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError } from '@/lib/api-error';

export type TargetKind = 'manager' | 'team' | 'worker';
export type ReleaseChannel = NonNullable<MillforgeIndexQuery['channel']>;

export const CHANNELS: ReleaseChannel[] = ['alpha', 'beta', 'stable'];
export const TARGET_LABELS: Record<TargetKind, string> = {
  team: '团队',
  worker: 'Worker',
  manager: 'Manager',
};

export interface InstalledRow {
  module: string;
  name?: string;
  versions: string[];
  consistent?: boolean;
  loaded?: boolean;
  members?: { loaded: boolean; version?: string; worker: string }[];
}

export const STATE_LABELS: Record<'inconsistent' | ModuleUpdateState, string> =
  {
    'update-available': '可更新',
    uptodate: '已是最新',
    'not-installed': '未安装',
    unknown: '未知',
    inconsistent: '版本不一致',
  };

export const STATE_CLASSES: Record<'inconsistent' | ModuleUpdateState, string> =
  {
    'update-available':
      'text-amber-600 dark:text-amber-400 border-amber-500/40',
    uptodate: 'text-emerald-600 dark:text-emerald-400 border-emerald-500/40',
    'not-installed': 'text-muted-foreground',
    unknown: 'text-muted-foreground',
    inconsistent: 'text-amber-600 dark:text-amber-400 border-amber-500/40',
  };

/** 404/405 = Controller 尚未提供该路由（旧版本）→ 诚实降级。 */
export function isUnsupported(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 404 || error.status === 405)
  );
}

export async function loadInstalled(
  kind: TargetKind,
  name: string,
): Promise<InstalledRow[]> {
  if (kind === 'team') {
    const { modules } = await agentteamsApi.getTeamModules(name);
    return (modules ?? []).map((module) => ({
      module: module.module,
      name: module.name,
      versions: Object.keys(module.versions ?? {}),
      consistent: module.consistent,
      members: module.members,
    }));
  }
  const entries =
    kind === 'worker'
      ? await agentteamsApi.getWorkerPlugins(name)
      : await agentteamsApi.getManagerPlugins(name);
  return entries
    .map((entry) => ({
      module: entry.id || entry.name || '',
      name: entry.name,
      versions: entry.version ? [entry.version] : [],
      loaded: entry.loaded,
    }))
    .filter((row) => row.module.length > 0);
}

export interface PendingInstall {
  entry: IndexModule;
  version: string;
  currentVersion: null | string;
  installedLabel: string;
}
