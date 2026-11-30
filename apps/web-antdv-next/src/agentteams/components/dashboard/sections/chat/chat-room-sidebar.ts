import type { ComputedRef } from 'vue';

import { computed, ref, shallowRef } from 'vue';

/** Element-style resizable room list: drag the right edge to change width. */
export const SIDEBAR_DEFAULT_W = 264;
export const SIDEBAR_MIN_W = 176;
export const SIDEBAR_MAX_W = 448;
const SIDEBAR_W_KEY = 'agentteams.chatSidebarWidth';

function loadSidebarWidth(): number {
  if (typeof window === 'undefined') return SIDEBAR_DEFAULT_W;
  try {
    const raw = window.localStorage.getItem(SIDEBAR_W_KEY);
    const n = raw ? Number.parseInt(raw, 10) : Number.NaN;
    if (Number.isFinite(n))
      return Math.min(SIDEBAR_MAX_W, Math.max(SIDEBAR_MIN_W, n));
  } catch {
    /* storage unavailable — fall through to default */
  }
  return SIDEBAR_DEFAULT_W;
}

// Module-level persisted-width store: the width hydrates from localStorage
// on first read and is shared by every mounted sidebar (原版是
// useSyncExternalStore 的模块级 store，这里换成模块级 ref，语义相同)。
const sidebarWidthCache = shallowRef<null | number>(null);

export function readSidebarWidthStore(): number {
  if (typeof window === 'undefined') return SIDEBAR_DEFAULT_W;
  if (sidebarWidthCache.value === null) {
    sidebarWidthCache.value = loadSidebarWidth();
  }
  return sidebarWidthCache.value;
}

/** Live width update (drag) — no persistence until the pointer is up. */
export function publishSidebarWidth(w: number): void {
  sidebarWidthCache.value = w;
}

export function persistSidebarWidth(w: number): void {
  sidebarWidthCache.value = w;
  try {
    window.localStorage.setItem(SIDEBAR_W_KEY, String(w));
  } catch {
    /* non-persistent environment — width still applied for this session */
  }
}

/** 响应式宽度：调用时先水合一次，之后跟随 publish / persist。 */
export function useSidebarWidth(): ComputedRef<number> {
  readSidebarWidthStore();
  return computed(() => sidebarWidthCache.value ?? SIDEBAR_DEFAULT_W);
}

const SORT_KEY = 'chat-sidebar-sort';

export type SortMode = 'time' | 'type' | 'workspace';
export type KindFilter = 'all' | 'dm' | 'group' | 'space';
export const KIND_FILTERS = ['all', 'space', 'group', 'dm'] as const;
export const KIND_LABELS: Record<KindFilter, string> = {
  all: '全部',
  space: '空间',
  group: '群组',
  dm: '私聊',
};

export function readSortStore(): SortMode {
  try {
    const saved = localStorage.getItem(SORT_KEY);
    return saved === 'type' || saved === 'time' ? saved : 'workspace';
  } catch {
    return 'workspace';
  }
}

// publishSort 之后让所有订阅者重读 localStorage（原版的 listeners 集合）。
const sortVersion = ref(0);

function readSortAt(_version: number): SortMode {
  return readSortStore();
}

export function publishSort(m: SortMode): void {
  try {
    localStorage.setItem(SORT_KEY, m);
  } catch {
    /* storage 不可用忽略 */
  }
  sortVersion.value += 1;
}

/** Existing time/type preferences remain available; new profiles start with teams. */
export function useSortMode(): ComputedRef<SortMode> {
  return computed(() => readSortAt(sortVersion.value));
}

export function shortUserId(userId: null | string | undefined): null | string {
  if (!userId) return null;
  return (userId.split(':')[0] ?? '').slice(1);
}
