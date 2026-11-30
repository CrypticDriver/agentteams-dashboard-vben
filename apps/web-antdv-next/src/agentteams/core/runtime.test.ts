import {
  createApp,
  effectScope,
  getCurrentScope,
  onScopeDispose,
  ref,
  watch,
} from 'vue';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  checkConnection: 0,
  disposed: 0,
  order: [] as string[],
  scopes: new Set<unknown>(),
}));

/** 记录调用顺序、所在 scope，并在 scope 停止时计数（证明常驻副作用随 scope 停掉）。 */
function track(name: string): void {
  calls.order.push(name);
  const scope = getCurrentScope();
  calls.scopes.add(scope);
  if (scope) {
    onScopeDispose(() => {
      calls.disposed += 1;
    });
  }
}

const data = vi.hoisted(() => ({
  managers: undefined as unknown,
  teams: undefined as unknown,
  workers: undefined as unknown,
}));

vi.mock('@/core/request', () => ({
  configureRequest: () => {
    calls.order.push('configureRequest');
  },
}));
vi.mock('@/core/session', () => ({
  getSessionAdapter: () => {
    calls.order.push('getSessionAdapter');
    return {};
  },
}));
vi.mock('@/lib/agentteams-store', () => ({
  initAgentTeamsStoreEffects: () => {
    calls.order.push('initAgentTeamsStoreEffects');
  },
  useAgentTeamsStore: {
    getState: () => ({
      checkConnection: async () => {
        calls.order.push('checkConnection');
        calls.checkConnection += 1;
      },
    }),
  },
}));
vi.mock('@/plugins', () => ({
  installBundledPlugins: () => {
    calls.order.push('installBundledPlugins');
  },
}));
vi.mock('@/hooks/use-agentteams-version', () => ({
  useVersion: () => {
    track('useVersion');
    return { data: ref({ version: '1.4.1' }) };
  },
}));
vi.mock('@/hooks/use-phase-watcher', () => ({
  usePhaseWatcher: () => track('usePhaseWatcher'),
}));
vi.mock('@/hooks/use-agentteams-status', () => ({
  useAgentTeamsStatus: () => track('useAgentTeamsStatus'),
}));
vi.mock('@/hooks/use-global-matrix-sync', () => ({
  useGlobalMatrixSync: () => track('useGlobalMatrixSync'),
}));
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => {
    track('useWorkers');
    data.workers = ref<unknown>(undefined);
    return { data: data.workers };
  },
}));
vi.mock('@/hooks/use-agentteams-teams', () => ({
  useTeams: () => {
    track('useTeams');
    data.teams = ref<unknown>(undefined);
    return { data: data.teams };
  },
}));
vi.mock('@/hooks/use-agentteams-managers', () => ({
  useManagers: () => {
    track('useManagers');
    data.managers = ref<unknown>(undefined);
    return { data: data.managers };
  },
}));
vi.mock('@/hooks/use-agentteams-humans', () => ({
  useHumans: () => {
    track('useHumans');
    return { data: ref(undefined) };
  },
}));
vi.mock('@/hooks/use-deployment-mode', () => ({
  useDeploymentMode: () => {
    track('useDeploymentMode');
    return {};
  },
}));
vi.mock('@/hooks/use-chat-room-access', () => ({
  useChatRoomAccess: () => {
    track('useChatRoomAccess');
    return {};
  },
}));
vi.mock('@/hooks/use-plugin-system', () => ({
  usePluginSystem: () => track('usePluginSystem'),
}));
vi.mock('@/hooks/use-pending-tally', () => ({
  usePendingTally: () => {
    track('usePendingTally');
    return ref({ total: 0 });
  },
}));

const {
  __resetRuntimeForTests,
  acquireRuntime,
  getRuntime,
  isRuntimeRunning,
  RUNTIME_GRACE_MS,
  setRuntimeApp,
  useRuntime,
} = await import('./runtime');

const BOOT_ORDER = [
  'configureRequest',
  'getSessionAdapter',
  'initAgentTeamsStoreEffects',
  'installBundledPlugins',
  'useVersion',
  'usePhaseWatcher',
  'useAgentTeamsStatus',
  'useGlobalMatrixSync',
  'useWorkers',
  'useTeams',
  'useManagers',
  'useHumans',
  'useDeploymentMode',
  'useChatRoomAccess',
  'usePluginSystem',
  'usePendingTally',
  'checkConnection',
];
/** 经 `track()` 登记了 scope 清理的常驻组合式函数个数。 */
const RESIDENT = 12;

