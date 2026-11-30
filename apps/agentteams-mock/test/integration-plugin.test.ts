import type { MockAppInstance } from '../src/app';

import { Buffer } from 'node:buffer';

import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  SAMPLE_PLUGIN_ENTRY,
  SAMPLE_PLUGIN_ID,
  SAMPLE_PLUGIN_MANIFEST,
} from '../src/state/slices/dashboard/sample-plugin';
import {
  at,
  bodyOf,
  Client,
  createTestApp,
  loginAs,
  statusOf,
  textOf,
} from './helpers';

/**
 * 接缝 10：缺省种子预装一个 Vue 契约的示例插件（`mock-sample`）。
 *
 * 前端启动时的链路是：`GET /api/dashboard/plugins` → 逐个取 `manifestUrl` 的 `plugin.json`
 * → 相对清单 URL 解析 `entry.dashboard` → 浏览器 `import()` 入口 → `activate(api)`。
 * 这里把每一段都走一遍；入口模块用一个假的宿主 Vue（只有 `defineComponent` / `h` / `ref`）
 * 真的执行一次，确认它登记的五项贡献符合前端 `lib/plugins/types.ts` 的契约。
 */
const LIST = '/api/dashboard/plugins/';
const MANIFEST_URL = `/plugins/${SAMPLE_PLUGIN_ID}/plugin.json`;
const ENTRY_URL = `/plugins/${SAMPLE_PLUGIN_ID}/index.js`;

/** 前端 `validateContributionId` 与清单 id 的规则。 */
const CONTRIBUTION_ID = /^[a-z0-9][a-z0-9-_]{0,63}$/i;
const PLUGIN_ID = /^[a-z0-9][a-z0-9-_]{0,63}$/;
const EXTENSION_POINTS = [
  'sidebar-menu',
  'route',
  'dashboard-widget',
  'detail-panel',
  'toolbar',
];

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  vi.unstubAllGlobals();
  mock.ctx.reset();
});

// ── 假的宿主 Vue：够跑入口模块与渲染函数 ─────────────────────────────

interface VNode {
  children: unknown;
  props: null | Record<string, unknown>;
  type: unknown;
}

const fakeVue = {
  defineComponent: <T>(options: T): T => options,
  h: (type: unknown, props?: unknown, children?: unknown): VNode => ({
    type,
    props: (props ?? null) as null | Record<string, unknown>,
    children: children ?? null,
  }),
  ref: <T>(value: T): { value: T } => ({ value }),
};

interface Contribution {
  [key: string]: unknown;
  id: string;
}

interface SetupComponent {
  setup: (props: Record<string, unknown>) => () => VNode;
}

interface Activated {
  calls: { contribution: Contribution; point: string }[];
  deactivate: () => void;
  logs: unknown[][];
  navigated: string[];
  removed: string[];
  toasts: unknown[][];
}

function isVNode(value: unknown): value is VNode {
  return typeof value === 'object' && value !== null && 'type' in value;
}

/** 渲染树里的全部文字。 */
function textsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap((child) => textsOf(child));
  if (isVNode(node)) return textsOf(node.children);
  return [];
}

/** 渲染树里带某个 data-testid 的节点。 */
function findNode(node: unknown, testId: string): undefined | VNode {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findNode(child, testId);
      if (hit) return hit;
    }
    return undefined;
  }
  if (!isVNode(node)) return undefined;
  if (node.props?.['data-testid'] === testId) return node;
  return findNode(node.children, testId);
}

function click(node: undefined | VNode): unknown {
  const handler = node?.props?.onClick;
  if (typeof handler !== 'function') throw new Error('节点没有 onClick');
  return (handler as () => unknown)();
}

