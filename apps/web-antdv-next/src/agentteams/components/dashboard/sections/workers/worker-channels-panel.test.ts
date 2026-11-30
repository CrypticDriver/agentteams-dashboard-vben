import {
  cleanup,
  mountBody,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerChannelsPanel from './worker-channels-panel.vue';

const SCHEMAS = {
  qq: {
    label: 'QQ',
    description: '',
    plugin_id: 'qq',
    config_fields: [
      { name: 'enabled', label: '启用', type: 'switch' },
      { name: 'app_id', label: 'App ID', type: 'text', required: true },
      { name: 'client_secret', label: 'Client Secret', type: 'password' },
    ],
  },
  matrix: {
    label: 'Matrix',
    description: '',
    plugin_id: 'matrix',
    config_fields: [{ name: 'enabled', label: '启用', type: 'switch' }],
  },
};

const CHANNELS = {
  qq: { enabled: true, app_id: '123', client_secret: 's3cret' },
  matrix: { enabled: false },
};

interface RouteMock {
  body?: unknown;
  headers?: Record<string, string>;
  method: string;
  re: RegExp;
  status?: number;
}
interface Call {
  body?: string;
  method: string;
  url: string;
}
let routes: RouteMock[] = [];
let calls: Call[] = [];

function mockRoutes(list: RouteMock[]) {
  routes = list;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body });
      const hit = routes.find((r) => r.re.test(url) && r.method === method);
      const status = hit?.status ?? (hit ? 200 : 404);
      const payload = hit?.body ?? { detail: 'not found' };
      return {
        ok: status < 400,
        status,
        headers: new Headers(hit?.headers ?? {}),
        json: async () => payload,
      } as unknown as Response;
    }),
  );
}

const ALL_GOOD: RouteMock[] = [
  { method: 'GET', re: /\/channels$/, body: CHANNELS },
  { method: 'GET', re: /\/channels\/types$/, body: ['qq', 'matrix'] },
  { method: 'GET', re: /\/channels\/schemas$/, body: SCHEMAS },
  {
    method: 'GET',
    re: /\/channels\/qq\/health$/,
    body: { channel: 'qq', status: 'healthy', detail: '' },
  },
];

// builtin 频道（/schemas 无 config_fields → 走模板表）
const DINGTALK_CHANNEL = {
  dingtalk: {
    enabled: false,
    client_id: 'cid1',
    client_secret: 'cs',
    isBuiltin: true,
  },
};
const DINGTALK_ROUTES: RouteMock[] = [
  { method: 'GET', re: /\/channels$/, body: DINGTALK_CHANNEL },
  { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
  { method: 'GET', re: /\/channels\/schemas$/, body: {} },
];

// ── testing-library 查询的等价实现（语义不放宽：getBy* 要求恰好一个命中） ──
const LABELABLE = new Set([
  'BUTTON',
  'INPUT',
  'METER',
  'OUTPUT',
  'PROGRESS',
  'SELECT',
  'TEXTAREA',
]);

function normalize(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function matches(text: string, matcher: RegExp | string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function single<T>(found: T[], what: string): T {
  const [first] = found;
  if (first === undefined) throw new Error(`找不到：${what}`);
  if (found.length > 1) throw new Error(`命中多个（${found.length}）：${what}`);
  return first;
}

function queryAllByText(matcher: RegExp | string): HTMLElement[] {
  return queryAll('body *').filter((el) => {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return false;
    const text = ownText(el);
    return text !== '' && matches(text, matcher);
  });
}

function getByText(matcher: RegExp | string): HTMLElement {
  return single(queryAllByText(matcher), `文本 ${matcher}`);
}

function findByText(
  matcher: RegExp | string,
  timeout = 1000,
): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher), { timeout });
}

function getAllByButtonName(name: RegExp): HTMLButtonElement[] {
  const found = queryAll<HTMLButtonElement>('button').filter((el) =>
    name.test(normalize(el.textContent ?? '')),
  );
  if (found.length === 0) throw new Error(`找不到按钮：${name}`);
  return found;
}