let queryClient: QueryClient;

function installApp(): void {
  queryClient = new QueryClient();
  const app = createApp({});
  app.use(VueQueryPlugin, { queryClient });
  setRuntimeApp(app);
}

beforeEach(() => {
  vi.useFakeTimers();
  calls.order.length = 0;
  calls.scopes.clear();
  calls.checkConnection = 0;
  calls.disposed = 0;
  installApp();
});

afterEach(() => {
  __resetRuntimeForTests();
  vi.useRealTimers();
});

describe('acquireRuntime: 启动', () => {
  it('没人占用时不运行', () => {
    expect(isRuntimeRunning()).toBe(false);
    expect(getRuntime()).toBeNull();
    expect(useRuntime().value).toBeNull();
    expect(calls.order).toEqual([]);
  });

  it('第一次占用按固定顺序启动：请求配置 → store 副作用 → 内置插件 → 常驻组合式函数 → checkConnection', () => {
    acquireRuntime();
    expect(calls.order).toEqual(BOOT_ORDER);
    expect(isRuntimeRunning()).toBe(true);
    expect(getRuntime()).not.toBeNull();
    expect(useRuntime().value).toBe(getRuntime());
  });

  it('常驻组合式函数跑在同一个独立 effectScope 里（不挂在调用方的 scope 上）', () => {
    const outer = effectScope();
    outer.run(() => acquireRuntime());
    expect(calls.scopes.size).toBe(1);
    const [scope] = calls.scopes;
    expect(scope).toBeTruthy();
    // 调用方的 scope 停掉不影响运行时
    outer.stop();
    expect(calls.disposed).toBe(0);
    expect(isRuntimeRunning()).toBe(true);
  });

  it('在保存的应用上下文里运行：拿得到 vue-query 的 QueryClient', async () => {
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    acquireRuntime();
    await getRuntime()?.refreshAll();
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it('请求配置只做一次：停掉后重新启动不再重复配置', () => {
    const release = acquireRuntime();
    release();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS);
    calls.order.length = 0;
    acquireRuntime();
    expect(calls.order).toEqual(BOOT_ORDER.slice(2));
  });

  it('启动抛错时不留占用计数与半截 scope', () => {
    setRuntimeApp(null); // 没有应用上下文 → useQueryClient 抛错
    expect(() => acquireRuntime()).toThrow(
      /vue-query hooks can only be used inside setup\(\)/,
    );
    expect(isRuntimeRunning()).toBe(false);
    expect(getRuntime()).toBeNull();
    // 已创建的常驻副作用被清掉
    expect(calls.disposed).toBe(RESIDENT);
    // 恢复上下文后可以正常启动
    installApp();
    const release = acquireRuntime();
    expect(isRuntimeRunning()).toBe(true);
    release();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS);
    expect(isRuntimeRunning()).toBe(false);
  });
});

describe('acquireRuntime: 引用计数与宽限', () => {
  it('多个占用者共用一份运行时，只启动一次', () => {
    acquireRuntime();
    const first = getRuntime();
    acquireRuntime();
    expect(getRuntime()).toBe(first);
    expect(calls.order).toEqual(BOOT_ORDER);
    expect(calls.checkConnection).toBe(1);
  });

  it('还有占用者时释放不停', () => {
    const releaseA = acquireRuntime();
    acquireRuntime();
    releaseA();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS * 2);
    expect(isRuntimeRunning()).toBe(true);
    expect(calls.disposed).toBe(0);
  });

  it('计数归零后宽限 5 秒才停；宽限内仍在运行', () => {
    expect(RUNTIME_GRACE_MS).toBe(5000);
    const release = acquireRuntime();
    release();
    expect(isRuntimeRunning()).toBe(true);
    vi.advanceTimersByTime(RUNTIME_GRACE_MS - 1);
    expect(isRuntimeRunning()).toBe(true);
    expect(calls.disposed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(isRuntimeRunning()).toBe(false);
    expect(getRuntime()).toBeNull();
    expect(useRuntime().value).toBeNull();
    // scope 停止 → 常驻副作用全部清理
    expect(calls.disposed).toBe(RESIDENT);
  });

  it('宽限内有新占用（路由切换：旧页卸载、新页挂载）→ 不停、不重启', () => {
    const releaseOld = acquireRuntime();
    const first = getRuntime();
    releaseOld();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS - 1);
    const releaseNew = acquireRuntime();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS * 2);
    expect(isRuntimeRunning()).toBe(true);
    expect(getRuntime()).toBe(first);
    expect(calls.order).toEqual(BOOT_ORDER);
    expect(calls.disposed).toBe(0);

    // 新占用者释放后重新计 5 秒
    releaseNew();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS - 1);
    expect(isRuntimeRunning()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(isRuntimeRunning()).toBe(false);
  });

  it('停掉之后再占用 → 重新启动一份新的运行时', () => {
    const release = acquireRuntime();
    const first = getRuntime();
    release();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS);
    expect(isRuntimeRunning()).toBe(false);

    acquireRuntime();
    expect(isRuntimeRunning()).toBe(true);
    expect(getRuntime()).not.toBe(first);
    expect(calls.checkConnection).toBe(2);
  });

  it('释放函数重复调用只算一次', () => {
    const releaseA = acquireRuntime();
    acquireRuntime();
    releaseA();
    releaseA();
    releaseA();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS * 2);
    // 另一个占用者还在
    expect(isRuntimeRunning()).toBe(true);
  });

  it('useRuntime() 是响应式的：启动/停止都会通知', () => {
    const runtime = useRuntime();
    const seen: boolean[] = [];
    const scope = effectScope();
    scope.run(() => {
      // 同步 watch，避免依赖调度时机
      watch(runtime, (value) => seen.push(value !== null), { flush: 'sync' });
    });
    const release = acquireRuntime();
    release();
    vi.advanceTimersByTime(RUNTIME_GRACE_MS);
    scope.stop();
    expect(seen).toEqual([true, false]);
  });
});

