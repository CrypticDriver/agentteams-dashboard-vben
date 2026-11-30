import type { LoopDefinition } from '@/lib/loop-definition';

import { isValidLoopDefinition } from '@/lib/loop-definition';

export const DRAFTS_STORAGE_KEY = 'agentteams-loop-drafts';

export interface StoredLoopDraft {
  id: string;
  name: string;
  definition: LoopDefinition;
}

/** 导给命令面板：全局搜索要能命中循环，而循环只存在本地草案里。 */
export function readDrafts(): StoredLoopDraft[] {
  try {
    const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as StoredLoopDraft[]) : [];
    return parsed.filter((d) => isValidLoopDefinition(d.definition));
  } catch {
    return [];
  }
}

export function writeDrafts(drafts: StoredLoopDraft[]): void {
  try {
    localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    /* localStorage unavailable */
  }
}
