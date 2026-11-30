import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { pluginEventBus } from '@/lib/plugins/event-bus';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { HOST_GLOBAL_KEY, installPluginHost } from '@/lib/plugins/host';
import { pluginManager } from '@/lib/plugins/manager';
import { usePluginRegistry } from '@/lib/plugins/registry';
import { pluginSectionId } from '@/lib/plugins/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import PluginDetailBlocks from './plugin-detail-blocks.vue';
import PluginNavItems from './plugin-nav-items.vue';
import PluginRouteView from './plugin-route-view.vue';
import PluginToolbarButtons from './plugin-toolbar-buttons.vue';
import PluginWidgetsGrid from './plugin-widgets.vue';

// loader 里绕过打包器的 `new Function('url', 'return import(url)')` 在 vitest 的模块
// 运行器里执行不了（报 "A dynamic import callback was not specified"），所以只把这
// 一个调用换成等价的原生 import()；地址解析、清单获取、其余逻辑都用真的。
vi.mock('@/lib/plugins/loader', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/plugins/loader')>();
  return {
    ...actual,
    loadUrlPluginModule: async (manifestUrl: string, entry: string) => {
      const url = actual.resolveEntryUrl(manifestUrl, entry);
      return (await import(/* @vite-ignore */ url)) as unknown;
    },
  };
});

/**
 * 第三方（URL / 服务端 zip）插件在 Vue 契约下的整条链：
 * 取清单 → 真实的运行时 import() 加载入口 → activate(api) 注册 Vue 组件 →
 * 宿主组件渲染 → 停用 / 启用 → 卸载，以及两类出错的隔离。
 *
 * 原版的同类用例（lib/plugins/manager-url.test.ts）把 loader 整个 mock 掉、入口用
 * 测试里现造的对象。这里的入口是一段真正的 ES 模块源码（data: URL），由 Node 原生
 * 加载、不经打包器，只能从宿主全局 `window.__AGENTTEAMS_DASHBOARD_HOST__.Vue` 拿
 * Vue —— 与真实的第三方插件包处境相同。
 */

const PLUGIN_SOURCE = `
const host = window.__AGENTTEAMS_DASHBOARD_HOST__;
const { defineComponent, h, ref } = host.Vue;

const Counter = defineComponent({
  name: 'HelloCounter',
  setup() {
    const count = ref(0);
    return () =>
      h('button', { 'data-hello-widget': '', onClick: () => count.value++ }, '点了 ' + count.value + ' 次');
  },
});

// 函数组件：按契约从 props 里拿 pluginId。
const Page = (props) => h('div', { 'data-hello-page': '' }, '页面属于 ' + props.pluginId);
Page.props = ['pluginId'];

const DetailBlock = (props) => h('div', { 'data-hello-detail': '' }, 'worker=' + props.entity.name);
DetailBlock.props = ['entity'];

const Broken = () => {
  throw new Error('第三方组件炸了');
};

export function activate(api) {
  api.registerRoute({ id: 'hello', title: '你好', component: Page });
  api.registerMenuItem({
    id: 'hello-menu',
    label: '你好页面',
    icon: 'activity',
    target: { type: 'plugin-route', routeId: 'hello' },
  });
  api.registerWidget({ id: 'counter', title: '计数器', component: Counter, order: 1 });
  api.registerWidget({ id: 'broken', title: '坏组件', component: Broken, order: 2 });
  api.registerDetailBlock({ id: 'detail', entity: 'worker', component: DetailBlock });
  api.registerToolbarButton({
    id: 'ping',
    label: '发个事件',
    icon: 'zap',
    onClick: () => api.events.emit('hello:ping', { from: api.pluginId }),
  });
  window.__helloPluginLog.push('activate');
}

export function deactivate() {
  window.__helloPluginLog.push('deactivate');
}
`;

const FAILING_SOURCE = `
export function activate(api) {
  api.registerWidget({ id: 'half', title: '半截', component: () => null });
  throw new Error('activate 失败');
}
`;

const REACT_STYLE_SOURCE = `
// 原版 React 插件的写法：从宿主全局拿 React。移植后宿主不再提供它。
const { React } = window.__AGENTTEAMS_DASHBOARD_HOST__;
export function activate(api) {
  api.registerWidget({
    id: 'legacy',
    title: '旧插件',
    component: () => React.createElement('div', null, 'legacy'),
  });
}
`;

