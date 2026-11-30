import {
  cleanup,
  mountBody,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerChannelsPanel from './worker-channels-panel.vue';

const BASE = '/api/agentteams/workers/w1/channels';
const JSON_HEADERS = { 'content-type': 'application/json' };
const NO_STORE = { cache: 'no-store' };
const UNAVAILABLE =
  '当前 Controller 未提供频道端点，或该 Worker 的 QwenPaw 版本过旧（无 channel 路由）。升级 AgentTeams / Worker 运行时后自动生效。';

type Config = Record<string, unknown>;

interface Recorded {
  init: RequestInit | undefined;
  method: string;
  path: string;
  url: string;
}

interface QrStep {
  credentials?: Record<string, string>;
  status: string;
}

interface ServerOptions {
  builtin?: string[];
  canonicalize?: (channel: string, config: Config) => Config;
  channels?: Record<string, Config>;
  conflicts?: Record<string, Array<{ agent_id: string; agent_name: string }>>;
  persisted?: null | string;
  qrScript?: QrStep[];
  schemas?: Record<string, unknown>;
  types?: string[];
}

type Intercept = (
  call: Recorded,
) => Promise<Response | undefined> | Response | undefined;

const QQ_SCHEMA = {
  label: 'QQ',
  description: '',
  plugin_id: 'qq',
  config_fields: [
    { name: 'enabled', label: '启用', type: 'switch' },
    { name: 'app_id', label: 'App ID', type: 'text', required: true },
    { name: 'client_secret', label: 'Client Secret', type: 'password' },
  ],
};
const MATRIX_SCHEMA = {
  label: 'Matrix',
  description: '',
  plugin_id: 'matrix',
  config_fields: [{ name: 'enabled', label: '启用', type: 'switch' }],
};

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, { status, headers });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function installServer(options: ServerOptions = {}) {
  const state = {
    channels: clone(
      options.channels ?? {
        qq: { enabled: true, app_id: '123', client_secret: 's3cret' },
        matrix: { enabled: false },
        dingtalk: { enabled: false, client_id: 'cid1', client_secret: 'cs' },
        console: { enabled: false },
      },
    ),
    qrPolls: 0,
    restarts: [] as string[],
  };
  const builtin = new Set(options.builtin ?? ['dingtalk', 'console']);
  const calls: Recorded[] = [];
  const control: { intercept: Intercept | null } = { intercept: null };

  async function route(call: Recorded): Promise<Response> {
    const rest = call.path.slice(BASE.length).split('/').filter(Boolean);
    const [first, action, sub] = rest;
    const { method } = call;
    if (!call.path.startsWith(BASE)) return json({ detail: 'not found' }, 404);
    if (first === undefined) {
      const list: Record<string, Config> = {};
      for (const [name, config] of Object.entries(state.channels)) {
        list[name] = builtin.has(name)
          ? { ...config, isBuiltin: true }
          : { ...config };
      }
      return json(list);
    }
    if (first === 'types' && action === undefined) {
      return json(options.types ?? Object.keys(state.channels));
    }
    if (first === 'schemas' && action === undefined) {
      return json(options.schemas ?? { qq: QQ_SCHEMA, matrix: MATRIX_SCHEMA });
    }
    const channel = decodeURIComponent(first);
    const current = state.channels[channel];
    if (!current) {
      return json({ detail: `Channel not found: ${channel}` }, 404);
    }
    if (action === undefined && method === 'GET') return json(current);
    if (action === undefined && method === 'PUT') {
      const body = JSON.parse(String(call.init?.body)) as Config;
      Reflect.deleteProperty(body, 'isBuiltin');
      state.channels[channel] = options.canonicalize?.(channel, body) ?? body;
      const persisted =
        options.persisted === undefined ? 'true' : options.persisted;
      return json(
        state.channels[channel],
        200,
        persisted === null ? {} : { 'x-agentteams-minio-persisted': persisted },
      );
    }
    if (action === 'health' && method === 'GET') {
      return json({
        channel,
        status: current.enabled === true ? 'healthy' : 'disabled',
        detail: '',
      });
    }
    if (action === 'restart' && method === 'POST') {
      state.restarts.push(channel);
      return json({ channel, status: 'restarted', detail: '' });
    }
    if (action === 'conflict-check' && method === 'POST') {
      const agents = options.conflicts?.[channel] ?? [];
      return json({ conflict: agents.length > 0, agents });
    }
    if (action === 'qrcode' && sub === undefined && method === 'GET') {
      return json({ qrcode_img: `PNG-${channel}`, poll_token: 'tok/1 &x' });
    }
    if (action === 'qrcode' && sub === 'status' && method === 'GET') {
      const script = options.qrScript ?? [
        { status: 'success', credentials: {} },
      ];
      const step = script[Math.min(state.qrPolls, script.length - 1)];
      state.qrPolls += 1;
      return json({
        status: step?.status,
        credentials: step?.credentials ?? {},
      });
    }
    return json({ detail: 'not found' }, 404);
  }

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const call: Recorded = {
        init,
        method: (init?.method ?? 'GET').toUpperCase(),
        path: new URL(url, 'http://dashboard.test').pathname,
        url,
      };
      calls.push(call);
      const override = await control.intercept?.(call);
      return override ?? route(call);
    },
  );
  vi.stubGlobal('fetch', fetchMock);

  return {
    calls,
    control,
    state,
    of: (method: string, suffix: string) =>
      calls.filter(
        (call) => call.method === method && call.url === `${BASE}${suffix}`,
      ),
    urls: () => calls.map((call) => `${call.method} ${call.url}`),
    writes: () => calls.filter((call) => call.method !== 'GET'),
  };
}

type Server = ReturnType<typeof installServer>;

function on(
  method: string,
  suffix: string,
  respond: () => Promise<Response> | Response,
): Intercept {
  return (call) =>
    call.method === method && call.url === `${BASE}${suffix}`
      ? respond()
      : undefined;
}

function mountPanel() {
  return mountBody(WorkerChannelsPanel, { workerName: 'w1' });
}

