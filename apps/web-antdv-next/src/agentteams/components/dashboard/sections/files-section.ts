import type { HumanFileEntry } from '@/lib/human-files-api';

import type { FileOpTarget } from './files/files-dialogs';

import { ApiError } from '@/lib/api-error';
import { entryRowPath } from '@/lib/files-model';

export const ROOT_LABEL = '我的文件';

export function readStorage(key: string): null | string {
  try {
    return typeof window === 'undefined'
      ? null
      : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    /* 隐私模式 / 配额失败忽略 */
  }
}

/** sessionUser → human 名（Matrix localpart）。 */
export function humanNameFromSession(user: null | string): string {
  if (!user) return '';
  const local = user.startsWith('@')
    ? (user.slice(1).split(':')[0] ?? '')
    : user;
  return local.split('@')[0] ?? local;
}

export function statusOf(err: unknown): '404' | '' | 'err' {
  if (err instanceof ApiError) {
    if (err.status === 404 || err.status === 403) return '404';
    return 'err';
  }
  return err ? 'err' : '';
}

export function entryToTarget(
  entry: HumanFileEntry,
  dirPath: string,
): FileOpTarget {
  return {
    path: entryRowPath(entry, dirPath),
    name: entry.name,
    isDir: entry.type === 'directory',
    size: entry.size,
  };
}

export interface FilesSectionProps {
  /** 仅测试/深链用：跳过人员选择。 */
  initialHuman?: string;
}
