import type { InfrastructureInfo } from '@/lib/agentteams-api';

import type { Ref } from 'vue';

import { nextTick } from 'vue';

import { isNavItemVisible, navItems } from '@/components/dashboard/nav-items';
import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import * as infrastructureModule from '@/hooks/use-agentteams-infrastructure';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SettingsDialog from './settings-dialog.vue';

/**
 * 原版 `settings-dialog.test.tsx` 的 2 个用例 + 转写时补的用例（各 tab 的门控、
 * 连接页的保存 / 测试 / 开关是否真的改到全局状态）。
 *
 * 原版把 store 整个换成替身；这里用真实的 `useAgentTeamsStore`，这样「保存」之后
 * 能接着验证后续请求确实带上了新地址。各 tab 自己有单测，这里沿用原版做法换成占位。
 */

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-agentteams-infrastructure', async () => {
  const { ref } = await import('vue');
  const data = ref<unknown>(null);
  return { useInfrastructure: () => ({ data }), __infrastructure: data };
});

vi.mock('./settings/theme-tab.vue', () => ({
  default: { template: '<div data-stub="theme-tab">theme-tab</div>' },
}));
vi.mock('./settings/plugins-tab.vue', () => ({
  default: { template: '<div data-stub="plugins-tab">plugins-tab</div>' },
}));
vi.mock('./settings/backend-tab.vue', () => ({
  default: { template: '<div data-stub="backend-tab">backend-tab</div>' },
}));
vi.mock('./settings/speech-settings.vue', () => ({
  default: {
    props: ['canManage'],
    template:
      '<div data-stub="speech" :data-can-manage="String(canManage)">speech</div>',
  },
}));
vi.mock('./settings/client-config-tab.vue', () => ({
  default: { template: '<div data-stub="client-tab">client-tab</div>' },
}));
vi.mock('./settings/update-tab.vue', () => ({
  default: { template: '<div data-stub="update-tab">update-tab</div>' },
}));
vi.mock('./settings/management-tab.vue', () => ({
  default: { template: '<div data-stub="management-tab">management-tab</div>' },
}));
vi.mock('./settings/management-tab', () => ({
  navigateFromSettings: navigateMock,
}));
vi.mock('./sections/plugins/plugin-gallery.vue', () => ({
  // 异步组件靠这个标记认出「模块命名空间」再取 default。
  __esModule: true,
  default: {
    emits: ['navigate'],
    template:
      '<button data-stub="plugin-gallery" @click="$emit(\'navigate\', \'plugin:demo\')">plugin-gallery</button>',
  },
}));

const infrastructure = (
  infrastructureModule as unknown as {
    __infrastructure: Ref<InfrastructureInfo | null>;
  }
).__infrastructure;

interface RecordedCall {
  init?: RequestInit;
  url: string;
}

const calls: RecordedCall[] = [];
let authMode: string | undefined = 'session';
let modeFails = false;
let health: () => Promise<Response> | Response = () =>
  new Response('ok', { status: 200 });

function installFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ init, url });
      if (url.includes('/api/agentteams/mode')) {
        if (modeFails) throw new Error('offline');
        return Response.json({ authMode }, { status: 200 });
      }
      if (url.includes('/api/agentteams/healthz/')) return health();
      return new Response(null, { status: 404 });
    }),
  );
}

const healthCalls = () =>
  calls.filter((c) => c.url.includes('/api/agentteams/healthz/'));

async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

const content = () => must('[data-slot="dialog-content"]');
const contentText = () =>
  (content().textContent ?? '').replaceAll(/\s+/g, ' ').trim();

const tabNames = () =>
  queryAll('[role="tab"]').map((el) => (el.textContent ?? '').trim());

function tab(name: string): HTMLElement {
  const el = queryAll('[role="tab"]').find(
    (t) => (t.textContent ?? '').trim() === name,
  );
  if (!el) throw new Error(`找不到 tab：${name}`);
  return el;
}

async function openTab(name: string): Promise<void> {
  userClick(tab(name));
  await settle(0);
}