function textOf(el: Element | null | undefined): string {
  return (el?.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function root(): HTMLElement {
  const el = document.querySelector<HTMLElement>('[data-v-app] > *');
  if (!el) throw new Error('面板未渲染');
  return el;
}

function rows(): HTMLElement[] {
  return queryAll('div.space-y-1 > div.rounded-md');
}

function header(row: HTMLElement): Element[] {
  return [...(row.firstElementChild?.children ?? [])];
}

function row(channel: string): HTMLElement {
  const found = rows().find((item) => textOf(header(item)[1]) === channel);
  if (!found) throw new Error(`找不到频道行：${channel}`);
  return found;
}

function rowButton(channel: string, name: string): HTMLButtonElement {
  const found = [
    ...row(channel).querySelectorAll<HTMLButtonElement>('button'),
  ].find((item) => textOf(item) === name);
  if (!found) throw new Error(`找不到按钮：${channel} / ${name}`);
  return found;
}

function hasRowButton(channel: string, name: string): boolean {
  return [...row(channel).querySelectorAll('button')].some(
    (item) => textOf(item) === name,
  );
}

function toggle(channel: string): HTMLButtonElement {
  const found = header(row(channel))[0];
  if (!(found instanceof HTMLButtonElement)) {
    throw new TypeError(`找不到展开按钮：${channel}`);
  }
  return found;
}

function dot(channel: string) {
  const el = header(row(channel))[2];
  return {
    label: el?.getAttribute('aria-label') ?? null,
    text: textOf(el),
    title: el?.getAttribute('title') ?? null,
  };
}

function field<T extends HTMLElement = HTMLInputElement>(
  channel: string,
  label: string,
): T {
  const found = [...row(channel).querySelectorAll('label')].find(
    (item) => textOf(item.querySelector('span')) === label,
  );
  const control = found?.querySelector<T>('input,select,textarea');
  if (!control) throw new Error(`找不到字段：${channel} / ${label}`);
  return control;
}

function isOpen(channel: string): boolean {
  return row(channel).querySelector('label') !== null;
}

function messageOf(el: Element) {
  return {
    kind: el.className.includes('text-emerald-600') ? 'ok' : 'err',
    text: el.querySelector('span')?.textContent ?? '',
  };
}

function panelMessages() {
  return [...root().children]
    .filter((el) => el.tagName === 'P' && el.className.includes('items-start'))
    .map((el) => messageOf(el));
}

function rowErrors(channel: string) {
  return [...row(channel).children]
    .filter((el) => el.tagName === 'P')
    .map((el) => messageOf(el));
}

async function ready(): Promise<void> {
  await vi.waitFor(() => {
    if (rows().length === 0) throw new Error('列表未就绪');
  });
  await settle();
}

async function open(channel: string): Promise<void> {
  userClick(toggle(channel));
  await vi.waitFor(() => expect(isOpen(channel)).toBe(true));
}

async function save(channel: string): Promise<void> {
  userClick(rowButton(channel, '保存（热加载免重启）'));
  await settle();
}

function putInit(body: Config): RequestInit {
  return { method: 'PUT', headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function postInit(body: Config): RequestInit {
  return { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('WorkerChannelsPanel 加载', { timeout: 20_000 }, () => {
  it('挂载后延迟一个宏任务并发读 channels/types/schemas（no-store），再只对已启用频道读 health', async () => {
    const server = installServer();
    mountPanel();

    expect(server.calls).toHaveLength(0);
    expect(textOf(root())).toBe('频道配置加载中…');

    await ready();
    expect(
      server.calls.slice(0, 3).map((call) => [call.url, call.init]),
    ).toEqual([
      [BASE, NO_STORE],
      [`${BASE}/types`, NO_STORE],
      [`${BASE}/schemas`, NO_STORE],
    ]);
    expect(server.calls.slice(3).map((call) => [call.url, call.init])).toEqual([
      [`${BASE}/qq/health`, NO_STORE],
    ]);
    expect(rows().map((item) => textOf(header(item)[1]))).toEqual([
      'qq',
      'matrix',
      'dingtalk',
      'console',
    ]);
    expect(rows().map((item) => textOf(header(item)[0]))).toEqual([
      'QQ',
      'Matrix',
      'dingtalk',
      'console',
    ]);
    expect(dot('qq')).toEqual({ label: 'healthy', text: '', title: 'healthy' });
    expect(dot('matrix').text).toBe('未启用');
  });

  it('挂载后立刻卸载：延迟加载的定时器被清掉，不发任何请求', async () => {
    const server = installServer();
    mountPanel();
    cleanup();
    await settle();
    expect(server.calls).toHaveLength(0);
  });

  it.each(['', '/types', '/schemas'])(
    '三个读接口任一 404（%s）→ 版本门占位横幅，不读 health',
    async (suffix) => {
      const server = installServer();
      server.control.intercept = on('GET', suffix, () =>
        json({ detail: 'not found' }, 404),
      );
      mountPanel();

      await vi.waitFor(() => expect(textOf(root())).toBe(UNAVAILABLE));
      await settle();
      expect(server.calls).toHaveLength(3);
      expect(queryAll('button')).toHaveLength(0);
    },
  );

  it('读接口非 2xx（含 403）→ 加载失败：HTTP a/b/c，不进只读态；重试成功后进入列表', async () => {
    const server = installServer();
    server.control.intercept = on('GET', '/types', () =>
      json({ detail: 'forbidden' }, 403),
    );
    mountPanel();

    await vi.waitFor(() =>
      expect(textOf(root().querySelector('span'))).toBe(
        '加载失败：HTTP 200/403/200',
      ),
    );
    expect(rows()).toHaveLength(0);
    const retry = queryAll<HTMLButtonElement>('button');
    expect(retry.map((item) => textOf(item))).toEqual(['重试']);

    server.control.intercept = null;
    userClick(retry[0] as HTMLButtonElement);
    await ready();
    expect(server.calls.slice(3, 6).map((call) => call.url)).toEqual([
      BASE,
      `${BASE}/types`,
      `${BASE}/schemas`,
    ]);
    expect(rows()).toHaveLength(4);
  });

  it('读接口网络错误 → 加载失败：<错误消息>；非 Error 抛出 → 加载失败：加载失败', async () => {
    const server = installServer();
    server.control.intercept = on('GET', '/schemas', () => {
      throw new TypeError('Failed to fetch');
    });
    mountPanel();
    await vi.waitFor(() =>
      expect(textOf(root().querySelector('span'))).toBe(
        '加载失败：Failed to fetch',
      ),
    );

    cleanup();
    server.control.intercept = on('GET', '/schemas', () => {
      // oxlint-disable-next-line no-throw-literal -- 覆盖原版 `err instanceof Error` 的 else 分支
      throw 'boom';
    });
    mountPanel();
    await vi.waitFor(() =>
      expect(textOf(root().querySelector('span'))).toBe('加载失败：加载失败'),
    );
  });

  it('单个频道 health 失败不阻塞列表，圆点停在检查中', async () => {
    const server = installServer();
    server.control.intercept = on('GET', '/qq/health', () =>
      json({ detail: 'boom' }, 500),
    );
    mountPanel();
    await ready();
    expect(server.of('GET', '/qq/health')).toHaveLength(1);
    expect(dot('qq')).toEqual({
      label: 'checking',
      text: '',
      title: '健康检查中…',
    });
  });
});

const SAVED_OK = '已保存 · 读回验证通过 · MinIO 基线已收敛';

async function editAppId(value: string): Promise<Server> {
  const server = installServer();
  mountPanel();
  await ready();
  await open('qq');
  typeInto(field('qq', 'App ID *'), value);
  await settle();
  return server;
}

async function expectSaved(text = SAVED_OK): Promise<void> {
  await vi.waitFor(() =>
    expect(panelMessages()).toEqual([{ kind: 'ok', text }]),
  );
  await settle();
}

describe(
  'WorkerChannelsPanel 保存频道配置后实际生效',
  { timeout: 20_000 },
  () => {
    it('已启用频道：预检 POST → PUT 完整配置 → 读回 GET → 重读 health；再打开与重新挂载都是新值', async () => {
      const server = await editAppId('999');
      const before = server.calls.length;
      await save('qq');
      await expectSaved();

      const payload = { enabled: true, app_id: '999', client_secret: 's3cret' };
      expect(
        server.calls.slice(before).map((call) => [call.url, call.init]),
      ).toEqual([
        [`${BASE}/qq/conflict-check`, postInit(payload)],
        [`${BASE}/qq`, putInit(payload)],
        [`${BASE}/qq`, NO_STORE],
        [`${BASE}/qq/health`, NO_STORE],
      ]);
      expect(server.state.channels.qq).toEqual(payload);
      expect(isOpen('qq')).toBe(false);

      await open('qq');
      expect(field('qq', 'App ID *').value).toBe('999');
      expect(field('qq', 'Client Secret').value).toBe('s3cret');
      expect(panelMessages()).toEqual([]);

      cleanup();
      mountPanel();
      await ready();
      await open('qq');
      expect(field('qq', 'App ID *').value).toBe('999');
    });

    it('把未启用频道打开：PUT enabled=true，行内从"未启用"变成健康点，health 对两个已启用频道重读', async () => {
      const server = installServer();
      mountPanel();
      await ready();
      expect(dot('matrix').text).toBe('未启用');
      await open('matrix');
      const enabled = field('matrix', '启用');
      expect(enabled.type).toBe('checkbox');
      expect(enabled.checked).toBe(false);
      enabled.click();
      await settle();
      const before = server.calls.length;
      await save('matrix');
      await expectSaved();

      expect(
        server.calls.slice(before).map((call) => [call.url, call.init]),
      ).toEqual([
        [`${BASE}/matrix/conflict-check`, postInit({ enabled: true })],
        [`${BASE}/matrix`, putInit({ enabled: true })],
        [`${BASE}/matrix`, NO_STORE],
        [`${BASE}/qq/health`, NO_STORE],
        [`${BASE}/matrix/health`, NO_STORE],
      ]);
      expect(server.state.channels.matrix).toEqual({ enabled: true });
      expect(dot('matrix')).toEqual({
        label: 'healthy',
        text: '',
        title: 'healthy',
      });

      cleanup();
      mountPanel();
      await ready();
      expect(dot('matrix').label).toBe('healthy');
      await open('matrix');
      expect(field('matrix', '启用').checked).toBe(true);
    });

    it('把已启用频道关掉：不发预检，PUT enabled=false，行内变"未启用"，不再读它的 health', async () => {
      const server = installServer();
      mountPanel();
      await ready();
      await open('qq');
      field('qq', '启用').click();
      await settle();
      const before = server.calls.length;
      await save('qq');
      await expectSaved();

      const payload = {
        enabled: false,
        app_id: '123',
        client_secret: 's3cret',
      };
      expect(
        server.calls.slice(before).map((call) => [call.url, call.init]),
      ).toEqual([
        [`${BASE}/qq`, putInit(payload)],
        [`${BASE}/qq`, NO_STORE],
      ]);
      expect(server.state.channels.qq).toEqual(payload);
      expect(dot('qq').text).toBe('未启用');

      cleanup();
      mountPanel();
      await ready();
      expect(dot('qq').text).toBe('未启用');
    });

    it('builtin 频道（未启用）：PUT 剥掉 isBuiltin、不发预检；再打开与重新挂载都是新值', async () => {
      const server = installServer();
      mountPanel();
      await ready();
      await open('dingtalk');
      expect(field('dingtalk', 'client_id').value).toBe('cid1');
      typeInto(field('dingtalk', 'client_id'), 'cid2');
      await settle();
      await save('dingtalk');
      await expectSaved();

      const payload = {
        enabled: false,
        client_id: 'cid2',
        client_secret: 'cs',
      };
      expect(server.writes().map((call) => [call.url, call.init])).toEqual([
        [`${BASE}/dingtalk`, putInit(payload)],
      ]);
      expect(server.state.channels.dingtalk).toEqual(payload);

      await open('dingtalk');
      expect(field('dingtalk', 'client_id').value).toBe('cid2');

      cleanup();
      mountPanel();
      await ready();
      await open('dingtalk');
      expect(field('dingtalk', 'client_id').value).toBe('cid2');
    });

    it('console 频道：保存强制 enabled=true（预检与 PUT 都带），保存后行内出现健康点', async () => {
      const server = installServer();
      mountPanel();
      await ready();
      expect(dot('console').text).toBe('未启用');
      await open('console');
      await save('console');
      await expectSaved();

      expect(server.writes().map((call) => [call.url, call.init])).toEqual([
        [`${BASE}/console/conflict-check`, postInit({ enabled: true })],
        [`${BASE}/console`, putInit({ enabled: true })],
      ]);
      expect(server.state.channels.console).toEqual({ enabled: true });
      expect(dot('console').label).toBe('healthy');
    });

    it('各字段类型写回的值类型：number→数字、list→数组、json→对象、select→字符串', async () => {
      const server = installServer({
        channels: {
          custom: {
            enabled: false,
            port: 8080,
            allow_from: ['a', 'b'],
            rooms: {},
            mode: 'open',
          },
        },
        builtin: [],
        schemas: {
          custom: {
            label: 'Custom',
            description: '',
            config_fields: [
              { name: 'enabled', label: '启用', type: 'switch' },
              {
                name: 'port',
                label: { en: 'Port', zh: '端口' },
                type: 'number',
              },
              { name: 'allow_from', type: 'list', help: '白名单' },
              { name: 'rooms', label: 'Rooms', type: 'json' },
              {
                name: 'mode',
                label: 'Mode',
                type: 'select',
                options: ['open', 'allowlist'],
              },
            ],
          },
        },
      });
      mountPanel();
      await ready();
      await open('custom');

      const port = field('custom', '端口');
      expect(port.type).toBe('number');
      expect(port.value).toBe('8080');
      typeInto(port, '8081');
      const list = field('custom', 'allow_from');
      expect(list.value).toBe('a, b');
      expect(list.placeholder).toBe(
        '逗号分隔，如：@alice:example.org, @bob:example.org',
      );
      typeInto(list, ' x , y ,');
      const rooms = field<HTMLTextAreaElement>('custom', 'Rooms');
      expect(rooms.value).toBe('');
      expect(rooms.placeholder).toBe(
        'JSON 对象，如：{"!room:example.org": {"require_mention": true}}',
      );
      typeInto(rooms, '{"r1": {"require_mention": true}}');
      const mode = field<HTMLSelectElement>('custom', 'Mode');
      expect([...mode.options].map((item) => item.textContent?.trim())).toEqual(
        ['（空）', 'open', 'allowlist'],
      );
      expect(mode.value).toBe('open');
      mode.value = 'allowlist';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();

      // 受控回写（同原版）：list 末尾逗号被吞、json 按两格缩进重排
      expect(list.value).toBe('x, y');
      expect(rooms.value).toBe(
        JSON.stringify({ r1: { require_mention: true } }, null, 2),
      );
      // 非法 JSON 不入草稿，输入回退到上次有效值
      typeInto(rooms, '{"r1": ');
      await settle();
      expect(rooms.value).toBe(
        JSON.stringify({ r1: { require_mention: true } }, null, 2),
      );

      await save('custom');
      await expectSaved();
      const payload = {
        enabled: false,
        port: 8081,
        allow_from: ['x', 'y'],
        rooms: { r1: { require_mention: true } },
        mode: 'allowlist',
      };
      expect(server.writes().map((call) => [call.url, call.init])).toEqual([
        [`${BASE}/custom`, putInit(payload)],
      ]);
      expect(server.state.channels.custom).toEqual(payload);

      cleanup();
      mountPanel();
      await ready();
      await open('custom');
      expect(field('custom', '端口').value).toBe('8081');
      expect(field('custom', 'allow_from').value).toBe('x, y');
      expect(field<HTMLSelectElement>('custom', 'Mode').value).toBe(
        'allowlist',
      );
      expect(textOf(row('custom').querySelector('label span.block'))).toBe(
        '白名单',
      );
    });

    it('清空输入的写回值：number→空串、list→空数组、json→空对象、select→空串', async () => {
      const server = installServer({
        channels: {
          custom: {
            enabled: false,
            port: 8080,
            allow_from: ['a'],
            rooms: { r1: 1 },
            mode: 'open',
          },
        },
        builtin: [],
        schemas: {
          custom: {
            label: 'Custom',
            description: '',
            config_fields: [
              { name: 'port', label: 'Port', type: 'number' },
              { name: 'allow_from', label: 'Allow', type: 'list' },
              { name: 'rooms', label: 'Rooms', type: 'json' },
              {
                name: 'mode',
                label: 'Mode',
                type: 'select',
                options: ['open'],
              },
            ],
          },
        },
      });
      mountPanel();
      await ready();
      await open('custom');
      typeInto(field('custom', 'Port'), '');
      typeInto(field('custom', 'Allow'), '  ');
      typeInto(field<HTMLTextAreaElement>('custom', 'Rooms'), ' ');
      const mode = field<HTMLSelectElement>('custom', 'Mode');
      mode.value = '';
      mode.dispatchEvent(new Event('change', { bubbles: true }));
      await settle();
      await save('custom');
      await expectSaved();

      expect(server.writes().map((call) => [call.url, call.init])).toEqual([
        [
          `${BASE}/custom`,
          putInit({
            enabled: false,
            port: '',
            allow_from: [],
            rooms: {},
            mode: '',
          }),
        ],
      ]);
    });

    it('编辑区"取消"：不发任何写请求，草稿丢弃，再打开回到已保存值', async () => {
      const server = await editAppId('999');
      userClick(rowButton('qq', '取消'));
      await settle();
      expect(isOpen('qq')).toBe(false);
      expect(server.writes()).toHaveLength(0);

      await open('qq');
      expect(field('qq', 'App ID *').value).toBe('123');
      expect(server.state.channels.qq?.app_id).toBe('123');
    });
  },
);

describe(
  'WorkerChannelsPanel 保存后的读回与 MinIO 提示',
  { timeout: 20_000 },
  () => {
    it('读回值与发出值不一致：提示手动核对；本地列表仍用发出值（同原版），重新挂载才是服务端值', async () => {
      const server = installServer({
        canonicalize: (_channel, config) => ({
          ...config,
          app_id: String(config.app_id).toUpperCase(),
        }),
      });
      mountPanel();
      await ready();
      await open('qq');
      typeInto(field('qq', 'App ID *'), 'abc');
      await settle();
      await save('qq');
      await expectSaved(
        '已保存 · 读回不一致（app_id），请手动核对 · MinIO 基线已收敛',
      );
      expect(server.state.channels.qq?.app_id).toBe('ABC');

      await open('qq');
      expect(field('qq', 'App ID *').value).toBe('abc');

      cleanup();
      mountPanel();
      await ready();
      await open('qq');
      expect(field('qq', 'App ID *').value).toBe('ABC');
    });

    it('读回请求网络失败：仍算保存成功，提示读回验证不可用', async () => {
      const server = await editAppId('999');
      let puts = 0;
      server.control.intercept = (call) => {
        if (call.url !== `${BASE}/qq`) return undefined;
        if (call.method === 'PUT') {
          puts += 1;
          return undefined;
        }
        if (puts > 0) throw new TypeError('Failed to fetch');
        return undefined;
      };
      await save('qq');
      await expectSaved('已保存 · 读回验证不可用 · MinIO 基线已收敛');
      expect(server.state.channels.qq?.app_id).toBe('999');
      expect(isOpen('qq')).toBe(false);
    });

    it('读回请求非 2xx：仍算保存成功，读回一段为空（同原版）', async () => {
      const server = await editAppId('999');
      server.control.intercept = on('GET', '/qq', () =>
        json({ detail: 'boom' }, 500),
      );
      await save('qq');
      await expectSaved('已保存 ·  · MinIO 基线已收敛');
      expect(server.state.channels.qq?.app_id).toBe('999');
    });

    it.each([
      ['false', '已保存 · 读回验证通过 · MinIO 基线未收敛（参考值，非写失败）'],
      ['skipped', '已保存 · 读回验证通过 · MinIO 读回跳过'],
      [null, '已保存 · 读回验证通过 · MinIO 读回跳过'],
    ])(
      '响应头 x-agentteams-minio-persisted=%s → %s',
      async (persisted, text) => {
        const server = installServer({ persisted });
        mountPanel();
        await ready();
        await open('qq');
        typeInto(field('qq', 'App ID *'), '999');
        await settle();
        await save('qq');
        await expectSaved(text);
        expect(server.state.channels.qq?.app_id).toBe('999');
      },
    );
  },
);

describe('WorkerChannelsPanel 保存失败', { timeout: 20_000 }, () => {
  it.each([
    [403, { detail: 'forbidden: read-only role' }, 'forbidden: read-only role'],
    [409, { message: 'stale config' }, 'stale config'],
    [500, { error: 'boom' }, 'boom'],
    [422, { detail: '', message: 'm', error: 'e' }, 'm'],
    [400, { detail: { msg: 'x' }, message: '', error: 'e' }, 'e'],
    [503, { detail: 42 }, 'HTTP 503'],
  ])(
    'PUT %i：提示"保存失败：<detail→message→error→HTTP 状态>"，表单与草稿保留、不读回、不变只读，可直接重试',
    async (status, body, detail) => {
      const server = await editAppId('999');
      server.control.intercept = on('PUT', '/qq', () => json(body, status));
      const healthBefore = server.of('GET', '/qq/health').length;
      await save('qq');

      await vi.waitFor(() =>
        expect(panelMessages()).toEqual([
          { kind: 'err', text: `保存失败：${detail}` },
        ]),
      );
      await settle();
      expect(server.of('PUT', '/qq')).toHaveLength(1);
      expect(server.of('GET', '/qq')).toHaveLength(0);
      expect(server.of('GET', '/qq/health')).toHaveLength(healthBefore);
      expect(server.state.channels.qq?.app_id).toBe('123');
      expect(isOpen('qq')).toBe(true);
      expect(field('qq', 'App ID *').value).toBe('999');
      expect(field('qq', 'App ID *').disabled).toBe(false);
      expect(rowButton('qq', '保存（热加载免重启）').disabled).toBe(false);

      server.control.intercept = null;
      await save('qq');
      await expectSaved();
      expect(server.of('PUT', '/qq')).toHaveLength(2);
      expect(server.state.channels.qq?.app_id).toBe('999');
    },
  );

  it('PUT 非 2xx 且响应体不是 JSON：提示"保存失败：HTTP <状态>"', async () => {
    const server = await editAppId('999');
    server.control.intercept = on(
      'PUT',
      '/qq',
      () => new Response('Bad Gateway', { status: 502 }),
    );
    await save('qq');
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'err', text: '保存失败：HTTP 502' },
      ]),
    );
    expect(isOpen('qq')).toBe(true);
    expect(server.state.channels.qq?.app_id).toBe('123');
  });

  it('PUT 网络错误：提示错误消息原文（无前缀）；非 Error 抛出提示"保存失败"；表单保留、保存按钮恢复', async () => {
    const server = await editAppId('999');
    server.control.intercept = on('PUT', '/qq', () => {
      throw new TypeError('Failed to fetch');
    });
    await save('qq');
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'err', text: 'Failed to fetch' },
      ]),
    );
    expect(isOpen('qq')).toBe(true);
    expect(field('qq', 'App ID *').value).toBe('999');
    expect(rowButton('qq', '保存（热加载免重启）').disabled).toBe(false);

    server.control.intercept = on('PUT', '/qq', () => {
      // oxlint-disable-next-line no-throw-literal -- 覆盖原版 `err instanceof Error` 的 else 分支
      throw 'boom';
    });
    await save('qq');
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([{ kind: 'err', text: '保存失败' }]),
    );
    expect(server.state.channels.qq?.app_id).toBe('123');
    expect(server.of('GET', '/qq')).toHaveLength(0);
  });

  it('PUT 进行中：保存按钮禁用并显示转圈，再点不重复提交；完成后恢复', async () => {
    const server = await editAppId('999');
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.control.intercept = async (call) => {
      if (call.method === 'PUT') await gate;
      return undefined;
    };
    await save('qq');
    await vi.waitFor(() => expect(server.of('PUT', '/qq')).toHaveLength(1));
    await settle();

    const saveButton = rowButton('qq', '保存（热加载免重启）');
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.querySelector('svg.animate-spin')).not.toBeNull();
    expect(rowButton('qq', '取消').disabled).toBe(false);
    userClick(saveButton);
    await settle();
    expect(server.of('POST', '/qq/conflict-check')).toHaveLength(1);
    expect(server.of('PUT', '/qq')).toHaveLength(1);

    release();
    await expectSaved();
    expect(server.of('PUT', '/qq')).toHaveLength(1);
    await open('qq');
    expect(rowButton('qq', '保存（热加载免重启）').disabled).toBe(false);
    expect(
      rowButton('qq', '保存（热加载免重启）').querySelector('svg.animate-spin'),
    ).toBeNull();
  });

  it('预检进行中保存按钮不禁用，连点两次会发两次预检与两次 PUT（同原版）', async () => {
    const server = await editAppId('999');
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.control.intercept = async (call) => {
      if (call.url.endsWith('/conflict-check')) await gate;
      return undefined;
    };
    await save('qq');
    expect(rowButton('qq', '保存（热加载免重启）').disabled).toBe(false);
    await save('qq');
    expect(server.of('POST', '/qq/conflict-check')).toHaveLength(2);
    expect(server.of('PUT', '/qq')).toHaveLength(0);

    release();
    await expectSaved();
    expect(server.of('PUT', '/qq')).toHaveLength(2);
    expect(server.state.channels.qq?.app_id).toBe('999');
  });
});

