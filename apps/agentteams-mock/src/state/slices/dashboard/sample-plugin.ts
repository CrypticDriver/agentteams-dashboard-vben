import type { JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';

/**
 * 缺省种子里预装的示例插件（`seed: 'empty'` 下没有）。
 *
 * 它按移植后的 **Vue 插件契约**写（`agentteams-docs/parity/B2c-plugins.md` 第 2 节）：
 * 一个 `plugin.json` + 一个浏览器可以直接 `import()` 的 ES 模块入口，入口不打包 Vue，
 * 从 `window.__AGENTTEAMS_DASHBOARD_HOST__.Vue` 拿宿主的运行时，用 `h()` 写组件，不需要构建。
 * 原版（React）没有随服务端预装的插件——这是 mock 为了让前端联调「服务端安装的插件」
 * 这条链（列表 → 清单 → 入口 → activate → 五个扩展点）而自拟的种子数据。
 *
 * 五个扩展点各登记一项，id 都以 `hello` 开头：
 * 页面 `hello`、侧边栏菜单 `hello-menu`、仪表盘组件 `hello-widget`、
 * Worker 详情区块 `hello-worker`、工具栏按钮 `hello-toolbar`。
 */
export const SAMPLE_PLUGIN_ID = 'mock-sample';

/** 与安装接口校验后落盘的清单同形（字段顺序也一致，见 routes/dashboard.ts 的 validateManifest）。 */
export const SAMPLE_PLUGIN_MANIFEST: JsonObject & { id: string } = {
  id: SAMPLE_PLUGIN_ID,
  name: 'Mock 示例插件',
  version: '1.0.0',
  entry: { dashboard: 'index.js' },
  description:
    'agentteams-mock 预装的 Vue 契约示例：一个页面、一个菜单项、一个仪表盘组件、一个 Worker 详情区块、一个工具栏按钮',
  author: 'agentteams-mock',
  extensionPoints: [
    'route',
    'sidebar-menu',
    'dashboard-widget',
    'detail-panel',
    'toolbar',
  ],
};

/** 入口模块源码（原样作为 `/plugins/mock-sample/index.js` 返回）。 */
export const SAMPLE_PLUGIN_ENTRY = `// agentteams-mock 预装的示例插件（Vue 契约，见 B2c-plugins.md 第 2 节）。
// 不打包 Vue：组件必须由宿主的同一个 Vue 运行时创建，从宿主全局取。
const host = window.__AGENTTEAMS_DASHBOARD_HOST__;
const { defineComponent, h, ref } = host.Vue;

const PLUGIN_ID = 'mock-sample';
const ROUTE_ID = 'hello';
const BUTTON =
  'inline-flex items-center rounded-md border px-3 py-1.5 text-sm hover:bg-accent';

let api = null;
const cleanups = [];

function countOf(payload, key) {
  if (Array.isArray(payload)) return payload.length;
  if (payload && Array.isArray(payload[key])) return payload[key].length;
  return 0;
}

function nameOf(entity) {
  return entity && typeof entity.name === 'string' ? entity.name : '（未知）';
}

// 独立页面：宿主传入 pluginId。
const Page = defineComponent({
  name: 'MockSamplePage',
  props: { pluginId: { type: String, default: '' } },
  setup(props) {
    const count = ref(0);
    const workers = ref(null);
    const error = ref('');
    const load = async () => {
      error.value = '';
      try {
        workers.value = countOf(await api.dashboard.listWorkers(), 'workers');
      } catch (err) {
        workers.value = null;
        error.value = err instanceof Error ? err.message : String(err);
      }
    };
    return () =>
      h('div', { class: 'space-y-3', 'data-testid': 'mock-sample-page' }, [
        h('h2', { class: 'text-lg font-semibold' }, '示例插件页面'),
        h(
          'p',
          { class: 'text-sm text-muted-foreground' },
          '插件 id：' + props.pluginId + '；宿主版本：' + host.version,
        ),
        h('div', { class: 'flex items-center gap-2' }, [
          h(
            'button',
            {
              type: 'button',
              class: BUTTON,
              'data-testid': 'mock-sample-count',
              onClick: () => {
                count.value += 1;
              },
            },
            '点了 ' + count.value + ' 次',
          ),
          h(
            'button',
            {
              type: 'button',
              class: BUTTON,
              'data-testid': 'mock-sample-load',
              onClick: load,
            },
            '读取 Worker 数量',
          ),
        ]),
        workers.value === null
          ? null
          : h(
              'p',
              { class: 'text-sm', 'data-testid': 'mock-sample-workers' },
              'Worker 数量：' + workers.value,
            ),
        error.value
          ? h('p', { class: 'text-sm text-destructive' }, error.value)
          : null,
      ]);
  },
});

// 仪表盘组件：宿主不传 props，自己画卡片。
const Widget = defineComponent({
  name: 'MockSampleWidget',
  setup() {
    return () =>
      h(
        'div',
        {
          class: 'rounded-lg border bg-card p-4 space-y-2',
          'data-testid': 'mock-sample-widget',
        },
        [
          h('p', { class: 'text-sm font-medium' }, 'Mock 示例插件'),
          h(
            'p',
            { class: 'text-xs text-muted-foreground' },
            '这张卡片来自服务端安装的插件（/plugins/' + PLUGIN_ID + '/）。',
          ),
          h(
            'button',
            {
              type: 'button',
              class: BUTTON,
              onClick: () =>
                api.dashboard.navigate(
                  'plugin-route:' + PLUGIN_ID + '/' + ROUTE_ID,
                ),
            },
            '打开示例页面',
          ),
        ],
      );
  },
});

// 详情面板区块：函数组件要读 props 必须声明，否则值落在 attrs 里。
const WorkerBlock = (props) =>
  h(
    'p',
    { class: 'text-xs text-muted-foreground', 'data-testid': 'mock-sample-worker' },
    '示例插件：当前 Worker 是 ' + nameOf(props.entity),
  );
WorkerBlock.props = ['entity'];

export function activate(pluginApi) {
  api = pluginApi;
  cleanups.push(
    api.registerRoute({ id: ROUTE_ID, title: '示例插件', component: Page }),
    api.registerMenuItem({
      id: 'hello-menu',
      label: '示例插件',
      icon: 'sparkles',
      target: { type: 'plugin-route', routeId: ROUTE_ID },
    }),
    api.registerWidget({
      id: 'hello-widget',
      title: 'Mock 示例插件',
      component: Widget,
      size: 'sm',
    }),
    api.registerDetailBlock({
      id: 'hello-worker',
      entity: 'worker',
      component: WorkerBlock,
    }),
    api.registerToolbarButton({
      id: 'hello-toolbar',
      label: '示例插件',
      icon: 'sparkles',
      onClick: () => api.dashboard.toast('来自 Mock 示例插件', 'success'),
    }),
  );
  api.log.info('Mock 示例插件已激活');
}

export function deactivate() {
  while (cleanups.length > 0) {
    const off = cleanups.pop();
    if (typeof off === 'function') off();
  }
  api = null;
}
`;

function fileOf(text: string): { base64: string; size: number } {
  const bytes = Buffer.from(text, 'utf8');
  return { base64: bytes.toString('base64'), size: bytes.byteLength };
}

/** 与 `POST /api/dashboard/plugins` 装进切片的记录同形。 */
export function seedSamplePlugin(): {
  files: Record<string, { base64: string; size: number }>;
  id: string;
  manifest: JsonObject;
} {
  return {
    id: SAMPLE_PLUGIN_ID,
    manifest: structuredClone(SAMPLE_PLUGIN_MANIFEST),
    files: {
      'plugin.json': fileOf(
        `${JSON.stringify(SAMPLE_PLUGIN_MANIFEST, null, 2)}\n`,
      ),
      'index.js': fileOf(SAMPLE_PLUGIN_ENTRY),
    },
  };
}