function button(name: string): HTMLButtonElement {
  const el = queryAll<HTMLButtonElement>(
    '[data-slot="dialog-content"] button',
  ).find((b) => (b.textContent ?? '').trim() === name);
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

const panel = () => must('[role="tabpanel"]');
const stub = (name: string) => query(`[data-stub="${name}"]`);
const urlInput = () => must<HTMLInputElement>('#controller-url');

async function render(): Promise<void> {
  mountBody(SettingsDialog);
  await settle();
}

beforeEach(() => {
  __resetRequestForTests();
  calls.length = 0;
  authMode = 'session';
  modeFails = false;
  health = () => new Response('ok', { status: 200 });
  infrastructure.value = null;
  useAgentTeamsStore.setState({
    controllerUrl: '',
    isConnected: true,
    isChecking: false,
    connectionError: null,
    settingsOpen: true,
    autoReconnect: false,
    reconnectInterval: 5000,
    connectionLatency: 10,
    lastConnectedAt: null,
    connectionHistory: [],
    taskBoardVisible: true,
    userLevel: 3,
  });
  installFetch();
});

afterEach(() => {
  cleanup();
  useAgentTeamsStore.setState({ settingsOpen: false });
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('SettingsDialog · 模块更新已迁出', () => {
  it('设置里不再有「模块」tab / 模块更新入口', async () => {
    await render();
    expect(must('[data-slot="dialog-title"]').textContent).toBe('设置');
    expect(tabNames()).not.toContain('模块');
    expect(contentText()).not.toContain('模块更新');
    expect(query('[data-testid="modules-tab"]')).toBeNull();
  });

  it('保留既有 tab 集合', async () => {
    await render();
    for (const name of [
      '管理',
      '连接',
      '后端',
      '外观',
      'Beta功能',
      '插件',
      '更新',
    ]) {
      expect(tabNames()).toContain(name);
    }
  });
});

describe('SettingsDialog · 开合与 tab', () => {
  it('跟着 store 的 settingsOpen 开合；关闭按钮走 closeSettings', async () => {
    useAgentTeamsStore.setState({ settingsOpen: false });
    await render();
    expect(query('[data-slot="dialog-content"]')).toBeNull();

    useAgentTeamsStore.getState().openSettings();
    await settle();
    expect(query('[data-slot="dialog-content"]')).not.toBeNull();
    // 默认停在「管理」。
    expect(tab('管理').getAttribute('aria-selected')).toBe('true');
    expect(stub('management-tab')).not.toBeNull();

    userClick(must('[data-slot="dialog-close"]'));
    await settle();
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
    await waitFor(
      () => query('[data-slot="dialog-content"]') === null,
      '弹窗关闭',
    );
  });

  it('tab 顺序与原版一致，各 tab 渲染对应的内容', async () => {
    await render();
    expect(tabNames()).toEqual([
      '管理',
      '连接',
      '后端',
      '外观',
      'Beta功能',
      '插件',
      '更新',
    ]);

    await openTab('后端');
    expect(panel().className).toContain('space-y-6 py-4');
    expect(stub('backend-tab')).not.toBeNull();
    expect(stub('speech')?.dataset.canManage).toBe('true');
    expect(stub('management-tab')).toBeNull();

    await openTab('外观');
    expect(stub('theme-tab')).not.toBeNull();

    await openTab('更新');
    expect(stub('update-tab')).not.toBeNull();

    // 插件广场是懒加载的：加载完成前显示原版的占位文案。
    userClick(tab('插件'));
    await nextTick();
    expect(contentText()).toContain('加载插件…');
    await waitFor(() => stub('plugin-gallery') !== null, '插件广场');
    expect(contentText()).not.toContain('加载插件…');
    expect(stub('plugins-tab')).not.toBeNull();
    // 广场里点「去某页」→ navigateFromSettings（关设置 + 切页）。
    userClick(must('[data-stub="plugin-gallery"]'));
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock.mock.calls[0]?.[0]).toBe('plugin:demo');
  });

  it('重新打开回到「管理」tab，未保存的地址草稿仍在（原版如此）', async () => {
    await render();
    await openTab('连接');
    typeInto(urlInput(), 'http://draft:8090');
    await settle(0);

    userClick(must('[data-slot="dialog-close"]'));
    await waitFor(
      () => query('[data-slot="dialog-content"]') === null,
      '弹窗关闭',
    );
    expect(useAgentTeamsStore.getState().controllerUrl).toBe('');

    useAgentTeamsStore.getState().openSettings();
    await settle();
    expect(tab('管理').getAttribute('aria-selected')).toBe('true');
    await openTab('连接');
    expect(urlInput().value).toBe('http://draft:8090');
  });

  it('「客户端」tab 只在无状态部署出现', async () => {
    authMode = 'stateless';
    await render();
    await waitFor(() => tabNames().includes('客户端'), '客户端 tab');
    expect(tabNames()).toEqual([
      '管理',
      '连接',
      '客户端',
      '后端',
      '外观',
      'Beta功能',
      '插件',
      '更新',
    ]);
    const modeCall = calls.find((c) => c.url.includes('/api/agentteams/mode'));
    expect(modeCall?.init?.credentials).toBe('same-origin');
    await openTab('客户端');
    expect(stub('client-tab')).not.toBeNull();
  });

  it('模式探测失败或不是无状态：没有「客户端」tab', async () => {
    modeFails = true;
    await render();
    await settle(30);
    expect(calls.some((c) => c.url.includes('/api/agentteams/mode'))).toBe(
      true,
    );
    expect(tabNames()).not.toContain('客户端');
  });
});

describe('SettingsDialog · 连接', () => {
  it('保存后新地址写进全局状态并持久化，后续健康检查带上它', async () => {
    useAgentTeamsStore.setState({ controllerUrl: 'http://old:8090' });
    await render();
    await openTab('连接');
    expect(urlInput().value).toBe('http://old:8090');
    expect(urlInput().getAttribute('placeholder')).toBe(
      '留空以使用服务端配置 (AGENTTEAMS_CONTROLLER_URL)',
    );

    typeInto(urlInput(), 'http://new-controller:8090');
    await settle(0);
    // 没点保存之前不动全局状态。
    expect(useAgentTeamsStore.getState().controllerUrl).toBe('http://old:8090');

    userClick(button('保存'));
    await settle();
    expect(useAgentTeamsStore.getState().controllerUrl).toBe(
      'http://new-controller:8090',
    );
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(false);
    const persisted = JSON.parse(
      localStorage.getItem('agentteams-store') ?? '{}',
    );
    expect(persisted.state.controllerUrl).toBe('http://new-controller:8090');

    // 生效：之后的连接检查请求的是新地址。
    calls.length = 0;
    await useAgentTeamsStore.getState().checkConnection();
    expect(healthCalls()).toHaveLength(1);
    expect(healthCalls()[0]?.url).toContain(
      `?controllerUrl=${encodeURIComponent('http://new-controller:8090')}`,
    );
    expect(useAgentTeamsStore.getState().connectionHistory[0]).toMatchObject({
      success: true,
      url: 'http://new-controller:8090',
    });
  });

  it('测试连接用的是输入框里的草稿，不保存', async () => {
    await render();
    await openTab('连接');
    typeInto(urlInput(), 'http://draft:8090');
    await settle(0);

    let release: (res: Response) => void = () => {};
    health = () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      });
    userClick(button('测试连接'));
    await settle(0);
    expect(button('测试连接').disabled).toBe(true);
    expect(button('测试连接').querySelector('.animate-spin')).not.toBeNull();
    release(new Response(' ok\n', { status: 200 }));
    await waitFor(() => contentText().includes('测试成功'), '测试结果');

    expect(button('测试连接').disabled).toBe(false);
    expect(healthCalls()).toHaveLength(1);
    expect(healthCalls()[0]?.url).toContain(
      `/api/agentteams/healthz/?controllerUrl=${encodeURIComponent('http://draft:8090')}`,
    );
    expect(contentText()).toContain('测试地址: http://draft:8090 ·');
    expect(contentText()).toMatch(/\d+ms/);
    expect(useAgentTeamsStore.getState().controllerUrl).toBe('');
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(true);

    // 改地址：上一次的测试结果作废。
    typeInto(urlInput(), 'http://draft:8091');
    await settle(0);
    expect(contentText()).not.toContain('测试成功');
  });

  it('地址留空时测试服务端默认地址；重置按钮清空草稿和结果', async () => {
    useAgentTeamsStore.setState({ controllerUrl: 'http://old:8090' });
    await render();
    await openTab('连接');
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('测试成功'), '测试结果');

    userClick(must('button[title="重置为默认"]'));
    await settle(0);
    expect(urlInput().value).toBe('');
    expect(contentText()).not.toContain('测试成功');

    calls.length = 0;
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('测试成功'), '测试结果');
    expect(healthCalls()[0]?.url).not.toContain('controllerUrl');
    expect(contentText()).toContain('测试地址: ·');
  });

  it('配置了缺省地址（构建期变量）时，重置按钮回到它而不是空', async () => {
    vi.stubEnv(
      'NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL',
      'http://build-default:8090',
    );
    try {
      useAgentTeamsStore.setState({ controllerUrl: 'http://old:8090' });
      await render();
      await openTab('连接');
      expect(urlInput().value).toBe('http://old:8090');
      userClick(must('button[title="重置为默认"]'));
      await settle(0);
      expect(urlInput().value).toBe('http://build-default:8090');
      // 重置只改草稿，不保存。
      expect(useAgentTeamsStore.getState().controllerUrl).toBe(
        'http://old:8090',
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('测试失败的三种提示：响应异常 / HTTP 状态码 / 请求抛错', async () => {
    await render();
    await openTab('连接');

    health = () => new Response('<html>', { status: 200 });
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('响应异常'), '响应异常');
    expect(contentText()).toContain('测试失败');

    health = () => new Response('bad gateway', { status: 502 });
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('HTTP 502'), 'HTTP 502');
    expect(contentText()).not.toContain('响应异常');

    health = () => {
      throw new Error('network down');
    };
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('network down'), '抛错信息');

    // 抛出的不是 Error：走兜底文案。
    const raise = (value: unknown): never => {
      throw value;
    };
    health = () => raise('boom');
    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('连接失败'), '兜底文案');
    expect(button('测试连接').disabled).toBe(false);
  });

  it('非 L1：没有地址输入框，测试只打服务端默认地址，语音配置只读', async () => {
    useAgentTeamsStore.setState({
      controllerUrl: 'http://old:8090',
      userLevel: 2,
    });
    await render();
    await openTab('连接');
    expect(query('#controller-url')).toBeNull();
    expect(query('button[title="重置为默认"]')).toBeNull();
    expect(contentText()).toContain(
      '后端地址由管理员（L1）在「后端」页统一配置；当前身份不支持按请求覆盖 Controller 地址。',
    );

    userClick(button('测试连接'));
    await waitFor(() => contentText().includes('测试成功'), '测试结果');
    expect(healthCalls()).toHaveLength(1);
    expect(healthCalls()[0]?.url).not.toContain('controllerUrl');

    await openTab('后端');
    expect(stub('speech')?.dataset.canManage).toBe('false');
  });

  it('连接状态、延迟、上次连接、错误与历史照 store 显示', async () => {
    await render();
    await openTab('连接');
    expect(panel().className).toContain('space-y-5 py-4');
    expect(contentText()).toContain('连接状态： 已连接');
    expect(contentText()).toContain('连接延迟：10ms');
    expect(contentText()).not.toContain('上次连接');
    expect(contentText()).not.toContain('连接历史');
    expect(contentText()).toContain('未从基础设施 API 获取到 Homeserver 地址');
    expect(panel().querySelector('.animate-spin')).toBeNull();

    const at = new Date(2026, 0, 2, 3, 4, 5).getTime();
    useAgentTeamsStore.setState({
      isConnected: false,
      isChecking: true,
      connectionError: 'Controller 不可达',
      lastConnectedAt: at,
      connectionHistory: [
        {
          timestamp: at,
          url: 'http://a:8090',
          success: true,
          latency: 12,
          error: null,
        },
        {
          timestamp: at + 1000,
          url: 'http://b:8090',
          success: false,
          latency: null,
          error: 'HTTP 503',
        },
      ],
    });
    await settle(0);
    expect(contentText()).toContain('连接状态： 未连接');
    expect(contentText()).not.toContain('连接延迟');
    expect(contentText()).toContain('Controller 不可达');
    expect(contentText()).toContain(
      `上次连接: ${new Date(at).toLocaleTimeString('zh-CN')}`,
    );
    expect(contentText()).toContain('连接 Controller 后自动获取');
    expect(panel().querySelector('.animate-spin')).not.toBeNull();
    const rows = queryAll(String.raw`[role="tabpanel"] .bg-muted\/50`);
    expect(rows).toHaveLength(2);
    expect(rows[0]?.querySelector('.bg-emerald-500')).not.toBeNull();
    expect(rows[0]?.textContent).toContain('http://a:8090');
    expect(rows[0]?.textContent).toContain('12ms');
    expect(rows[1]?.querySelector('.bg-red-500')).not.toBeNull();
    expect(rows[1]?.textContent).toContain('HTTP 503');
    expect(rows[1]?.textContent).not.toContain('ms');
  });

  it('Homeserver 地址取自基础设施接口，只读显示', async () => {
    infrastructure.value = {
      matrix: { homeserver: 'http://matrix:6167' },
    } as InfrastructureInfo;
    await render();
    await openTab('连接');
    const field = queryAll<HTMLInputElement>(
      '[role="tabpanel"] input[readonly]',
    );
    expect(field).toHaveLength(1);
    expect(field[0]?.value).toBe('http://matrix:6167');
    expect(contentText()).not.toContain('未从基础设施 API 获取到');
  });

  it('自动重连开关与重连间隔直接写进全局状态（立即生效，不等保存）', async () => {
    await render();
    await openTab('连接');
    expect(query('[role="tabpanel"] input[type="number"]')).toBeNull();

    userClick(must('[role="tabpanel"] [role="switch"]'));
    await settle(0);
    expect(useAgentTeamsStore.getState().autoReconnect).toBe(true);
    const interval = () =>
      must<HTMLInputElement>('[role="tabpanel"] input[type="number"]');
    expect(interval().value).toBe('5');
    expect(interval().getAttribute('min')).toBe('5');
    expect(interval().getAttribute('max')).toBe('120');

    typeInto(interval(), '30');
    await settle(0);
    expect(useAgentTeamsStore.getState().reconnectInterval).toBe(30_000);

    // 小于 5 秒或不是数字：不写入。
    typeInto(interval(), '3');
    await settle(0);
    expect(useAgentTeamsStore.getState().reconnectInterval).toBe(30_000);
    typeInto(interval(), '');
    await settle(0);
    expect(useAgentTeamsStore.getState().reconnectInterval).toBe(30_000);

    const persisted = JSON.parse(
      localStorage.getItem('agentteams-store') ?? '{}',
    );
    expect(persisted.state).toMatchObject({
      autoReconnect: true,
      reconnectInterval: 30_000,
    });

    userClick(must('[role="tabpanel"] [role="switch"]'));
    await settle(0);
    expect(useAgentTeamsStore.getState().autoReconnect).toBe(false);
    expect(query('[role="tabpanel"] input[type="number"]')).toBeNull();
  });
});