const DING_ENABLED = {
  dingtalk: { enabled: true, client_id: 'cid1', client_secret: 'cs' },
};
const DING_PAYLOAD = { enabled: true, client_id: 'cid2', client_secret: 'cs' };
const SAVE = '保存（热加载免重启）';

async function editDingtalk(options: ServerOptions = {}): Promise<Server> {
  const server = installServer({ channels: DING_ENABLED, ...options });
  mountPanel();
  await ready();
  await open('dingtalk');
  typeInto(field('dingtalk', 'client_id'), 'cid2');
  await settle();
  return server;
}

function conflictText(): null | string {
  const el = row('dingtalk').querySelector('p.text-red-700');
  return el ? textOf(el) : null;
}

describe('WorkerChannelsPanel 保存前 Bot 冲突预检', { timeout: 20_000 }, () => {
  it('预检命中：只发 conflict-check、不发 PUT，显示冲突方；"取消"收起提示且不保存；"仍要保存"才 PUT 并生效', async () => {
    const server = await editDingtalk({
      conflicts: {
        dingtalk: [
          { agent_id: 'a1', agent_name: 'Alpha' },
          { agent_id: 'a2', agent_name: 'a2' },
          { agent_id: 'a3', agent_name: '' },
        ],
      },
    });
    await save('dingtalk');
    await vi.waitFor(() =>
      expect(conflictText()).toBe(
        'Bot 冲突：Alpha (a1)、a2、a3正在使用相同的 Bot 凭据，保存后对方将被挤下线。',
      ),
    );
    expect(server.writes().map((call) => [call.url, call.init])).toEqual([
      [`${BASE}/dingtalk/conflict-check`, postInit(DING_PAYLOAD)],
    ]);
    expect(server.state.channels.dingtalk?.client_id).toBe('cid1');
    expect(panelMessages()).toEqual([]);
    expect(rowButton('dingtalk', SAVE).disabled).toBe(false);

    userClick(rowButton('dingtalk', '取消'));
    await settle();
    expect(conflictText()).toBeNull();
    expect(isOpen('dingtalk')).toBe(true);
    expect(field('dingtalk', 'client_id').value).toBe('cid2');
    expect(server.of('PUT', '/dingtalk')).toHaveLength(0);

    await save('dingtalk');
    await vi.waitFor(() => expect(conflictText()).not.toBeNull());
    expect(server.of('POST', '/dingtalk/conflict-check')).toHaveLength(2);
    userClick(rowButton('dingtalk', '仍要保存'));
    await expectSaved();

    expect(server.of('PUT', '/dingtalk').map((call) => call.init)).toEqual([
      putInit(DING_PAYLOAD),
    ]);
    expect(server.of('POST', '/dingtalk/conflict-check')).toHaveLength(2);
    expect(server.of('GET', '/dingtalk')).toHaveLength(1);
    expect(server.state.channels.dingtalk).toEqual(DING_PAYLOAD);
    expect(isOpen('dingtalk')).toBe(false);

    await open('dingtalk');
    expect(conflictText()).toBeNull();
    expect(field('dingtalk', 'client_id').value).toBe('cid2');
  });

  it('预检无冲突 / conflict=true 但 agents 为空：直接 PUT', async () => {
    const server = await editDingtalk();
    server.control.intercept = on('POST', '/dingtalk/conflict-check', () =>
      json({ conflict: true, agents: [] }),
    );
    await save('dingtalk');
    await expectSaved();
    expect(conflictText()).toBeNull();
    expect(server.writes().map((call) => [call.url, call.init])).toEqual([
      [`${BASE}/dingtalk/conflict-check`, postInit(DING_PAYLOAD)],
      [`${BASE}/dingtalk`, putInit(DING_PAYLOAD)],
    ]);
    expect(server.state.channels.dingtalk).toEqual(DING_PAYLOAD);
  });

  it('预检 404（旧版本无此路由）：console.warn 后照常保存', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = await editDingtalk();
    server.control.intercept = on('POST', '/dingtalk/conflict-check', () =>
      json({ detail: 'not found' }, 404),
    );
    await save('dingtalk');
    await expectSaved();
    expect(warn.mock.calls).toEqual([
      ['conflict-check unavailable (HTTP 404); saving without preflight'],
    ]);
    expect(server.state.channels.dingtalk).toEqual(DING_PAYLOAD);
  });

  it('预检网络错误：console.warn 带上错误对象后照常保存', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = new TypeError('Failed to fetch');
    const server = await editDingtalk();
    server.control.intercept = on('POST', '/dingtalk/conflict-check', () => {
      throw failure;
    });
    await save('dingtalk');
    await expectSaved();
    expect(warn.mock.calls).toEqual([
      ['conflict-check failed; saving without preflight', failure],
    ]);
    expect(server.of('PUT', '/dingtalk').map((call) => call.init)).toEqual([
      putInit(DING_PAYLOAD),
    ]);
    expect(server.state.channels.dingtalk).toEqual(DING_PAYLOAD);
  });
});

