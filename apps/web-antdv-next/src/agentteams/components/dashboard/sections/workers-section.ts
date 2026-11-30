import type { CreateWorkerRequest } from '@/lib/agentteams-api';

export const DELETE_REFRESH_INTERVAL_MS = 2000;
export const DELETE_REFRESH_TIMEOUT_MS = 30_000;

export interface SyncingSkillsState {
  workerName: string;
  skills: string[];
  done: string[];
  failed: string[];
  specFailed?: string[];
  specError?: string;
  restarting?: boolean;
  restarted?: boolean;
}

export function runtimeModelUpdateMessage(
  runtime: CreateWorkerRequest['runtime'] | undefined,
): string {
  if (runtime === 'openclaw')
    return '模型配置已保存。OpenClaw 会在 Worker 重启后加载新模型。';
  if (runtime === 'qwenpaw')
    return '模型配置已保存。QwenPaw 会在约 5 秒的轮询周期内加载新模型。';
  return '模型配置已保存。Controller 将在下一次运行时调谐时加载新模型。';
}

export function arraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = a.toSorted();
  const sortedB = b.toSorted();
  return sortedA.every((v, i) => v === sortedB[i]);
}

interface McpServerRef {
  name: string;
  url: string;
  transport: string;
}

export function mcpServersEqual(a: McpServerRef[], b: McpServerRef[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const other = b[i];
    return (
      !!other &&
      s.name === other.name &&
      s.url === other.url &&
      s.transport === other.transport
    );
  });
}

export function skillChipClass(
  done: boolean,
  failed: boolean,
  specFailed: boolean,
): string {
  if (done && !specFailed) {
    return 'bg-green-100 text-green-700 dark:bg-green-900 dark:text-green-300';
  }
  if (failed) {
    return 'bg-red-100 text-red-700 dark:bg-red-900 dark:text-red-300';
  }
  return 'bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300';
}