describe('运行时数据', () => {
  it('搜索词可读写', () => {
    acquireRuntime();
    const runtime = getRuntime();
    expect(runtime?.search.searchQuery.value).toBe('');
    runtime?.search.setSearchQuery('alice');
    expect(runtime?.search.searchQuery.value).toBe('alice');
  });

  it('workers / teams / managers 任一有数据（含空数组）时更新 lastRefreshTime', async () => {
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    acquireRuntime();
    const runtime = getRuntime();
    expect(runtime?.lastRefreshTime.value.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );

    vi.setSystemTime(new Date('2026-01-01T00:01:00Z'));
    (data.workers as { value: unknown }).value = [];
    await Promise.resolve();
    expect(runtime?.lastRefreshTime.value.toISOString()).toBe(
      '2026-01-01T00:01:00.000Z',
    );

    vi.setSystemTime(new Date('2026-01-01T00:02:00Z'));
    (data.teams as { value: unknown }).value = [{ name: 't' }];
    await Promise.resolve();
    expect(runtime?.lastRefreshTime.value.toISOString()).toBe(
      '2026-01-01T00:02:00.000Z',
    );
  });

  it('refreshAll 只失效 agentteams-* / matrix-* 查询，期间 isRefreshingAll 为 true，结束后更新时间', async () => {
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    acquireRuntime();
    const runtime = getRuntime();
    if (!runtime) throw new Error('运行时未启动');

    let predicate: ((query: { queryKey: unknown[] }) => boolean) | undefined;
    let finish: () => void = () => {};
    vi.spyOn(queryClient, 'invalidateQueries').mockImplementation(((filters: {
      predicate: (query: { queryKey: unknown[] }) => boolean;
    }) => {
      predicate = filters.predicate;
      return new Promise<void>((resolve) => {
        finish = resolve;
      });
    }) as never);

    const pending = runtime.refreshAll();
    expect(runtime.isRefreshingAll.value).toBe(true);
    expect(predicate?.({ queryKey: ['agentteams-workers'] })).toBe(true);
    expect(predicate?.({ queryKey: ['matrix-rooms', 1] })).toBe(true);
    expect(predicate?.({ queryKey: ['other'] })).toBe(false);
    expect(predicate?.({ queryKey: [42] })).toBe(false);

    vi.setSystemTime(new Date('2026-01-01T00:05:00Z'));
    finish();
    await pending;
    expect(runtime.isRefreshingAll.value).toBe(false);
    expect(runtime.lastRefreshTime.value.toISOString()).toBe(
      '2026-01-01T00:05:00.000Z',
    );
  });

  it('refreshAll 失败也会复位 isRefreshingAll', async () => {
    acquireRuntime();
    const runtime = getRuntime();
    if (!runtime) throw new Error('运行时未启动');
    vi.spyOn(queryClient, 'invalidateQueries').mockRejectedValue(
      new Error('boom'),
    );
    await expect(runtime.refreshAll()).rejects.toThrow('boom');
    expect(runtime.isRefreshingAll.value).toBe(false);
  });
});
