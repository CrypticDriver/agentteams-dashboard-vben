import type { App } from 'vue';
import type { Router, RouteRecordRaw } from 'vue-router';

import { createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import { HOST_EVENTS, pluginEventBus } from '@/lib/plugins/event-bus';
import { useSectionStore } from '@/lib/section-store';
import {
  __resetEntryGateForTests,
  isEntryGateEnabled,
} from '@/shell/entry-gate';
import { flushRouter } from '@/shell/test-router';
import { useQueryClient } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import moduleRoutes from '#/router/routes/modules/agentteams';

import {
  __resetInstallForTests,
  installAgentTeams,
  queryClient,
} from './query-client';
import { configureRequest } from './request';
import { __resetRouterBridgeForTests } from './router-bridge';
import {
  __resetRuntimeContextForTests,
  getRuntimeApp,
} from './runtime-context';
import {
  __resetSessionForTests,
  getSessionAdapter,
  setSessionAdapter,
} from './session';

const Stub = { render: () => null };

/** 每个用例一份全新的空应用。 */
function newApp(): App {
  return createApp(Stub);
}

function stubbed(routes: RouteRecordRaw[]): RouteRecordRaw[] {
  return routes.map((route) => {
    const next = { ...route } as RouteRecordRaw;
    if ('component' in next && next.component) next.component = Stub;
    if (next.children) next.children = stubbed(next.children);
    return next;
  });
}

function makeRouter(): Router {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { component: Stub, name: 'HostHome', path: '/' },
      ...stubbed(moduleRoutes),
    ],
  });
}

async function go(router: Router, path: string): Promise<void> {
  await router.push(path);
  await flushRouter();
}

let emitted: unknown[] = [];
const onSectionChanged = (payload?: unknown) => {
  emitted.push(payload);
};

beforeEach(() => {
  emitted = [];
  pluginEventBus.on(HOST_EVENTS.sectionChanged, onSectionChanged);
  useSectionStore.setState({ activeSection: 'chat' });
});

afterEach(() => {
  pluginEventBus.off(HOST_EVENTS.sectionChanged, onSectionChanged);
  __resetInstallForTests();
  __resetRouterBridgeForTests();
  __resetRuntimeContextForTests();
  __resetEntryGateForTests();
  __resetSessionForTests();
  configureRequest({ baseUrl: '' });
  vi.unstubAllGlobals();
});

describe('installAgentTeams: 安装', () => {
  it('注册 vue-query（导出的单例 client）并保存应用上下文给运行时', () => {
    const app = newApp();
    installAgentTeams(app);
    expect(getRuntimeApp()).toBe(app);
    expect(app.runWithContext(() => useQueryClient())).toBe(queryClient);
  });

  it('QueryClient 缺省项照原版 query-provider', () => {
    expect(queryClient.getDefaultOptions().queries).toMatchObject({
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 10_000,
    });
  });

  it('安装本身不发任何请求', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    installAgentTeams(newApp(), { router: makeRouter() });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('宿主先行 setSessionAdapter 的适配器不会被覆盖', () => {
    const adapter = {
      ...getSessionAdapter(),
      getLevel: () => 1,
    };
    setSessionAdapter(adapter);
    installAgentTeams(newApp());
    expect(getSessionAdapter()).toBe(adapter);
  });
});

describe('installAgentTeams: entryGate 选项', () => {
  it('缺省开启入口鉴权门', () => {
    installAgentTeams(newApp());
    expect(isEntryGateEnabled()).toBe(true);
  });

  it('entryGate: false 关掉鉴权门', () => {
    installAgentTeams(newApp(), { entryGate: false });
    expect(isEntryGateEnabled()).toBe(false);
  });

  it('entryGate: true 显式开启', () => {
    installAgentTeams(newApp(), { entryGate: false });
    installAgentTeams(newApp(), { entryGate: true });
    expect(isEntryGateEnabled()).toBe(true);
  });
});

describe('installAgentTeams: host:section-changed', () => {
  it('进入本模块页面时发一次，载荷为 { sectionId }', async () => {
    const router = makeRouter();
    installAgentTeams(newApp(), { router });
    await go(router, '/agentteams/workbench/space');
    expect(emitted).toEqual([{ sectionId: 'chat' }]);
  });

  it('换 section 再发；同一 section 内只变 query 不重复发', async () => {
    const router = makeRouter();
    installAgentTeams(newApp(), { router });
    await go(router, '/agentteams/workbench/space');
    await go(router, '/agentteams/workbench/space?room=!abc:example.com');
    await go(router, '/agentteams/workbench/tasks');
    expect(emitted).toEqual([{ sectionId: 'chat' }, { sectionId: 'tasks' }]);
  });

  it('模块外的宿主路由不发；离开后再回到同一 section 重新发（等价于原版外壳重新挂载）', async () => {
    const router = makeRouter();
    installAgentTeams(newApp(), { router });
    await go(router, '/');
    expect(emitted).toEqual([]);
    await go(router, '/agentteams/workbench/tasks');
    await go(router, '/');
    await go(router, '/agentteams/workbench/tasks');
    expect(emitted).toEqual([{ sectionId: 'tasks' }, { sectionId: 'tasks' }]);
  });

  it('不传 router 时不装钩子', async () => {
    const router = makeRouter();
    installAgentTeams(newApp());
    await go(router, '/agentteams/workbench/tasks');
    expect(emitted).toEqual([]);
  });

  it('重复安装只留一份钩子', async () => {
    const router = makeRouter();
    installAgentTeams(newApp(), { router });
    installAgentTeams(newApp(), { router });
    await go(router, '/agentteams/workbench/tasks');
    expect(emitted).toEqual([{ sectionId: 'tasks' }]);
  });

  it('按当前级别发「实际显示的 section」（级别不够的页面落到替代页）', async () => {
    setSessionAdapter({ ...getSessionAdapter(), getLevel: () => 1 });
    const router = makeRouter();
    installAgentTeams(newApp(), { router });
    await go(router, '/agentteams/workbench/tasks');
    const { effectiveSection } = await import('./router-bridge');
    expect(emitted.at(-1)).toEqual({
      sectionId: effectiveSection('tasks', 1),
    });
  });
});