describe('WorkerChannelsPanel 重启频道', { timeout: 20_000 }, () => {
  it('POST /{channel}/restart（无 body、无头）→ 成功提示带返回的 status，并重读已启用频道的 health', async () => {
    const server = installServer();
    mountPanel();
    await ready();
    expect(server.of('GET', '/qq/health')).toHaveLength(1);

    userClick(rowButton('qq', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'ok', text: '已重启频道（restarted）' },
      ]),
    );
    await settle();
    expect(server.writes().map((call) => [call.url, call.init])).toEqual([
      [`${BASE}/qq/restart`, { method: 'POST' }],
    ]);
    expect(server.state.restarts).toEqual(['qq']);
    expect(server.of('GET', '/qq/health')).toHaveLength(2);
    expect(server.calls.at(-1)?.url).toBe(`${BASE}/qq/health`);
    expect(dot('qq').label).toBe('healthy');
  });

  it('返回体带其他 status → 原样显示；返回体不是 JSON → 回落 restarted', async () => {
    const server = installServer();
    mountPanel();
    await ready();
    server.control.intercept = on('POST', '/matrix/restart', () =>
      json({ channel: 'matrix', status: 'reloaded', detail: '' }),
    );
    userClick(rowButton('matrix', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'ok', text: '已重启频道（reloaded）' },
      ]),
    );

    server.control.intercept = on(
      'POST',
      '/matrix/restart',
      () => new Response('ok', { status: 200 }),
    );
    userClick(rowButton('matrix', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'ok', text: '已重启频道（restarted）' },
      ]),
    );
    expect(server.of('POST', '/matrix/restart')).toHaveLength(2);
  });

  it.each([403, 409, 500])(
    'restart 返回 %i：提示"restart 失败：HTTP <状态>"，不重读 health，按钮不变只读',
    async (status) => {
      const server = installServer();
      mountPanel();
      await ready();
      server.control.intercept = on('POST', '/qq/restart', () =>
        json({ detail: 'nope' }, status),
      );
      userClick(rowButton('qq', '重启'));
      await vi.waitFor(() =>
        expect(panelMessages()).toEqual([
          { kind: 'err', text: `restart 失败：HTTP ${status}` },
        ]),
      );
      await settle();
      expect(server.state.restarts).toEqual([]);
      expect(server.of('GET', '/qq/health')).toHaveLength(1);
      expect(rowButton('qq', '重启').disabled).toBe(false);
    },
  );

  it('restart 网络错误：提示错误消息原文；非 Error 抛出提示"restart 失败"', async () => {
    const server = installServer();
    mountPanel();
    await ready();
    server.control.intercept = on('POST', '/qq/restart', () => {
      throw new TypeError('Failed to fetch');
    });
    userClick(rowButton('qq', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'err', text: 'Failed to fetch' },
      ]),
    );

    server.control.intercept = on('POST', '/qq/restart', () => {
      // oxlint-disable-next-line no-throw-literal -- 覆盖原版 `err instanceof Error` 的 else 分支
      throw 'boom';
    });
    userClick(rowButton('qq', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([{ kind: 'err', text: 'restart 失败' }]),
    );
  });

  it('保存提示与重启提示并存（保存在前）；展开任一行同时清掉两条', async () => {
    const server = await editAppId('999');
    await save('qq');
    await expectSaved();
    userClick(rowButton('matrix', '重启'));
    await vi.waitFor(() =>
      expect(panelMessages()).toEqual([
        { kind: 'ok', text: SAVED_OK },
        { kind: 'ok', text: '已重启频道（restarted）' },
      ]),
    );
    expect(server.state.restarts).toEqual(['matrix']);

    await open('matrix');
    expect(panelMessages()).toEqual([]);
  });
});