/** 按前端加载器的方式执行入口源码，并用一个记账的假 `api` 调 `activate`。 */
async function activate(
  source: string,
  workersReply?: unknown,
): Promise<Activated> {
  const workers = workersReply ?? { workers: [{ name: 'a' }, { name: 'b' }] };
  vi.stubGlobal('window', {
    __AGENTTEAMS_DASHBOARD_HOST__: {
      version: '9.9.9',
      pluginApiVersion: 1,
      Vue: fakeVue,
    },
  });
  const module = (await import(
    /* @vite-ignore */
    `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`
  )) as { activate: (api: unknown) => void; deactivate: () => void };

  const out: Activated = {
    calls: [],
    deactivate: module.deactivate,
    logs: [],
    navigated: [],
    removed: [],
    toasts: [],
  };
  const register =
    (point: string) =>
    (contribution: Contribution): (() => void) => {
      out.calls.push({ point, contribution });
      return () => {
        out.removed.push(contribution.id);
      };
    };
  module.activate({
    pluginId: SAMPLE_PLUGIN_ID,
    registerRoute: register('route'),
    registerMenuItem: register('sidebar-menu'),
    registerWidget: register('dashboard-widget'),
    registerDetailBlock: register('detail-panel'),
    registerToolbarButton: register('toolbar'),
    dashboard: {
      listWorkers: () => Promise.resolve(workers),
      navigate: (section: string) => {
        out.navigated.push(section);
      },
      toast: (...args: unknown[]) => {
        out.toasts.push(args);
      },
    },
    log: {
      info: (...args: unknown[]) => {
        out.logs.push(args);
      },
    },
  });
  return out;
}

function contributionOf(run: Activated, point: string): Contribution {
  const hit = run.calls.find((call) => call.point === point);
  if (!hit) throw new Error(`没有登记 ${point}`);
  return hit.contribution;
}

describe('缺省种子：预装的示例插件', () => {
  it('列表里有它；清单与入口不登录就能取到，内容与种子一致', async () => {
    expect(await bodyOf(admin.get(LIST))).toEqual({
      plugins: [{ id: SAMPLE_PLUGIN_ID, manifestUrl: MANIFEST_URL }],
    });
    // 只要登录就能看到（观察者）。
    const viewer = await loginAs(mock.app, 'viewer');
    expect(at(await bodyOf(viewer.get(LIST)), 'plugins', 0, 'id')).toBe(
      SAMPLE_PLUGIN_ID,
    );

    const anonymous = new Client(mock.app);
    const manifest = await anonymous.get(MANIFEST_URL);
    expect(manifest.status).toBe(200);
    expect(manifest.headers.get('content-type')).toContain('application/json');
    expect(manifest.body).toEqual(SAMPLE_PLUGIN_MANIFEST);

    const entry = await anonymous.get(ENTRY_URL);
    expect(entry.status).toBe(200);
    expect(entry.headers.get('content-type')).toContain('text/javascript');
    expect(entry.text).toBe(SAMPLE_PLUGIN_ENTRY);
    // 没有别的文件。
    expect(
      await statusOf(anonymous.get(`/plugins/${SAMPLE_PLUGIN_ID}/dist/x.js`)),
    ).toBe(404);
  });

  it('清单满足前端的校验规则：id / 语义化版本 / 入口 / 扩展点都在允许范围内', async () => {
    const manifest = await bodyOf(new Client(mock.app).get(MANIFEST_URL));
    expect(String(at(manifest, 'id'))).toMatch(PLUGIN_ID);
    expect(String(at(manifest, 'name')).trim()).not.toBe('');
    expect(String(at(manifest, 'version'))).toMatch(/^\d+\.\d+\.\d+$/);
    expect(at(manifest, 'entry')).toEqual({ dashboard: 'index.js' });
    const points = at(manifest, 'extensionPoints') as string[];
    expect(points.toSorted()).toEqual(EXTENSION_POINTS.toSorted());
    // 没有声明版本门槛：任何 Dashboard 版本都装得上。
    expect(at(manifest, 'dashboardVersion')).toBeUndefined();
    expect(at(manifest, 'min_version')).toBeUndefined();
    // 入口相对清单 URL 解析出来就是能取到的那个地址。
    const resolved = new URL(
      String(at(manifest, 'entry', 'dashboard')),
      `http://mock.local${MANIFEST_URL}`,
    );
    expect(resolved.pathname).toBe(ENTRY_URL);
  });

  it('入口是不需要构建的 ES 模块：从宿主全局取 Vue，不 import 任何东西', () => {
    expect(SAMPLE_PLUGIN_ENTRY).toContain(
      'window.__AGENTTEAMS_DASHBOARD_HOST__',
    );
    expect(SAMPLE_PLUGIN_ENTRY).toContain('host.Vue');
    expect(SAMPLE_PLUGIN_ENTRY).toContain('export function activate(');
    expect(SAMPLE_PLUGIN_ENTRY).toContain('export function deactivate(');
    expect(SAMPLE_PLUGIN_ENTRY).not.toMatch(/^\s*import\s/m);
    expect(SAMPLE_PLUGIN_ENTRY).not.toContain('require(');
  });

  it('带 basePath：列表里的 manifestUrl 带前缀，文件也在前缀下', async () => {
    mock.ctx.reset();
    mock = createTestApp({ basePath: '/dashboard' });
    const client = await loginAs(mock.app, 'admin');
    expect(await bodyOf(client.get(`/dashboard${LIST}`))).toEqual({
      plugins: [
        { id: SAMPLE_PLUGIN_ID, manifestUrl: `/dashboard${MANIFEST_URL}` },
      ],
    });
    const anonymous = new Client(mock.app);
    expect(
      at(await bodyOf(anonymous.get(`/dashboard${MANIFEST_URL}`)), 'id'),
    ).toBe(SAMPLE_PLUGIN_ID);
    expect(await statusOf(anonymous.get(`/dashboard${ENTRY_URL}`))).toBe(200);
  });
});