describe('SettingsDialog · Beta功能', () => {
  it('任务看板开关关掉后，带 taskBoard 标记的导航项不再可见', async () => {
    const flagged = navItems.filter(
      (item) => item.hiddenByFlag === 'taskBoard',
    );
    expect(flagged.length).toBeGreaterThan(0);
    await render();
    await openTab('Beta功能');
    expect(panel().className).toContain('space-y-4 py-4');
    expect(contentText()).toContain(
      '关闭后工作台的任务与产物分类会隐藏，原有直接链接仍然可用',
    );
    const toggle = () => must('[role="tabpanel"] [role="switch"]');
    expect(toggle().getAttribute('aria-checked')).toBe('true');
    expect(flagged.every((item) => isNavItemVisible(item, null))).toBe(true);

    userClick(toggle());
    await settle(0);
    expect(useAgentTeamsStore.getState().taskBoardVisible).toBe(false);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(flagged.some((item) => isNavItemVisible(item, null))).toBe(false);
    expect(
      JSON.parse(localStorage.getItem('agentteams-store') ?? '{}').state
        .taskBoardVisible,
    ).toBe(false);

    userClick(toggle());
    await settle(0);
    expect(useAgentTeamsStore.getState().taskBoardVisible).toBe(true);
    expect(flagged.every((item) => isNavItemVisible(item, null))).toBe(true);
  });
});