const STATUS_URL = `${BASE}/dingtalk/qrcode/status?token=tok%2F1%20%26x`;
const SCANNED = { client_id: 'scan-id', client_secret: 'scan-secret' };

// 只接管 setInterval：轮询由用例推进，其余异步（延迟加载、请求链）走真实时钟。
// 接管后不用 vi.waitFor（它会顺带推进被接管的定时器），统一 settle()。
async function startQr(options: ServerOptions = {}): Promise<Server> {
  const server = installServer(options);
  mountPanel();
  await ready();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  userClick(rowButton('dingtalk', '扫码'));
  await settle();
  return server;
}

async function advance(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await settle();
}

function statusCalls(server: Server): Recorded[] {
  return server.calls.filter((call) => call.path.endsWith('/qrcode/status'));
}

function qrBlock(channel: string) {
  const img = row(channel).querySelector('img');
  if (!img) return null;
  return {
    alt: img.getAttribute('alt'),
    canWriteBack: hasRowButton(channel, '回写凭证'),
    src: img.getAttribute('src'),
    status: textOf(img.nextElementSibling),
  };
}

function allRowErrors() {
  return rows().map((item) =>
    [...item.children]
      .filter((el) => el.tagName === 'P')
      .map((el) => messageOf(el)),
  );
}