describe('空种子与重置', () => {
  it('seed: empty：没有任何服务端插件；reset 回缺省种子后又装上', async () => {
    const empty = await admin.post('/__mock/reset', {
      body: { seed: 'empty' },
    });
    expect(empty.status).toBe(200);
    expect(mock.ctx.state.dashboard.plugins).toEqual({});
    const anonymous = new Client(mock.app);
    expect(await statusOf(anonymous.get(MANIFEST_URL))).toBe(404);
    expect(await statusOf(anonymous.get(ENTRY_URL))).toBe(404);
    admin = await loginAs(mock.app, 'admin');
    expect(await bodyOf(admin.get(LIST))).toEqual({ plugins: [] });

    await admin.post('/__mock/reset', { body: { seed: 'default' } });
    admin = await loginAs(mock.app, 'admin');
    expect(await bodyOf(admin.get(LIST))).toEqual({
      plugins: [{ id: SAMPLE_PLUGIN_ID, manifestUrl: MANIFEST_URL }],
    });
  });

  it('可以卸载（和上传的插件一样）；reset 之后回来', async () => {
    const removed = await admin.delete(
      `/api/dashboard/plugins/${SAMPLE_PLUGIN_ID}/`,
    );
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ ok: true });
    expect(await bodyOf(admin.get(LIST))).toEqual({ plugins: [] });
    expect(await statusOf(new Client(mock.app).get(MANIFEST_URL))).toBe(404);

    await admin.post('/__mock/reset', { body: {} });
    expect(await statusOf(new Client(mock.app).get(MANIFEST_URL))).toBe(200);
  });

  it('种子记录与「把这两个文件打成 zip 走安装接口」得到的记录完全相同', async () => {
    const seeded = structuredClone(
      mock.ctx.state.dashboard.plugins[SAMPLE_PLUGIN_ID],
    );
    const anonymous = new Client(mock.app);
    const manifestText = await textOf(anonymous.get(MANIFEST_URL));
    const entryText = await textOf(anonymous.get(ENTRY_URL));

    await admin.delete(`/api/dashboard/plugins/${SAMPLE_PLUGIN_ID}/`);
    const form = new FormData();
    form.set(
      'file',
      new File(
        [
          zipSync({
            'plugin.json': strToU8(manifestText),
            'index.js': strToU8(entryText),
          }),
        ],
        'mock-sample.zip',
        { type: 'application/zip' },
      ),
    );
    const uploaded = await admin.post(LIST, { body: form });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body).toEqual({ manifestUrl: MANIFEST_URL });
    expect(mock.ctx.state.dashboard.plugins[SAMPLE_PLUGIN_ID]).toEqual(seeded);
  });
});