function dataUrl(source: string): string {
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`;
}

interface ServedPlugin {
  id: string;
  source: string;
}

/** 假的后端：`/plugins/<id>/plugin.json` 给清单，DELETE 接口记一笔。 */
function serve(plugins: ServedPlugin[]) {
  const deleted: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const manifest = /\/plugins\/([^/]+)\/plugin\.json$/.exec(url);
      const plugin = plugins.find((p) => p.id === manifest?.[1]);
      if (plugin) {
        return Response.json(
          {
            id: plugin.id,
            name: `插件 ${plugin.id}`,
            version: '1.0.0',
            entry: { dashboard: dataUrl(plugin.source) },
            extensionPoints: [
              'route',
              'sidebar-menu',
              'dashboard-widget',
              'detail-panel',
              'toolbar',
            ],
          },
          { status: 200 },
        );
      }
      const removal = /\/api\/dashboard\/plugins\/([^/]+)\/?$/.exec(url);
      if (removal && init?.method === 'DELETE') {
        deleted.push(removal[1] ?? '');
        return Response.json({ ok: true }, { status: 200 });
      }
      return new Response(null, { status: 404 });
    }),
  );
  return { deleted };
}

function helloLog(): string[] {
  return (window as unknown as { __helloPluginLog: string[] }).__helloPluginLog;
}

function reset(): void {
  pluginManager.resetForTests();
  usePluginRegistry.setState({
    records: {},
    installedUrls: [],
    disabledIds: [],
    ready: true,
  });
  useExtensionStore.getState().clear();
  pluginEventBus.clear();
}

describe('URL plugin chain under the Vue contract', () => {
  beforeEach(() => {
    reset();
    Reflect.deleteProperty(window, HOST_GLOBAL_KEY);
    installPluginHost();
    (window as unknown as { __helloPluginLog: string[] }).__helloPluginLog = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    reset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('loads a real ES module entry and renders its Vue components at every extension point', async () => {
    serve([{ id: 'hello-vue', source: PLUGIN_SOURCE }]);
    const record = await pluginManager.installFromUrl(
      '/plugins/hello-vue/plugin.json',
    );
    expect(record.status).toBe('active');
    expect(record.source.kind).toBe('url');
    expect(helloLog()).toEqual(['activate']);

    // 仪表盘组件：有状态组件能响应点击，说明它和宿主用的是同一个 Vue 运行时。
    mountBody(PluginWidgetsGrid);
    await settle(0);
    const counter = must('[data-hello-widget]');
    expect(counter.textContent).toBe('点了 0 次');
    userClick(counter);
    await settle(0);
    expect(counter.textContent).toBe('点了 1 次');

    // 同一个插件里另一个组件渲染时抛错：只有它那一格变成失败卡片。
    const failed = must('[data-plugin-error="hello-vue"]');
    expect(failed.textContent).toContain('插件「插件 hello-vue」渲染失败');
    expect(failed.textContent).toContain('第三方组件炸了');
    expect(query('[data-hello-widget]')).not.toBeNull();
    cleanup();

    // 独立页面：函数组件拿到契约里的 pluginId。
    mountBody(PluginRouteView, {
      sectionId: pluginSectionId('hello-vue', 'hello'),
    });
    await settle(0);
    expect(must('[data-hello-page]').textContent).toBe('页面属于 hello-vue');
    cleanup();

    // 侧边栏菜单
    const nav = mountBody(PluginNavItems, { activeSection: '' });
    await settle(0);
    expect(document.body.textContent).toContain('你好页面');
    userClick(must('button'));
    await settle(0);
    expect(nav.emitted('navClick')?.[0]).toEqual([
      pluginSectionId('hello-vue', 'hello'),
    ]);
    cleanup();

    // 详情面板区块：拿到宿主传入的 entity。
    mountBody(PluginDetailBlocks, {
      entity: 'worker',
      data: { name: 'w-1' },
    });
    await settle(0);
    expect(must('[data-hello-detail]').textContent).toBe('worker=w-1');
    cleanup();

    // 工具栏按钮：onClick 里用到的 api.events 走宿主事件总线。
    const pings: unknown[] = [];
    pluginEventBus.on('hello:ping', (payload) => pings.push(payload));
    mountBody(PluginToolbarButtons);
    await settle(0);
    userClick(must('[data-plugin-toolbar-button="hello-vue:ping"]'));
    expect(pings).toEqual([{ from: 'hello-vue' }]);
  });

  it('disable removes every contribution reactively, enable brings them back, uninstall cleans up', async () => {
    const { deleted } = serve([{ id: 'hello-vue', source: PLUGIN_SOURCE }]);
    await pluginManager.installFromUrl('/plugins/hello-vue/plugin.json');
    mountBody(PluginWidgetsGrid);
    mountBody(PluginToolbarButtons);
    await settle(0);
    expect(query('[data-hello-widget]')).not.toBeNull();
    expect(
      query('[data-plugin-toolbar-button="hello-vue:ping"]'),
    ).not.toBeNull();

    await pluginManager.disable('hello-vue');
    await settle(0);
    expect(usePluginRegistry.getState().records['hello-vue']?.status).toBe(
      'disabled',
    );
    expect(helloLog()).toEqual(['activate', 'deactivate']);
    expect(query('[data-testid="plugin-widgets"]')).toBeNull();
    expect(query('[data-plugin-toolbar-button="hello-vue:ping"]')).toBeNull();
    const store = useExtensionStore.getState();
    expect([
      store.routes.length,
      store.menuItems.length,
      store.widgets.length,
      store.detailBlocks.length,
      store.toolbarButtons.length,
    ]).toEqual([0, 0, 0, 0, 0]);

    await pluginManager.enable('hello-vue');
    await settle(0);
    expect(usePluginRegistry.getState().records['hello-vue']?.status).toBe(
      'active',
    );
    expect(helloLog()).toEqual(['activate', 'deactivate', 'activate']);
    expect(query('[data-hello-widget]')).not.toBeNull();
    expect(
      query('[data-plugin-toolbar-button="hello-vue:ping"]'),
    ).not.toBeNull();

    await pluginManager.uninstall('hello-vue');
    await settle(0);
    expect(usePluginRegistry.getState().records['hello-vue']).toBeUndefined();
    expect(helloLog().at(-1)).toBe('deactivate');
    expect(query('[data-testid="plugin-widgets"]')).toBeNull();
    expect(useExtensionStore.getState().widgets).toHaveLength(0);
    // 服务端托管的插件（/plugins/<id>/plugin.json）卸载时会调删除接口。
    expect(deleted).toEqual(['hello-vue']);
  });

  it('contains a failing activate(): error status, no leftover contributions, other plugins unaffected', async () => {
    serve([
      { id: 'hello-vue', source: PLUGIN_SOURCE },
      { id: 'bad-activate', source: FAILING_SOURCE },
    ]);
    await pluginManager.installFromUrl('/plugins/hello-vue/plugin.json');
    await expect(
      pluginManager.installFromUrl('/plugins/bad-activate/plugin.json'),
    ).rejects.toThrow('activate 失败');

    const records = usePluginRegistry.getState().records;
    expect(records['bad-activate']?.status).toBe('error');
    expect(records['bad-activate']?.error).toBe('activate 失败');
    expect(records['hello-vue']?.status).toBe('active');
    // 抛错前注册到一半的组件被清掉。
    expect(
      useExtensionStore
        .getState()
        .widgets.map((w) => `${w.pluginId}:${w.contribution.id}`),
    ).toEqual(['hello-vue:counter', 'hello-vue:broken']);

    mountBody(PluginWidgetsGrid);
    await settle(0);
    expect(query('[data-hello-widget]')).not.toBeNull();
  });

  it('an original React-contract plugin cannot render and is contained by the error boundary', async () => {
    serve([{ id: 'legacy-react', source: REACT_STYLE_SOURCE }]);
    await pluginManager
      .installFromUrl('/plugins/legacy-react/plugin.json')
      .catch(() => {});

    // 注册本身不会失败（组件只是个函数），坏在渲染时：宿主全局里没有 React。
    const record = usePluginRegistry.getState().records['legacy-react'];
    expect(record?.status).toBe('active');
    mountBody(PluginWidgetsGrid);
    await settle(0);
    const failed = queryAll('[data-plugin-error="legacy-react"]');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.textContent).toContain(
      '插件「插件 legacy-react」渲染失败',
    );
  });
});