describe('WorkerChannelsPanel 扫码登录与凭证回写', { timeout: 20_000 }, () => {
  it('取二维码 → 每 2000ms 轮询一次（token 转义）→ success 停止轮询 → 回写 PUT 合并凭证并生效', async () => {
    const server = await startQr({
      qrScript: [
        { status: 'waiting' },
        { status: 'waiting' },
        { status: 'success', credentials: SCANNED },
      ],
    });
    expect(server.calls.at(-1)).toMatchObject({
      url: `${BASE}/dingtalk/qrcode`,
      init: NO_STORE,
    });
    expect(qrBlock('dingtalk')).toEqual({
      alt: '扫码登录 dingtalk',
      canWriteBack: false,
      src: 'data:image/png;base64,PNG-dingtalk',
      status: '等待扫码…',
    });
    expect(qrBlock('qq')).toBeNull();
    expect(isOpen('dingtalk')).toBe(false);

    await advance(1999);
    expect(statusCalls(server)).toHaveLength(0);
    await advance(1);
    expect(statusCalls(server).map((call) => [call.url, call.init])).toEqual([
      [STATUS_URL, NO_STORE],
    ]);
    expect(qrBlock('dingtalk')?.status).toBe('等待扫码…');
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(2);
    expect(qrBlock('dingtalk')?.canWriteBack).toBe(false);
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(3);
    expect(qrBlock('dingtalk')).toMatchObject({
      canWriteBack: true,
      status: '扫码成功，可回写凭证。',
    });
    await advance(6000);
    expect(statusCalls(server)).toHaveLength(3);
    expect(server.writes()).toHaveLength(0);

    const before = server.calls.length;
    userClick(rowButton('dingtalk', '回写凭证'));
    await settle();
    const merged = { enabled: false, ...SCANNED };
    expect(
      server.calls.slice(before).map((call) => [call.url, call.init]),
    ).toEqual([[`${BASE}/dingtalk`, putInit(merged)]]);
    expect(server.state.channels.dingtalk).toEqual(merged);
    expect(panelMessages()).toEqual([
      { kind: 'ok', text: '扫码凭证已回写并热加载' },
    ]);
    expect(qrBlock('dingtalk')).toBeNull();
    expect(allRowErrors().flat()).toEqual([]);

    await open('dingtalk');
    expect(field('dingtalk', 'client_id').value).toBe('scan-id');
    expect(field('dingtalk', 'client_secret').value).toBe('scan-secret');

    vi.useRealTimers();
    cleanup();
    mountPanel();
    await ready();
    await open('dingtalk');
    expect(field('dingtalk', 'client_id').value).toBe('scan-id');
  });

  it.each([
    ['fail', '扫码失败，请重试。'],
    ['expired', '二维码已过期，请重新获取。'],
  ])('轮询到 %s：显示"%s"、停止轮询、没有回写按钮', async (status, text) => {
    const server = await startQr({ qrScript: [{ status }] });
    await advance(2000);
    expect(qrBlock('dingtalk')).toMatchObject({
      canWriteBack: false,
      status: text,
    });
    await advance(6000);
    expect(statusCalls(server)).toHaveLength(1);
    expect(server.writes()).toHaveLength(0);
  });

  it('单次轮询非 2xx 或网络失败都忽略，继续轮询直到拿到结果', async () => {
    const server = await startQr({
      qrScript: [{ status: 'success', credentials: SCANNED }],
    });
    let polls = 0;
    server.control.intercept = (call) => {
      if (!call.path.endsWith('/qrcode/status')) return undefined;
      polls += 1;
      if (polls === 1) return json({ detail: 'boom' }, 500);
      if (polls === 2) throw new TypeError('Failed to fetch');
      return undefined;
    };
    await advance(2000);
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(2);
    expect(qrBlock('dingtalk')?.status).toBe('等待扫码…');
    expect(allRowErrors().flat()).toEqual([]);
    await advance(2000);
    expect(qrBlock('dingtalk')?.status).toBe('扫码成功，可回写凭证。');
    await advance(4000);
    expect(statusCalls(server)).toHaveLength(3);
  });

  it('轮询中再点"扫码"：旧轮询停掉、重新取码，之后每 2000ms 仍只有一次轮询', async () => {
    const server = await startQr({ qrScript: [{ status: 'waiting' }] });
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(1);

    userClick(rowButton('dingtalk', '扫码'));
    await settle();
    expect(server.of('GET', '/dingtalk/qrcode')).toHaveLength(2);
    await advance(1999);
    expect(statusCalls(server)).toHaveLength(1);
    await advance(1);
    expect(statusCalls(server)).toHaveLength(2);
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(3);
  });

  it('卸载时清掉轮询定时器', async () => {
    const server = await startQr({ qrScript: [{ status: 'waiting' }] });
    await advance(2000);
    expect(statusCalls(server)).toHaveLength(1);
    cleanup();
    await advance(10_000);
    expect(statusCalls(server)).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [404, '该频道不支持二维码登录（或 qwenpaw 版本无此路由）'],
    [403, '二维码获取失败：HTTP 403'],
    [500, '二维码获取失败：HTTP 500'],
  ])(
    '取二维码返回 %i：每一行下方都显示"%s"（同原版），不开始轮询；再次取码成功后提示清掉',
    async (status, text) => {
      const server = installServer();
      server.control.intercept = on('GET', '/dingtalk/qrcode', () =>
        json({ detail: 'nope' }, status),
      );
      mountPanel();
      await ready();
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      userClick(rowButton('dingtalk', '扫码'));
      await settle();

      expect(allRowErrors()).toEqual(rows().map(() => [{ kind: 'err', text }]));
      expect(rows()).toHaveLength(4);
      expect(qrBlock('dingtalk')).toBeNull();
      expect(vi.getTimerCount()).toBe(0);
      expect(panelMessages()).toEqual([]);

      server.control.intercept = null;
      userClick(rowButton('dingtalk', '扫码'));
      await settle();
      expect(allRowErrors().flat()).toEqual([]);
      expect(qrBlock('dingtalk')?.status).toBe('等待扫码…');
    },
  );

  it('取二维码网络错误：显示错误消息原文；非 Error 抛出显示"二维码获取失败"', async () => {
    const server = installServer();
    server.control.intercept = on('GET', '/qq/qrcode', () => {
      throw new TypeError('Failed to fetch');
    });
    mountPanel();
    await ready();
    userClick(rowButton('qq', '扫码'));
    await vi.waitFor(() =>
      expect(rowErrors('qq')).toEqual([
        { kind: 'err', text: 'Failed to fetch' },
      ]),
    );

    server.control.intercept = on('GET', '/qq/qrcode', () => {
      // oxlint-disable-next-line no-throw-literal -- 覆盖原版 `err instanceof Error` 的 else 分支
      throw 'boom';
    });
    userClick(rowButton('qq', '扫码'));
    await vi.waitFor(() =>
      expect(rowErrors('qq')).toEqual([
        { kind: 'err', text: '二维码获取失败' },
      ]),
    );
  });

  it.each([403, 409, 500])(
    '回写 PUT 返回 %i：提示"凭证回写失败：HTTP <状态>"，二维码与回写按钮保留、配置不变；重试成功后生效（失败提示不清，同原版）',
    async (status) => {
      const server = await startQr({
        qrScript: [{ status: 'success', credentials: SCANNED }],
      });
      await advance(2000);
      server.control.intercept = on('PUT', '/dingtalk', () =>
        json({ detail: 'forbidden' }, status),
      );
      userClick(rowButton('dingtalk', '回写凭证'));
      await settle();

      const text = `凭证回写失败：HTTP ${status}`;
      expect(rowErrors('dingtalk')).toEqual([{ kind: 'err', text }]);
      expect(qrBlock('dingtalk')).toMatchObject({
        canWriteBack: true,
        status: '扫码成功，可回写凭证。',
      });
      expect(panelMessages()).toEqual([]);
      expect(server.state.channels.dingtalk?.client_id).toBe('cid1');

      server.control.intercept = null;
      userClick(rowButton('dingtalk', '回写凭证'));
      await settle();
      expect(server.of('PUT', '/dingtalk')).toHaveLength(2);
      expect(server.state.channels.dingtalk).toEqual({
        enabled: false,
        ...SCANNED,
      });
      expect(panelMessages()).toEqual([
        { kind: 'ok', text: '扫码凭证已回写并热加载' },
      ]);
      expect(qrBlock('dingtalk')).toBeNull();
      expect(rowErrors('dingtalk')).toEqual([{ kind: 'err', text }]);
    },
  );

  it('回写 PUT 网络错误：显示错误消息原文；非 Error 抛出显示"凭证回写失败"；配置不变', async () => {
    const server = await startQr({
      qrScript: [{ status: 'success', credentials: SCANNED }],
    });
    await advance(2000);
    server.control.intercept = on('PUT', '/dingtalk', () => {
      throw new TypeError('Failed to fetch');
    });
    userClick(rowButton('dingtalk', '回写凭证'));
    await settle();
    expect(rowErrors('dingtalk')).toEqual([
      { kind: 'err', text: 'Failed to fetch' },
    ]);

    server.control.intercept = on('PUT', '/dingtalk', () => {
      // oxlint-disable-next-line no-throw-literal -- 覆盖原版 `err instanceof Error` 的 else 分支
      throw 'boom';
    });
    userClick(rowButton('dingtalk', '回写凭证'));
    await settle();
    expect(rowErrors('dingtalk')).toEqual([
      { kind: 'err', text: '凭证回写失败' },
    ]);
    expect(qrBlock('dingtalk')?.canWriteBack).toBe(true);
    expect(server.state.channels.dingtalk?.client_id).toBe('cid1');
  });

  it('回写时编辑区开着：草稿不跟着刷新（同原版），关掉再打开才是回写后的值', async () => {
    const server = installServer({
      qrScript: [{ status: 'success', credentials: SCANNED }],
    });
    mountPanel();
    await ready();
    await open('dingtalk');
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    userClick(rowButton('dingtalk', '扫码'));
    await settle();
    await advance(2000);
    userClick(rowButton('dingtalk', '回写凭证'));
    await settle();

    expect(server.state.channels.dingtalk?.client_id).toBe('scan-id');
    expect(isOpen('dingtalk')).toBe(true);
    expect(field('dingtalk', 'client_id').value).toBe('cid1');

    userClick(toggle('dingtalk'));
    await settle();
    userClick(toggle('dingtalk'));
    await settle();
    expect(field('dingtalk', 'client_id').value).toBe('scan-id');
  });
});