describe('入口模块真的执行一遍（假的宿主 Vue）', () => {
  it('activate：五个扩展点各登记一项，id 合法，都在清单声明的扩展点里', async () => {
    const source = await textOf(new Client(mock.app).get(ENTRY_URL));
    const run = await activate(source);

    expect(run.calls.map((call) => [call.point, call.contribution.id])).toEqual(
      [
        ['route', 'hello'],
        ['sidebar-menu', 'hello-menu'],
        ['dashboard-widget', 'hello-widget'],
        ['detail-panel', 'hello-worker'],
        ['toolbar', 'hello-toolbar'],
      ],
    );
    const declared = SAMPLE_PLUGIN_MANIFEST.extensionPoints as string[];
    for (const call of run.calls) {
      expect(call.contribution.id).toMatch(CONTRIBUTION_ID);
      expect(declared).toContain(call.point);
    }

    expect(contributionOf(run, 'route')).toMatchObject({ title: '示例插件' });
    // 菜单项指向自己登记的页面。
    expect(contributionOf(run, 'sidebar-menu')).toMatchObject({
      label: '示例插件',
      icon: 'sparkles',
      target: { type: 'plugin-route', routeId: 'hello' },
    });
    expect(contributionOf(run, 'dashboard-widget')).toMatchObject({
      title: 'Mock 示例插件',
      size: 'sm',
    });
    expect(contributionOf(run, 'detail-panel')).toMatchObject({
      entity: 'worker',
    });
    expect(contributionOf(run, 'toolbar')).toMatchObject({
      label: '示例插件',
      icon: 'sparkles',
    });
    expect(run.logs).toEqual([['Mock 示例插件已激活']]);
  });

  it('页面组件：显示 pluginId 与宿主版本；计数按钮与「读取 Worker 数量」可用', async () => {
    const run = await activate(SAMPLE_PLUGIN_ENTRY);
    const page = contributionOf(run, 'route').component as SetupComponent;
    const render = page.setup({ pluginId: SAMPLE_PLUGIN_ID });

    expect(textsOf(render())).toEqual([
      '示例插件页面',
      '插件 id：mock-sample；宿主版本：9.9.9',
      '点了 0 次',
      '读取 Worker 数量',
    ]);
    click(findNode(render(), 'mock-sample-count'));
    click(findNode(render(), 'mock-sample-count'));
    expect(textsOf(render())).toContain('点了 2 次');

    await click(findNode(render(), 'mock-sample-load'));
    expect(textsOf(findNode(render(), 'mock-sample-workers'))).toEqual([
      'Worker 数量：2',
    ]);
  });

  it('页面组件：listWorkers 返回数组也认；失败时显示错误而不是抛出', async () => {
    const asArray = await activate(SAMPLE_PLUGIN_ENTRY, [{ name: 'only' }]);
    const first = (
      contributionOf(asArray, 'route').component as SetupComponent
    ).setup({ pluginId: SAMPLE_PLUGIN_ID });
    await click(findNode(first(), 'mock-sample-load'));
    expect(textsOf(first())).toContain('Worker 数量：1');
    asArray.deactivate();

    const failing = await activate(
      SAMPLE_PLUGIN_ENTRY,
      Promise.reject(new Error('HTTP 502')),
    );
    const second = (
      contributionOf(failing, 'route').component as SetupComponent
    ).setup({ pluginId: SAMPLE_PLUGIN_ID });
    await click(findNode(second(), 'mock-sample-load'));
    expect(textsOf(second())).toContain('HTTP 502');
    expect(findNode(second(), 'mock-sample-workers')).toBeUndefined();
  });

  it('组件 / 区块 / 工具栏：卡片能跳到自己的页面，区块显示 Worker 名，按钮弹 toast', async () => {
    const run = await activate(SAMPLE_PLUGIN_ENTRY);

    const widget = contributionOf(run, 'dashboard-widget')
      .component as SetupComponent;
    const card = widget.setup({})();
    expect(card.props?.['data-testid']).toBe('mock-sample-widget');
    const open = (card.children as VNode[]).find(
      (child) => child.type === 'button',
    );
    click(open);
    // 与前端 `pluginSectionId(pluginId, routeId)` 同一个格式。
    expect(run.navigated).toEqual(['plugin-route:mock-sample/hello']);

    const block = contributionOf(run, 'detail-panel').component as {
      (props: { entity: unknown }): VNode;
      props: string[];
    };
    // 函数组件声明了 props，宿主传的 entity 才会进 props 而不是 attrs。
    expect(block.props).toEqual(['entity']);
    expect(textsOf(block({ entity: { name: 'coder' } }))).toEqual([
      '示例插件：当前 Worker 是 coder',
    ]);
    expect(textsOf(block({ entity: undefined }))).toEqual([
      '示例插件：当前 Worker 是 （未知）',
    ]);

    const onClick = contributionOf(run, 'toolbar').onClick as () => void;
    onClick();
    expect(run.toasts).toEqual([['来自 Mock 示例插件', 'success']]);
  });

  it('deactivate：把自己登记的五项全部注销', async () => {
    const run = await activate(SAMPLE_PLUGIN_ENTRY);
    expect(run.removed).toEqual([]);
    run.deactivate();
    expect(run.removed.toSorted()).toEqual([
      'hello',
      'hello-menu',
      'hello-toolbar',
      'hello-widget',
      'hello-worker',
    ]);
    // 再调一次不重复注销。
    run.deactivate();
    expect(run.removed).toHaveLength(5);
  });
});