function getButton(name: RegExp): HTMLButtonElement {
  return single(getAllByButtonName(name), `按钮 ${name}`);
}

function getByDisplayValue(value: string): HTMLElement {
  const found = queryAll<
    HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
  >('input,select,textarea').filter((el) => {
    if (el instanceof HTMLSelectElement) {
      return [...el.selectedOptions].some(
        (option) => normalize(option.textContent ?? '') === value,
      );
    }
    return el.value === value;
  });
  return single(found, `显示值 ${value}`);
}

function labelText(node: Node): string {
  if (node instanceof Element && LABELABLE.has(node.tagName)) return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return [...node.childNodes].map((child) => labelText(child)).join('');
}

function getByLabelText(name: string): HTMLElement {
  const found = queryAll<HTMLLabelElement>('label')
    .filter((label) => normalize(labelText(label)) === name)
    .map((label) =>
      label.querySelector<HTMLElement>(
        'button,input,meter,output,progress,select,textarea',
      ),
    )
    .filter((el): el is HTMLElement => el !== null);
  return single(found, `标签 ${name}`);
}

function at<T>(list: T[], index: number): T {
  const item = list[index];
  if (item === undefined) throw new Error(`下标越界：${index}`);
  return item;
}

function putBody(call: Call | undefined): unknown {
  if (!call?.body) throw new Error('缺少 PUT 请求体');
  return JSON.parse(call.body);
}

function mountPanel() {
  return mountBody(WorkerChannelsPanel, { workerName: 'w1' });
}

const openDingtalkEdit = async () => {
  await findByText('频道接入（#1219）');
  userClick(getButton(/dingtalk/));
};

describe('B4 WorkerChannelsPanel（#1219/#1269 十端点消费，合并版契约）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('① 404（版本门）→ 占位横幅（双源措辞）', async () => {
    mockRoutes([]);
    mountPanel();
    expect(await findByText(/当前 Controller 未提供频道端点/)).not.toBeNull();
    expect(document.body.contains(getByText(/QwenPaw 版本过旧/))).toBe(true);
  });

  it('② 200 → 列表渲染（类型顺序 + schema 标签 + health 点）', async () => {
    mockRoutes(ALL_GOOD);
    mountPanel();
    expect(await findByText('频道接入（#1219）')).not.toBeNull();
    expect(document.body.contains(getByText('QQ'))).toBe(true);
    expect(document.body.contains(getByText('Matrix'))).toBe(true);
    expect(document.body.contains(getByText('未启用'))).toBe(true); // matrix.enabled=false
    await vi.waitFor(() =>
      expect(document.querySelector('[title="健康检查中…"]')).toBeNull(),
    );
  });

  it('③ 编辑保存 → PUT body=完整配置（含未改字段）+ 读回验证 + MinIO 头展示', async () => {
    mockRoutes([
      ...ALL_GOOD,
      {
        method: 'PUT',
        re: /\/channels\/qq$/,
        body: { enabled: true, app_id: '999', client_secret: 's3cret' },
        headers: { 'x-agentteams-minio-persisted': 'true' },
      },
      {
        method: 'GET',
        re: /\/channels\/qq$/,
        body: { enabled: true, app_id: '999', client_secret: 's3cret' },
      },
    ]);
    mountPanel();
    await findByText('频道接入（#1219）');
    userClick(getByText('QQ'));
    await vi.waitFor(() => getByDisplayValue('123'));
    typeInto(getByDisplayValue('123') as HTMLInputElement, '999');
    userClick(getButton(/保存/));
    await vi.waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(putBody(put)).toEqual({
        enabled: true,
        app_id: '999',
        client_secret: 's3cret',
      });
    });
    expect(await findByText(/读回验证通过/)).not.toBeNull();
    expect(document.body.contains(getByText(/MinIO 基线已收敛/))).toBe(true);
  });

  it('④ 读回不一致 → 提示手动核对', async () => {
    mockRoutes([
      ...ALL_GOOD,
      {
        method: 'PUT',
        re: /\/channels\/qq$/,
        body: {},
        headers: { 'x-agentteams-minio-persisted': 'false' },
      },
      {
        method: 'GET',
        re: /\/channels\/qq$/,
        body: { enabled: true, app_id: 'DIFF', client_secret: 's3cret' },
      },
    ]);
    mountPanel();
    await findByText('频道接入（#1219）');
    userClick(getByText('QQ'));
    await vi.waitFor(() => getByDisplayValue('123'));
    typeInto(getByDisplayValue('123') as HTMLInputElement, '999');
    userClick(getButton(/保存/));
    expect(await findByText(/读回不一致（app_id）/)).not.toBeNull();
  });

  it('⑤ restart → POST /qq/restart + 成功提示', async () => {
    mockRoutes([
      ...ALL_GOOD,
      {
        method: 'POST',
        re: /\/channels\/qq\/restart$/,
        body: { channel: 'qq', status: 'restarted', detail: '' },
      },
    ]);
    mountPanel();
    await findByText('频道接入（#1219）');
    // types=['qq','matrix'] 两行都有「重启」——取第一行（qq 在 types 序首）
    userClick(at(getAllByButtonName(/重启/), 0));
    await vi.waitFor(() => {
      const post = calls.find((c) => c.method === 'POST');
      expect(post).toBeTruthy();
      expect(post?.url).toMatch(/\/channels\/qq\/restart$/);
    });
    expect(await findByText(/已重启频道/)).not.toBeNull();
  });

  it('⑥ 二维码流：img base64 渲染 + 轮询 success → 凭证回写 PUT', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let statusCall = 0;
    const qrRoutes: RouteMock[] = [
      ...ALL_GOOD,
      {
        method: 'GET',
        re: /\/channels\/qq\/qrcode$/,
        body: { qrcode_img: 'BASE64PNG', poll_token: 'tok1' },
      },
      { method: 'GET', re: /\/channels\/qq\/qrcode\/status$/, body: {} },
      { method: 'PUT', re: /\/channels\/qq$/, body: {} },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const method = (init?.method ?? 'GET').toUpperCase();
        const body = typeof init?.body === 'string' ? init.body : undefined;
        calls.push({ url, method, body });
        const hit = qrRoutes.find((r) => r.re.test(url) && r.method === method);
        if (url.includes('/qrcode/status')) {
          statusCall += 1;
          const payload =
            statusCall < 2
              ? { status: 'waiting', credentials: {} }
              : { status: 'success', credentials: { app_id: 'newid' } };
          return {
            ok: true,
            status: 200,
            headers: new Headers(),
            json: async () => payload,
          } as unknown as Response;
        }
        const status = hit?.status ?? (hit ? 200 : 404);
        return {
          ok: status < 400,
          status,
          headers: new Headers(hit?.headers ?? {}),
          json: async () => hit?.body ?? { detail: 'not found' },
        } as unknown as Response;
      }),
    );
    mountPanel();
    await vi.advanceTimersByTimeAsync(10); // 触发初始 load
    await findByText('频道接入（#1219）');
    userClick(at(getAllByButtonName(/扫码/), 0));
    const img = await vi.waitFor(
      () =>
        single(
          queryAll<HTMLImageElement>('img[alt="扫码登录 qq"]'),
          'alt 扫码登录 qq',
        ),
      { timeout: 3000 },
    );
    expect(img.src).toContain('data:image/png;base64,BASE64PNG');
    await vi.advanceTimersByTimeAsync(2000); // poll 1 → waiting
    await vi.advanceTimersByTimeAsync(2000); // poll 2 → success
    await findByText('扫码成功，可回写凭证。', 3000);
    userClick(getButton(/回写凭证/));
    await vi.waitFor(() => {
      const puts = calls.filter((c) => c.method === 'PUT');
      expect(puts.length).toBeGreaterThan(0);
      expect(putBody(puts.at(-1))).toEqual({
        enabled: true,
        app_id: 'newid',
        client_secret: 's3cret',
      });
    });
  });

  it('⑦ builtin 模板表单（/schemas 无该频道）：类型化字段 + secret 密码框 + policy 下拉', async () => {
    mockRoutes(DINGTALK_ROUTES);
    mountPanel();
    await openDingtalkEdit();
    // 模板字段：identity 值回填
    await vi.waitFor(() => getByDisplayValue('cid1'));
    expect(document.body.contains(getByDisplayValue('cid1'))).toBe(true);
    const pwd = document.querySelector<HTMLInputElement>(
      'input[type="password"]',
    );
    expect(pwd).not.toBeNull();
    expect(pwd?.value).toBe('cs');
    // access 块：dm_policy select（options open/allowlist）
    const selects = queryAll('select');
    expect(selects.length).toBeGreaterThanOrEqual(2);
    // 基础块字段在位（enabled 在前，display 块在后）
    expect(document.body.contains(getByLabelText('enabled'))).toBe(true);
    expect(document.body.contains(getByLabelText('show_thinking'))).toBe(true);
  });

  it('⑧ 保存 → PUT body 剥离 isBuiltin（disabled 频道跳过预检直接 PUT）', async () => {
    mockRoutes([
      ...DINGTALK_ROUTES,
      {
        method: 'PUT',
        re: /\/channels\/dingtalk$/,
        body: { enabled: false, client_id: 'cid1', client_secret: 'cs' },
      },
      {
        method: 'GET',
        re: /\/channels\/dingtalk$/,
        body: { enabled: false, client_id: 'cid1', client_secret: 'cs' },
      },
    ]);
    mountPanel();
    await openDingtalkEdit();
    userClick(await vi.waitFor(() => getButton(/保存/)));
    await vi.waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      const body = putBody(put);
      expect(body).toEqual({
        enabled: false,
        client_id: 'cid1',
        client_secret: 'cs',
      });
      expect(body).not.toHaveProperty('isBuiltin');
    });
    expect(await findByText(/已保存/)).not.toBeNull();
    // enabled=false → 不发 conflict-check
    expect(calls.some((c) => c.url.includes('/conflict-check'))).toBe(false);
  });

  it('⑨ conflict-check 命中 → 冲突确认 UI 阻断保存，「仍要保存」才发 PUT', async () => {
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: { dingtalk: { enabled: true, client_id: 'cid1' } },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
      {
        method: 'GET',
        re: /\/channels\/dingtalk\/health$/,
        body: { channel: 'dingtalk', status: 'healthy', detail: '' },
      },
      {
        method: 'POST',
        re: /\/channels\/dingtalk\/conflict-check$/,
        body: {
          conflict: true,
          agents: [{ agent_id: 'a1', agent_name: 'Alpha' }],
        },
      },
      {
        method: 'PUT',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
      {
        method: 'GET',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
    ]);
    mountPanel();
    await openDingtalkEdit();
    userClick(await vi.waitFor(() => getButton(/保存/)));
    expect(await findByText(/Bot 冲突/)).not.toBeNull();
    expect(document.body.contains(getByText(/Alpha \(a1\)/))).toBe(true);
    // 冲突未确认前 PUT 未发
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    userClick(getButton(/仍要保存/));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT')).toBe(true),
    );
    expect(await findByText(/已保存/)).not.toBeNull();
  });

  it('⑩ conflict-check 无冲突 → 直接保存', async () => {
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: { dingtalk: { enabled: true, client_id: 'cid1' } },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
      {
        method: 'POST',
        re: /\/channels\/dingtalk\/conflict-check$/,
        body: { conflict: false, agents: [] },
      },
      {
        method: 'PUT',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
      {
        method: 'GET',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
    ]);
    mountPanel();
    await openDingtalkEdit();
    userClick(await vi.waitFor(() => getButton(/保存/)));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT')).toBe(true),
    );
    expect(await findByText(/已保存/)).not.toBeNull();
    expect(queryAllByText(/Bot 冲突/)).toHaveLength(0);
  });

  it('⑪ conflict-check 404（2.0.x 版本门）→ warn 继续保存不阻塞', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: { dingtalk: { enabled: true, client_id: 'cid1' } },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
      {
        method: 'PUT',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
      {
        method: 'GET',
        re: /\/channels\/dingtalk$/,
        body: { enabled: true, client_id: 'cid1' },
      },
    ]);
    mountPanel();
    await openDingtalkEdit();
    userClick(await vi.waitFor(() => getButton(/保存/)));
    await vi.waitFor(() =>
      expect(calls.some((c) => c.method === 'PUT')).toBe(true),
    );
    expect(await findByText(/已保存/)).not.toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('⑫ console 频道保存强制 enabled=true（mirror keepConsoleEnabled）', async () => {
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: { console: { enabled: false, isBuiltin: true } },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['console'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
      {
        method: 'POST',
        re: /\/channels\/console\/conflict-check$/,
        body: { conflict: false, agents: [] },
      },
      {
        method: 'PUT',
        re: /\/channels\/console$/,
        body: { enabled: true },
      },
      {
        method: 'GET',
        re: /\/channels\/console$/,
        body: { enabled: true },
      },
    ]);
    mountPanel();
    await findByText('频道接入（#1219）');
    userClick(getButton(/console/));
    userClick(await vi.waitFor(() => getButton(/保存/)));
    await vi.waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(putBody(put)).toEqual({ enabled: true });
    });
    // 预检以强制后的 enabled=true 发出
    const preflight = calls.find((c) => c.url.includes('/conflict-check'));
    expect(preflight).toBeTruthy();
    expect(putBody(preflight)).toEqual({ enabled: true });
  });

  it('⑬ allow_from list 字段：逗号分隔渲染 + 保存回 list', async () => {
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: { dingtalk: { enabled: false, allow_from: ['a', 'b'] } },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
      {
        method: 'PUT',
        re: /\/channels\/dingtalk$/,
        body: { enabled: false, allow_from: ['c', 'd'] },
      },
      {
        method: 'GET',
        re: /\/channels\/dingtalk$/,
        body: { enabled: false, allow_from: ['c', 'd'] },
      },
    ]);
    mountPanel();
    await openDingtalkEdit();
    const listInput = (await vi.waitFor(() =>
      getByDisplayValue('a, b'),
    )) as HTMLInputElement;
    typeInto(listInput, 'c, d');
    userClick(getButton(/保存/));
    await vi.waitFor(() => {
      const put = calls.find((c) => c.method === 'PUT');
      expect(put).toBeTruthy();
      expect(putBody(put)).toEqual({
        enabled: false,
        allow_from: ['c', 'd'],
      });
    });
  });

  it('⑭ 未知字段类型推断（future key：bool→switch / array→list / secret 名→password）', async () => {
    mockRoutes([
      {
        method: 'GET',
        re: /\/channels$/,
        body: {
          dingtalk: {
            enabled: false,
            future_flag: true,
            future_list: ['x'],
            future_secret_token: 'zzz',
          },
        },
      },
      { method: 'GET', re: /\/channels\/types$/, body: ['dingtalk'] },
      { method: 'GET', re: /\/channels\/schemas$/, body: {} },
    ]);
    mountPanel();
    await openDingtalkEdit();
    await vi.waitFor(() => getByLabelText('future_flag'));
    expect(getByLabelText('future_flag')).not.toBeNull();
    expect((getByLabelText('future_flag') as HTMLInputElement).type).toBe(
      'checkbox',
    );
    expect(document.body.contains(getByDisplayValue('x'))).toBe(true);
    const pwds = queryAll<HTMLInputElement>('input[type="password"]');
    expect(pwds.some((i) => i.value === 'zzz')).toBe(true);
  });

  it('⑮ 扫码按钮门控（仅 QRCODE_AUTH_HANDLERS 五频道：qq 有 / matrix 无）', async () => {
    mockRoutes(ALL_GOOD);
    mountPanel();
    await findByText('频道接入（#1219）');
    // types=['qq','matrix']：只有 qq（∈ 五频道）行渲染「扫码」，「重启」两行都有
    expect(getAllByButtonName(/扫码/)).toHaveLength(1);
    expect(getAllByButtonName(/重启/)).toHaveLength(2);
  });
});
