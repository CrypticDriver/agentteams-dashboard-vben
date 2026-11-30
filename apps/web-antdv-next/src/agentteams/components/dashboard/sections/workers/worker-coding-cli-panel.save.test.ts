import type { SettingsObject } from '@/lib/coding-cli-presets';

import type { VueWrapper } from '@vue/test-utils';

import { nextTick } from 'vue';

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
import { CODING_CLI_PRESETS, localizedText } from '@/lib/coding-cli-presets';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  assignPath,
  buildSettingsDiff,
  collectRedacted,
  getModelName,
  getVoiceModel,
  hasRedactedPlaceholder,
  httpDetail,
  mergePatch,
  normalizeProbe,
  previewJson,
  unwrapSettings,
} from './worker-coding-cli-panel';
import WorkerCodingCliPanel from './worker-coding-cli-panel.vue';

const api = vi.hoisted(() => ({
  getMillforgeIndex: vi.fn(),
  getWorkerPlugins: vi.fn(),
  installWorkerPlugin: vi.fn(),
}));
const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock('@/lib/agentteams-api', () => ({ agentteamsApi: api }));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

const BASE = '/api/agentteams/workers/w1/coding-cli';
const READ_ONLY = '当前角色仅可查看，不能修改编码 CLI';

interface Call {
  body?: string;
  cache?: string;
  headers?: unknown;
  method: string;
  url: string;
}

interface ProbeRow {
  auth?: boolean;
  installed: boolean;
  version?: string;
}

type Responder = (call: Call) => Promise<Response> | Response;

interface Intercept {
  method: string;
  respond: Responder;
  suffix: string;
}

interface Task {
  action: string;
  cli: string;
  script: Record<string, unknown>[];
  version?: string;
}

interface Server {
  calls: Call[];
  files: Record<string, Record<string, unknown>>;
  intercepts: Intercept[];
  probe: Record<string, ProbeRow>;
  script: Record<string, unknown>[];
  secretPaths: string[];
  tasks: Record<string, Task>;
}

let server: Server;

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function redact(
  value: Record<string, unknown>,
  path: string[] = [],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    const next = [...path, key];
    if (server.secretPaths.includes(next.join('.'))) {
      out[key] = { redacted: true, has_value: Boolean(item) };
    } else if (isObject(item)) {
      out[key] = redact(item, next);
    } else {
      out[key] = item;
    }
  }
  return out;
}

function deepMerge(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
): void {
  for (const [key, item] of Object.entries(patch)) {
    if (item === '***') continue;
    const current = target[key];
    if (isObject(item) && isObject(current)) deepMerge(current, item);
    else target[key] = item;
  }
}

function installServer(patch: Partial<Server> = {}): void {
  server = {
    calls: [],
    files: {
      'qwen-code': { model: { name: 'qwen3-coder' }, api_key: 'sk-old' },
      qoder: { model: { name: 'qoder-model' } },
    },
    intercepts: [],
    probe: {
      'qwen-code': { installed: true, version: '0.25.0', auth: true },
      opencode: { installed: false },
      qoder: { installed: true, version: '1.2.3' },
    },
    script: [{ state: 'done', exit_code: 0 }],
    secretPaths: ['api_key', 'security.auth.apiKey'],
    tasks: {},
    ...patch,
  };
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        url: String(input),
        method: (init?.method ?? 'GET').toUpperCase(),
        body: typeof init?.body === 'string' ? init.body : undefined,
        cache: init?.cache,
        headers: init?.headers,
      };
      server.calls.push(call);
      const hit = server.intercepts.findIndex(
        (item) => item.method === call.method && call.url.endsWith(item.suffix),
      );
      if (hit !== -1) {
        const [found] = server.intercepts.splice(hit, 1);
        if (found) return found.respond(call);
      }
      return route(call);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
}

function route(call: Call): Response {
  const match = /^\/api\/agentteams\/workers\/[^/]+\/coding-cli(.*)$/.exec(
    call.url,
  );
  if (!match) return json({ error: 'not found' }, 404);
  const rest = match[1] ?? '';
  if (rest === '' && call.method === 'GET') {
    return json({
      clis: Object.entries(server.probe).map(([id, row]) => ({
        id,
        installed: row.installed,
        version: row.version,
        auth_configured: row.auth === true,
      })),
    });
  }
  const settings = /^\/([^/]+)\/settings$/.exec(rest);
  if (settings) {
    const cli = settings[1] ?? '';
    if (call.method === 'GET') {
      const file = server.files[cli];
      return json({
        cli,
        path: `/root/.${cli}/settings.json`,
        exists: file !== undefined,
        settings: redact(file ?? {}),
      });
    }
    if (call.method === 'PUT') {
      const file = server.files[cli] ?? {};
      deepMerge(file, JSON.parse(call.body ?? '{}') as Record<string, unknown>);
      server.files[cli] = file;
      return json({ ok: true });
    }
  }
  const install = /^\/([^/]+)\/install$/.exec(rest);
  if (install && call.method === 'POST') {
    const cli = install[1] ?? '';
    const body = JSON.parse(call.body ?? '{}') as {
      action: string;
      version?: string;
    };
    const id = `t${Object.keys(server.tasks).length + 1}`;
    server.tasks[id] = {
      cli,
      action: body.action,
      version: body.version,
      script: [...server.script],
    };
    return json({ task_id: id, state: 'running' }, 202);
  }
  const poll = /^\/([^/]+)\/install\/([^/]+)$/.exec(rest);
  if (poll && call.method === 'GET') {
    const task = server.tasks[poll[2] ?? ''];
    if (!task) return json({ error: 'no task' }, 404);
    const step = task.script.shift() ?? { state: 'running' };
    if (step.state === 'done' || step.status === 'done') {
      server.probe[task.cli] =
        task.action === 'install'
          ? {
              ...server.probe[task.cli],
              installed: true,
              version: task.version ?? '9.9.9',
            }
          : { ...server.probe[task.cli], installed: false, version: undefined };
    }
    return json({ task_id: poll[2], ...step });
  }
  return json({ error: 'not found' }, 404);
}

function intercept(method: string, suffix: string, respond: Responder): void {
  server.intercepts.push({ method, suffix, respond });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function callsOf(method: string, suffix: string): Call[] {
  return server.calls.filter(
    (call) => call.method === method && call.url.endsWith(suffix),
  );
}

function bodyOf(call: Call | undefined): unknown {
  if (!call) throw new Error('没有找到请求');
  return JSON.parse(String(call.body));
}

function render(props: Record<string, unknown> = {}): VueWrapper {
  return mountBody(WorkerCodingCliPanel, { workerName: 'w1', ...props });
}

type Matcher = RegExp | string;

function matches(text: string, matcher: Matcher): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function normalize(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const text = ownText(el);
    return text !== '' && matches(text, matcher);
  });
}

function hasText(matcher: Matcher): boolean {
  return allByText(matcher).length > 0;
}

async function findText(
  matcher: Matcher,
  timeout = 1000,
): Promise<HTMLElement> {
  return vi.waitFor(
    () => {
      const found = allByText(matcher);
      if (found.length !== 1) {
        throw new Error(`按文本 ${matcher} 命中 ${found.length} 个（应为 1）`);
      }
      return found[0] as HTMLElement;
    },
    { timeout },
  );
}

function queryButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (item) =>
      normalize(item.getAttribute('aria-label') ?? item.textContent) === name,
  );
}

function button(name: string): HTMLButtonElement {
  const found = queryButton(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function findButton(name: string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => button(name));
}

function labelled<T extends HTMLElement = HTMLInputElement>(
  matcher: Matcher,
): null | T {
  const byAria = queryAll<T>('[aria-label]').find((el) =>
    matches(normalize(el.getAttribute('aria-label')), matcher),
  );
  if (byAria) return byAria;
  for (const label of queryAll('label')) {
    if (!matches(normalize(label.textContent), matcher)) continue;
    const control = label.querySelector<T>('input, textarea, select');
    if (control) return control;
  }
  return null;
}

function field<T extends HTMLElement = HTMLInputElement>(matcher: Matcher): T {
  const found = labelled<T>(matcher);
  if (!found) throw new Error(`找不到标签：${matcher}`);
  return found;
}

async function findField<T extends HTMLElement = HTMLInputElement>(
  matcher: Matcher,
): Promise<T> {
  return vi.waitFor(() => field<T>(matcher));
}

function preview(): string {
  return field<HTMLElement>('当前配置只读预览').textContent ?? '';
}

function patchBox(): HTMLTextAreaElement {
  return field<HTMLTextAreaElement>(/可选 JSON 补丁/);
}

function versionInput(): HTMLInputElement {
  return must<HTMLInputElement>('input[placeholder="默认 latest"]');
}

function message(): null | { kind: string; text: string } {
  const el = queryAll('span.flex.items-center.gap-1.text-xs').find(
    (item) =>
      item.className.includes('text-emerald-600') ||
      item.className.includes('text-red-600'),
  );
  if (!el) return null;
  return {
    kind: el.className.includes('text-emerald-600') ? 'ok' : 'err',
    text: ownText(el),
  };
}

function throwNonError(): never {
  // oxlint-disable-next-line no-throw-literal -- 验证非 Error 的兜底文案
  throw 'weird';
}

async function findMessage(
  kind: string,
  text: string,
  timeout = 1000,
): Promise<void> {
  await vi.waitFor(() => expect(message()).toEqual({ kind, text }), {
    timeout,
  });
}

function row(label: string): HTMLElement {
  const found = button(`选择 ${label}`).closest<HTMLElement>('div.rounded-md');
  if (!found) throw new Error(`找不到行：${label}`);
  return found;
}

function badges(label: string): string[] {
  return [...row(label).querySelectorAll('[data-slot="badge"]')].map((item) =>
    normalize(item.textContent),
  );
}

async function openSettings(label = 'Qwen Code'): Promise<void> {
  userClick(await findButton(`编辑 ${label} 配置`));
  await findField('当前配置只读预览');
}

async function save(): Promise<void> {
  await nextTick();
  userClick(button('保存配置'));
  await nextTick();
}

const HARMONY = '鸿蒙 AI 开发';
const GENCODE = '通用 Coding（最小形态）';
const PRESET_NAMES = CODING_CLI_PRESETS.map((preset) =>
  localizedText(preset.name),
);

beforeEach(() => {
  vi.clearAllMocks();
  api.getMillforgeIndex.mockResolvedValue({
    schema: 1,
    channel: 'stable',
    modules: {
      'qwenpaw-qwencode-bridge': {
        kind: 'plugin',
        pluginId: 'qwen-code-bridge',
        latest: '0.3.0',
        versions: {
          '0.3.0': {
            artifacts: [
              { name: 'qwenpaw-qwencode-bridge-0.3.0.zip', sha256: 'sha' },
            ],
          },
        },
      },
    },
    source: 'github',
    repo: 'LUOSENGWA/Millforge',
    fetched_at: '2026-11-08T01:30:00Z',
  });
  api.getWorkerPlugins.mockResolvedValue([]);
  api.installWorkerPlugin.mockResolvedValue({ installed: true, loaded: true });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('worker-coding-cli-panel 纯函数', () => {
  it('httpDetail：503/502 固定文案，其余依次取 message、error、HTTP 状态码', () => {
    expect(httpDetail(503, { message: 'x' })).toBe(
      '当前部署模式不支持容器内安装与配置（embedded 才可执行）',
    );
    expect(httpDetail(502, { error: 'x' })).toBe(
      '无法在该 Worker 容器内执行管理命令',
    );
    expect(httpDetail(500, { message: 'm', error: 'e' })).toBe('m');
    expect(httpDetail(500, { message: '', error: 'e' })).toBe('e');
    expect(httpDetail(418, {})).toBe('HTTP 418');
    expect(httpDetail(500, null)).toBe('HTTP 500');
  });

  it('normalizeProbe：数组 / {clis} / {items} / 按键对象四种形态，白名单重排并补缺', () => {
    const expected = [
      {
        id: 'qwen-code',
        installed: true,
        version: '1.0.0',
        auth_configured: true,
      },
      {
        id: 'opencode',
        installed: false,
        version: undefined,
        auth_configured: false,
      },
      {
        id: 'qoder',
        installed: false,
        version: undefined,
        auth_configured: false,
      },
    ];
    const item = {
      id: 'qwen-code',
      installed: true,
      version: '1.0.0',
      auth_configured: true,
    };
    expect(normalizeProbe([item, { id: 'unknown', installed: true }])).toEqual(
      expected,
    );
    expect(normalizeProbe({ clis: [item] })).toEqual(expected);
    expect(
      normalizeProbe({
        items: [{ ...item, id: undefined, name: 'qwen-code' }],
      }),
    ).toEqual(expected);
    expect(
      normalizeProbe({
        'qwen-code': {
          installed: true,
          version: '1.0.0',
          auth: { configured: true },
        },
        note: 'ignored',
      }),
    ).toEqual(expected);
    expect(
      normalizeProbe({
        clis: [
          {
            id: 'qwen-code',
            installed: 'yes',
            version: 3,
            authConfigured: true,
          },
        ],
      })[0],
    ).toEqual({
      id: 'qwen-code',
      installed: false,
      version: undefined,
      auth_configured: true,
    });
    const empty = expected.map((entry) => ({
      ...entry,
      installed: false,
      version: undefined,
      auth_configured: false,
    }));
    expect(normalizeProbe(null)).toEqual(empty);
    expect(normalizeProbe('x')).toEqual(empty);
    expect(normalizeProbe([null, 1, {}])).toEqual(empty);
  });

  it('getModelName / getVoiceModel：字符串或 model.name，其余为空串', () => {
    expect(getModelName({ model: 'a' })).toBe('a');
    expect(getModelName({ model: { name: 'b' } })).toBe('b');
    expect(getModelName({ model: { name: 1 } })).toBe('');
    expect(getModelName({ model: ['x'] })).toBe('');
    expect(getModelName({ model: { redacted: true, has_value: true } })).toBe(
      '',
    );
    expect(getModelName({})).toBe('');
    expect(getVoiceModel({ voiceModel: 'v' })).toBe('v');
    expect(getVoiceModel({ voiceModel: 1 })).toBe('');
    expect(getVoiceModel({})).toBe('');
  });

  it('collectRedacted：只下钻普通对象，数组内的占位不算', () => {
    expect(
      collectRedacted({
        a: { redacted: true, has_value: true },
        b: { c: { redacted: true, has_value: false }, d: 1 },
        e: [{ redacted: true, has_value: true }],
        f: null,
      }),
    ).toEqual([
      { path: ['a'], has_value: true },
      { path: ['b', 'c'], has_value: false },
    ]);
  });

  it('assignPath / mergePatch：中间节点非对象时覆盖为对象；同键以补丁为准、对象深合并', () => {
    const target: SettingsObject = {
      a: 1,
      b: { redacted: true, has_value: true },
    };
    assignPath(target, ['a', 'x'], 'v');
    assignPath(target, ['b', 'y'], 'w');
    assignPath(target, ['c'], [1]);
    expect(target).toEqual({ a: { x: 'v' }, b: { y: 'w' }, c: [1] });

    const base: SettingsObject = {
      m: { name: 'a', keep: 1 },
      list: [1],
      s: 'x',
    };
    mergePatch(base, {
      m: { name: 'b' },
      list: [2],
      s: { deep: true },
      n: null,
    });
    expect(base).toEqual({
      m: { name: 'b', keep: 1 },
      list: [2],
      s: { deep: true },
      n: null,
    });
  });

  it('hasRedactedPlaceholder：对象与数组内任意层级的占位都算', () => {
    expect(
      hasRedactedPlaceholder({
        a: { b: [{ redacted: true, has_value: false }] },
      }),
    ).toBe(true);
    expect(hasRedactedPlaceholder({ a: { b: ['x', 1, null] } })).toBe(false);
    expect(hasRedactedPlaceholder('***')).toBe(false);
  });

  it('previewJson：占位显示为 *** 或 null，两空格缩进', () => {
    expect(
      previewJson({
        a: { redacted: true, has_value: true },
        b: { c: { redacted: true, has_value: false } },
      }),
    ).toBe('{\n  "a": "***",\n  "b": {\n    "c": null\n  }\n}');
    expect(previewJson({})).toBe('{}');
  });

  it('unwrapSettings：有 settings 取 settings，否则取整体；非对象一律空对象', () => {
    expect(unwrapSettings({ settings: { a: 1 }, path: '/x' })).toEqual({
      a: 1,
    });
    expect(unwrapSettings({ a: 1 })).toEqual({ a: 1 });
    expect(unwrapSettings({ settings: null })).toEqual({ settings: null });
    expect(unwrapSettings({ settings: [1] })).toEqual({});
    expect(unwrapSettings({ settings: 'x' })).toEqual({});
    expect(unwrapSettings([1])).toEqual({});
    expect(unwrapSettings(null)).toEqual({});
    expect(unwrapSettings('x')).toEqual({});
  });

  it('buildSettingsDiff：未改字段不带；密钥留空带 ***；语音只对 qwen-code 生效', () => {
    const settings: SettingsObject = {
      model: { name: 'm' },
      voiceModel: 'v',
      key: { redacted: true, has_value: true },
      empty: { redacted: true, has_value: false },
    };
    const draft = {
      cli: 'qwen-code' as const,
      jsonPatch: '',
      modelName: 'm',
      secrets: {},
      settings,
      voiceModel: 'v',
    };
    expect(buildSettingsDiff(draft)).toEqual({
      diff: { key: '***' },
      error: null,
    });
    expect(
      buildSettingsDiff({
        ...draft,
        modelName: ' m2 ',
        voiceModel: '   ',
        secrets: { key: '  sk  ', empty: ' e ' },
      }),
    ).toEqual({
      diff: { model: { name: ' m2 ' }, voiceModel: '', key: 'sk', empty: 'e' },
      error: null,
    });
    expect(
      buildSettingsDiff({ ...draft, cli: 'qoder', voiceModel: 'other' }),
    ).toEqual({ diff: { key: '***' }, error: null });
    expect(buildSettingsDiff({ ...draft, voiceModel: ' v2 ' }).diff).toEqual({
      voiceModel: ' v2 ',
      key: '***',
    });
    expect(buildSettingsDiff({ ...draft, jsonPatch: '{bad' })).toEqual({
      diff: null,
      error: '补丁不是合法 JSON',
    });
    for (const text of ['[1]', 'null', '1', '"x"']) {
      expect(buildSettingsDiff({ ...draft, jsonPatch: text })).toEqual({
        diff: null,
        error: '补丁须为 JSON 对象',
      });
    }
    expect(
      buildSettingsDiff({
        ...draft,
        jsonPatch: '{"a":[{"redacted":true,"has_value":false}]}',
      }),
    ).toEqual({
      diff: null,
      error: '补丁不能包含脱敏占位，请填写真实密钥或留空由密钥栏保留',
    });
    expect(
      buildSettingsDiff({
        ...draft,
        modelName: 'form',
        jsonPatch: ' {"model":{"name":"patch","extra":1},"key":"sk-patch"} ',
      }),
    ).toEqual({
      diff: { model: { name: 'patch', extra: 1 }, key: 'sk-patch' },
      error: null,
    });
  });
});

describe('WorkerCodingCliPanel 保存后实际生效', { timeout: 20_000 }, () => {
  it('改模型名：PUT 只带改动项与密钥占位 → 重读 settings → 表单与预览显示新值，再次打开仍是新值', async () => {
    installServer();
    const wrapper = render();
    await openSettings();
    expect(field('模型名').value).toBe('qwen3-coder');
    expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${BASE}`,
      `GET ${BASE}/qwen-code/settings`,
    ]);
    expect(server.calls.every((call) => call.cache === 'no-store')).toBe(true);

    typeInto(field('模型名'), 'qwen-max');
    await save();

    await findMessage('ok', '已保存');
    const puts = callsOf('PUT', '/qwen-code/settings');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toBe(`${BASE}/qwen-code/settings`);
    expect(puts[0]?.headers).toEqual({ 'content-type': 'application/json' });
    expect(puts[0]?.cache).toBeUndefined();
    expect(puts[0]?.body).toBe(
      JSON.stringify({ model: { name: 'qwen-max' }, api_key: '***' }),
    );
    expect(server.files['qwen-code']).toEqual({
      model: { name: 'qwen-max' },
      api_key: 'sk-old',
    });

    await vi.waitFor(() => expect(field('模型名').value).toBe('qwen-max'));
    expect(preview()).toBe(
      JSON.stringify({ model: { name: 'qwen-max' }, api_key: '***' }, null, 2),
    );
    expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      `GET ${BASE}`,
      `GET ${BASE}/qwen-code/settings`,
      `PUT ${BASE}/qwen-code/settings`,
      `GET ${BASE}/qwen-code/settings`,
    ]);
    expect(button('保存配置').disabled).toBe(false);
    expect(wrapper.emitted('changed')).toBeUndefined();

    userClick(button('选择 Qwen Code'));
    await nextTick();
    expect(labelled('当前配置只读预览')).toBeNull();
    await openSettings();
    expect(field('模型名').value).toBe('qwen-max');
    expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(3);

    cleanup();
    render();
    await openSettings();
    expect(field('模型名').value).toBe('qwen-max');
  });

  it('填新密钥：首尾空白去掉后写入；重读后输入框清空、预览仍是 ***', async () => {
    installServer();
    render();
    await openSettings();
    const secret = field(/^api_key/);
    expect(secret.type).toBe('password');
    expect(secret.placeholder).toBe('已保存');
    expect(secret.className).toContain('mt-0.5 h-7 text-xs');
    expect(normalize(secret.closest('label')?.textContent)).toBe(
      'api_key（已保存，留空保留）',
    );

    typeInto(secret, '  sk-new  ');
    await save();
    await findMessage('ok', '已保存');
    expect(bodyOf(callsOf('PUT', '/qwen-code/settings')[0])).toEqual({
      api_key: 'sk-new',
    });
    expect(server.files['qwen-code']?.api_key).toBe('sk-new');
    await vi.waitFor(() => expect(field(/^api_key/).value).toBe(''));
    expect(preview()).toContain('"api_key": "***"');
    expect(preview()).not.toContain('sk-new');
  });

  it('未保存过的密钥：留空不带该键、无其他改动则不发请求；填值后写入并变为「已保存」', async () => {
    installServer({
      files: { 'qwen-code': { model: { name: 'm' }, api_key: '' } },
    });
    render();
    await openSettings();
    const secret = field(/^api_key/);
    expect(secret.placeholder).toBe('');
    expect(normalize(secret.closest('label')?.textContent)).toBe('api_key');
    expect(preview()).toContain('"api_key": null');

    await save();
    await settle();
    expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(0);
    expect(message()).toBeNull();
    expect(button('保存配置').disabled).toBe(false);

    typeInto(field(/^api_key/), 'sk-first');
    await save();
    await findMessage('ok', '已保存');
    expect(bodyOf(callsOf('PUT', '/qwen-code/settings')[0])).toEqual({
      api_key: 'sk-first',
    });
    await vi.waitFor(() =>
      expect(normalize(field(/^api_key/).closest('label')?.textContent)).toBe(
        'api_key（已保存，留空保留）',
      ),
    );
    expect(field(/^api_key/).placeholder).toBe('已保存');
  });

  it('语音模型：填值原样写入（不去空白），重读回填；清空写空串；从未设置且留空不带键', async () => {
    installServer({
      files: { 'qwen-code': { model: { name: 'm' } } },
    });
    render();
    await openSettings();
    expect(field('语音模型').value).toBe('');

    typeInto(field('语音模型'), ' voice-1 ');
    await save();
    await findMessage('ok', '已保存');
    expect(callsOf('PUT', '/qwen-code/settings')[0]?.body).toBe(
      JSON.stringify({ voiceModel: ' voice-1 ' }),
    );
    await vi.waitFor(() => expect(field('语音模型').value).toBe(' voice-1 '));
    expect(preview()).toContain('"voiceModel": " voice-1 "');

    typeInto(field('语音模型'), '   ');
    await save();
    await vi.waitFor(() =>
      expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(2),
    );
    expect(callsOf('PUT', '/qwen-code/settings')[1]?.body).toBe(
      JSON.stringify({ voiceModel: '' }),
    );
    await vi.waitFor(() => expect(field('语音模型').value).toBe(''));
    expect(server.files['qwen-code']).toEqual({
      model: { name: 'm' },
      voiceModel: '',
    });

    await save();
    await settle();
    expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(2);
  });

  it('其他 CLI：没有语音分组，保存走各自路径，不带 voiceModel', async () => {
    installServer();
    render();
    await openSettings('Qoder');
    expect(hasText('Qoder settings')).toBe(true);
    expect(labelled('语音模型')).toBeNull();
    expect(row('Qoder').className).toContain('border-primary/60');
    expect(row('Qwen Code').className).toContain('border-border/60');

    typeInto(field('模型名'), 'qoder-next');
    await save();
    await findMessage('ok', '已保存');
    const puts = server.calls.filter((call) => call.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toBe(`${BASE}/qoder/settings`);
    expect(puts[0]?.body).toBe(
      JSON.stringify({ model: { name: 'qoder-next' } }),
    );
    await vi.waitFor(() => expect(field('模型名').value).toBe('qoder-next'));
    expect(callsOf('GET', '/qoder/settings')).toHaveLength(2);
    expect(server.files['qwen-code']?.model).toEqual({ name: 'qwen3-coder' });
  });

  it('JSON 补丁：与表单改动合并，同键以补丁为准；保存后补丁框清空、预览出现新键', async () => {
    installServer();
    render();
    await openSettings();
    typeInto(field('模型名'), 'from-form');
    typeInto(
      patchBox(),
      ' {"model":{"name":"from-patch","extra":1},"mcp":{"enabled":true}} ',
    );
    await save();
    await findMessage('ok', '已保存');
    expect(callsOf('PUT', '/qwen-code/settings')[0]?.body).toBe(
      JSON.stringify({
        model: { name: 'from-patch', extra: 1 },
        api_key: '***',
        mcp: { enabled: true },
      }),
    );
    await vi.waitFor(() => expect(field('模型名').value).toBe('from-patch'));
    expect(patchBox().value).toBe('');
    expect(preview()).toContain('"enabled": true');
    expect(preview()).toContain('"extra": 1');
  });

  it.each([
    ['{bad', '补丁不是合法 JSON'],
    ['[1,2]', '补丁须为 JSON 对象'],
    ['null', '补丁须为 JSON 对象'],
    ['42', '补丁须为 JSON 对象'],
    [
      '{"x":[{"redacted":true,"has_value":true}]}',
      '补丁不能包含脱敏占位，请填写真实密钥或留空由密钥栏保留',
    ],
  ])('JSON 补丁 %s：提示「%s」，不发请求，草稿保留', async (text, expected) => {
    installServer();
    render();
    await openSettings();
    typeInto(field('模型名'), 'draft');
    typeInto(patchBox(), text);
    await save();
    await findMessage('err', expected);
    expect(server.calls.filter((call) => call.method === 'PUT')).toHaveLength(
      0,
    );
    expect(field('模型名').value).toBe('draft');
    expect(patchBox().value).toBe(text);
    expect(button('保存配置').disabled).toBe(false);
  });

  it('没有任何改动（无密钥）：不发请求、不出提示，已有提示也不清', async () => {
    installServer({ files: { 'qwen-code': { model: { name: 'm' } } } });
    render();
    await openSettings();
    typeInto(patchBox(), '{bad');
    await save();
    await findMessage('err', '补丁不是合法 JSON');
    typeInto(patchBox(), '   ');
    await save();
    await settle();
    expect(server.calls.filter((call) => call.method === 'PUT')).toHaveLength(
      0,
    );
    expect(message()).toEqual({ kind: 'err', text: '补丁不是合法 JSON' });
  });

  it('保存进行中：保存/编辑/卸载/安装/模板按钮禁用，输入框与选择、刷新不禁用；重复点保存只发一次', async () => {
    installServer();
    const gate = deferred<Response>();
    intercept('PUT', '/qwen-code/settings', () => gate.promise);
    render();
    await openSettings();
    typeInto(field('模型名'), 'slow');
    await save();
    await vi.waitFor(() => expect(button('保存配置').disabled).toBe(true));
    expect(button('编辑 Qwen Code 配置').disabled).toBe(true);
    expect(button('卸载 Qwen Code').disabled).toBe(true);
    expect(button('安装 OpenCode').disabled).toBe(true);
    expect(button('编辑 Qoder 配置').disabled).toBe(true);
    expect(button('卸载 Qoder').disabled).toBe(true);
    for (const name of PRESET_NAMES) expect(button(name).disabled).toBe(true);
    expect(field('模型名').disabled).toBe(false);
    expect(field('语音模型').disabled).toBe(false);
    expect(field(/^api_key/).disabled).toBe(false);
    expect(patchBox().disabled).toBe(false);
    expect(versionInput().disabled).toBe(false);
    expect(button('选择 Qwen Code').disabled).toBe(false);
    expect(button('刷新').disabled).toBe(false);
    expect(message()).toBeNull();

    userClick(button('保存配置'));
    await settle();
    expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(1);

    gate.resolve(json({ ok: true }));
    await findMessage('ok', '已保存');
    await vi.waitFor(() => expect(button('保存配置').disabled).toBe(false));
    expect(button('编辑 Qwen Code 配置').disabled).toBe(false);
  });

  it('保存返回 403：转只读并提示，表单留在原处且草稿不丢，所有写入口禁用，不重读', async () => {
    installServer();
    intercept('PUT', '/qwen-code/settings', () =>
      json({ error: 'forbidden' }, 403),
    );
    render();
    await openSettings();
    typeInto(field('模型名'), 'denied');
    await save();
    await findMessage('err', READ_ONLY);
    expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(1);
    expect(server.files['qwen-code']?.model).toEqual({ name: 'qwen3-coder' });

    const notice = await findText('当前角色仅可查看，不能修改编码 CLI。');
    expect(notice.tagName).toBe('P');
    expect(notice.className).toBe('text-xs text-amber-700 dark:text-amber-300');
    expect(field('模型名').value).toBe('denied');
    expect(field('模型名').disabled).toBe(true);
    expect(field('语音模型').disabled).toBe(true);
    expect(field(/^api_key/).disabled).toBe(true);
    expect(patchBox().disabled).toBe(true);
    expect(versionInput().disabled).toBe(true);
    expect(button('保存配置').disabled).toBe(true);
    expect(button('编辑 Qwen Code 配置').disabled).toBe(true);
    expect(button('卸载 Qwen Code').disabled).toBe(true);
    expect(button('安装 OpenCode').disabled).toBe(true);
    for (const name of PRESET_NAMES) expect(button(name).disabled).toBe(true);
    expect(button('选择 Qwen Code').disabled).toBe(false);
    expect(button('选择 OpenCode').disabled).toBe(false);
    expect(button('刷新').disabled).toBe(false);

    userClick(button('保存配置'));
    await settle();
    expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(1);

    userClick(button('刷新'));
    await vi.waitFor(() =>
      expect(callsOf('GET', '/coding-cli')).toHaveLength(2),
    );
    await settle();
    expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(true);
    expect(button('保存配置').disabled).toBe(true);
  });

  it.each([
    [500, { message: 'disk full' }, 'disk full'],
    [500, { error: 'boom' }, 'boom'],
    [400, { message: 'bad patch', error: 'ignored' }, 'bad patch'],
    [502, { error: 'x' }, '无法在该 Worker 容器内执行管理命令'],
    [
      503,
      { error: 'x' },
      '当前部署模式不支持容器内安装与配置（embedded 才可执行）',
    ],
    [500, {}, 'HTTP 500'],
  ])(
    '保存返回 %i %j：提示「%s」，草稿保留，可再次保存成功',
    async (status, body, expected) => {
      installServer();
      intercept('PUT', '/qwen-code/settings', () => json(body, status));
      render();
      await openSettings();
      typeInto(field('模型名'), 'retry-me');
      await save();
      await findMessage('err', expected);
      expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(1);
      expect(field('模型名').value).toBe('retry-me');
      expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(false);
      await vi.waitFor(() => expect(button('保存配置').disabled).toBe(false));

      await save();
      await findMessage('ok', '已保存');
      expect(callsOf('PUT', '/qwen-code/settings')).toHaveLength(2);
      expect(server.files['qwen-code']?.model).toEqual({ name: 'retry-me' });
      await vi.waitFor(() => expect(field('模型名').value).toBe('retry-me'));
    },
  );

  it('保存返回非 JSON 的错误体：提示 HTTP 状态码', async () => {
    installServer();
    intercept(
      'PUT',
      '/qwen-code/settings',
      () => new Response('<html>oops</html>', { status: 500 }),
    );
    render();
    await openSettings();
    typeInto(field('模型名'), 'x');
    await save();
    await findMessage('err', 'HTTP 500');
    expect(message()).toEqual({ kind: 'err', text: 'HTTP 500' });
  });

  it('保存请求抛错：Error 显示其消息，其他显示「保存失败」', async () => {
    installServer();
    intercept('PUT', '/qwen-code/settings', () => {
      throw new Error('socket hang up');
    });
    render();
    await openSettings();
    typeInto(field('模型名'), 'x');
    await save();
    await findMessage('err', 'socket hang up');
    await vi.waitFor(() => expect(button('保存配置').disabled).toBe(false));

    intercept('PUT', '/qwen-code/settings', () => {
      throwNonError();
    });
    await save();
    await findMessage('err', '保存失败');
    expect(field('模型名').value).toBe('x');
  });

  it('写成功但重读失败：提示换成重读的错误并收起表单（同原版）；重读 403 转只读；重读 404 整块不可用', async () => {
    installServer();
    intercept('GET', '/qwen-code/settings', () =>
      route({ method: 'GET', url: `${BASE}/qwen-code/settings` }),
    );
    intercept('GET', '/qwen-code/settings', () => json({ error: 'boom' }, 500));
    render();
    await openSettings();
    typeInto(field('模型名'), 'saved-1');
    await save();
    await findMessage('err', 'boom');
    expect(server.files['qwen-code']?.model).toEqual({ name: 'saved-1' });
    expect(labelled('当前配置只读预览')).toBeNull();
    expect(hasText('加载 settings…')).toBe(false);
    await vi.waitFor(() =>
      expect(button('编辑 Qwen Code 配置').disabled).toBe(false),
    );

    await openSettings();
    expect(field('模型名').value).toBe('saved-1');
    typeInto(field('模型名'), 'saved-2');
    intercept('GET', '/qwen-code/settings', () => json({ error: 'no' }, 403));
    await save();
    await findMessage('err', READ_ONLY);
    expect(server.files['qwen-code']?.model).toEqual({ name: 'saved-2' });
    expect(labelled('当前配置只读预览')).toBeNull();
    expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(true);
    expect(button('编辑 Qwen Code 配置').disabled).toBe(true);

    cleanup();
    installServer();
    render();
    await openSettings();
    typeInto(field('模型名'), 'saved-3');
    intercept('PUT', '/qwen-code/settings', (call) => {
      intercept('GET', '/qwen-code/settings', () =>
        json({ error: 'gone' }, 404),
      );
      return route(call);
    });
    await save();
    await findText(
      '该 Worker 的编码 CLI 管理暂不可用，升级 AgentTeams 后自动生效。',
    );
    expect(server.files['qwen-code']?.model).toEqual({ name: 'saved-3' });
    expect(queryButton('刷新')).toBeUndefined();
  });

  it('套用模板（settings 已打开）：PUT 只带模板补丁 → 重读 → 表单显示模板模型；按钮高亮并出现建议清单', async () => {
    installServer();
    const wrapper = render();
    await openSettings();
    expect(button(HARMONY).className).not.toContain('bg-primary');
    typeInto(field('模型名'), 'unsaved-draft');
    await nextTick();

    userClick(button(HARMONY));
    await findMessage('ok', `已套用 ${HARMONY}`);
    const puts = server.calls.filter((call) => call.method === 'PUT');
    expect(puts).toHaveLength(1);
    expect(puts[0]?.url).toBe(`${BASE}/qwen-code/settings`);
    expect(puts[0]?.headers).toEqual({ 'content-type': 'application/json' });
    expect(puts[0]?.body).toBe(
      JSON.stringify({ model: { name: 'qwen3.6-27b-fp8' } }),
    );
    expect(server.files['qwen-code']).toEqual({
      model: { name: 'qwen3.6-27b-fp8' },
      api_key: 'sk-old',
    });
    await vi.waitFor(() =>
      expect(field('模型名').value).toBe('qwen3.6-27b-fp8'),
    );
    expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(2);
    expect(callsOf('GET', '/coding-cli')).toHaveLength(1);
    expect(button(HARMONY).className).toContain('bg-primary');
    for (const name of PRESET_NAMES.filter((item) => item !== HARMONY)) {
      expect(button(name).className).not.toContain('bg-primary');
    }
    expect(hasText('建议清单（需人工确认，未写入 Worker CR）')).toBe(true);
    expect(hasText('共享卷：/mnt/agentteam/toolchains/harmony/')).toBe(true);
    expect(
      hasText(
        '环境变量：DEVECO_CLI_CLT_PATH, DEVECO_CLI_DATA_DIR, JAVA_HOME, DEVECO_CLI_DISABLE_TELEMETRY',
      ),
    ).toBe(true);
    expect(hasText(/^工具链：/)).toBe(true);
    expect(hasText(/^工具链说明：.*团队级决策/)).toBe(true);
    expect(
      hasText(
        'MCP：devecocli serve（官方 stdio MCP 主锚：ArkTS LSP check/hover/definition + clangd + 文档）；devecocli-mcp（可选，capability_search）',
      ),
    ).toBe(true);
    expect(hasText('产物：HAP 包 → MinIO → 工作台审批')).toBe(true);
    expect(hasText(/^架构注意：/)).toBe(false);
    await vi.waitFor(() => expect(button(HARMONY).disabled).toBe(false));
    expect(wrapper.emitted('changed')).toBeUndefined();
  });

  it('套用模板（settings 未打开）：只写不重读；写到当前选中的 CLI', async () => {
    installServer();
    render();
    userClick(await findButton('选择 Qoder'));
    await nextTick();
    expect(button('选择 Qoder').getAttribute('aria-pressed')).toBe('true');
    expect(button('选择 Qwen Code').getAttribute('aria-pressed')).toBe('false');
    expect(
      hasText('场景模板（只写模型名，工具链/MCP 需确认）· 当前 CLI：Qoder'),
    ).toBe(true);

    userClick(button('MCU / Embedded'));
    await findMessage('ok', '已套用 MCU / Embedded');
    const puts = server.calls.filter((call) => call.method === 'PUT');
    expect(puts.map((call) => call.url)).toEqual([`${BASE}/qoder/settings`]);
    expect(server.files.qoder).toEqual({ model: { name: 'qwen3.6-27b-fp8' } });
    expect(
      server.calls.filter(
        (call) => call.url.endsWith('/settings') && call.method === 'GET',
      ),
    ).toHaveLength(0);
    expect(labelled('当前配置只读预览')).toBeNull();
    expect(hasText(/^架构注意：/)).toBe(true);

    await openSettings('Qoder');
    expect(field('模型名').value).toBe('qwen3.6-27b-fp8');
  });

  it('空补丁模板：不发请求，直接高亮并出建议清单；再套其他模板后清单与高亮切换', async () => {
    installServer();
    render();
    userClick(await findButton(GENCODE));
    await findMessage('ok', `已套用 ${GENCODE}`);
    expect(server.calls.filter((call) => call.method === 'PUT')).toHaveLength(
      0,
    );
    expect(button(GENCODE).className).toContain('bg-primary');
    expect(hasText('建议清单（需人工确认，未写入 Worker CR）')).toBe(true);
    expect(hasText('工具链：无')).toBe(true);
    expect(hasText('产物：任意代码产物')).toBe(true);
    expect(hasText(/^共享卷：/)).toBe(false);
    expect(hasText(/^环境变量：/)).toBe(false);
    expect(hasText(/^工具链说明：/)).toBe(false);
    expect(hasText(/^MCP：/)).toBe(false);

    userClick(button('网站开发'));
    await findMessage('ok', '已套用 网站开发');
    expect(button(GENCODE).className).not.toContain('bg-primary');
    expect(button('网站开发').className).toContain('bg-primary');
    expect(hasText('共享卷：/mnt/agentteam/toolchains/web/')).toBe(true);
    expect(hasText(/^环境变量：/)).toBe(false);
  });

  it('套用模板失败：403 转只读；其他错误显示原因；都不高亮、不出清单；抛错显示消息或「套用模板失败」', async () => {
    installServer();
    render();
    await findButton(HARMONY);
    intercept('PUT', '/qwen-code/settings', () =>
      json({ message: 'nope' }, 500),
    );
    userClick(button(HARMONY));
    await findMessage('err', 'nope');
    expect(button(HARMONY).className).not.toContain('bg-primary');
    expect(hasText('建议清单（需人工确认，未写入 Worker CR）')).toBe(false);
    await vi.waitFor(() => expect(button(HARMONY).disabled).toBe(false));

    intercept('PUT', '/qwen-code/settings', () => {
      throw new Error('net down');
    });
    userClick(button(HARMONY));
    await findMessage('err', 'net down');
    await vi.waitFor(() => expect(button(HARMONY).disabled).toBe(false));

    intercept('PUT', '/qwen-code/settings', () => {
      throwNonError();
    });
    userClick(button(HARMONY));
    await findMessage('err', '套用模板失败');
    await vi.waitFor(() => expect(button(HARMONY).disabled).toBe(false));

    intercept('PUT', '/qwen-code/settings', () => json({ error: 'no' }, 403));
    userClick(button(HARMONY));
    await findMessage('err', READ_ONLY);
    expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(true);
    expect(button(HARMONY).className).not.toContain('bg-primary');
    expect(hasText('建议清单（需人工确认，未写入 Worker CR）')).toBe(false);
    expect(button(HARMONY).disabled).toBe(true);
    expect(button(GENCODE).disabled).toBe(true);
    expect(server.files['qwen-code']?.model).toEqual({ name: 'qwen3-coder' });
  });
});

describe(
  'WorkerCodingCliPanel 安装 / 卸载后实际生效',
  { timeout: 20_000 },
  () => {
    it('安装（带版本号）：POST 带 action 与去空白的 version → 轮询 → 重新探测，行显示新版本并可编辑、模板可用', async () => {
      installServer();
      const wrapper = render();
      await findButton('安装 OpenCode');
      userClick(button('选择 OpenCode'));
      await nextTick();
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(true);
      expect(button(HARMONY).disabled).toBe(true);
      expect(versionInput().className).toContain('h-7 max-w-[10rem] text-xs');

      typeInto(versionInput(), '  1.4.0  ');
      await nextTick();
      userClick(button('安装 OpenCode'));
      await nextTick();
      expect(button('安装 OpenCode').disabled).toBe(true);
      expect(button('编辑 Qwen Code 配置').disabled).toBe(true);
      expect(button('卸载 Qoder').disabled).toBe(true);
      expect(button('刷新').disabled).toBe(false);
      expect(versionInput().disabled).toBe(false);

      await findMessage('ok', 'OpenCode 任务完成');
      const posts = server.calls.filter((call) => call.method === 'POST');
      expect(posts).toHaveLength(1);
      expect(posts[0]?.url).toBe(`${BASE}/opencode/install`);
      expect(posts[0]?.headers).toEqual({ 'content-type': 'application/json' });
      expect(posts[0]?.body).toBe(
        JSON.stringify({ action: 'install', version: '1.4.0' }),
      );
      expect(server.calls.map((call) => `${call.method} ${call.url}`)).toEqual([
        `GET ${BASE}`,
        `POST ${BASE}/opencode/install`,
        `GET ${BASE}/opencode/install/t1`,
        `GET ${BASE}`,
      ]);
      expect(server.calls[2]?.cache).toBe('no-store');

      await vi.waitFor(() => expect(badges('OpenCode')).toEqual(['1.4.0']));
      expect(queryButton('安装 OpenCode')).toBeUndefined();
      expect(button('编辑 OpenCode 配置').disabled).toBe(false);
      expect(button('卸载 OpenCode').disabled).toBe(false);
      expect(row('OpenCode').className).toContain('border-primary/60');
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(false);
      expect(button(HARMONY).disabled).toBe(false);
      expect(versionInput().value).toBe('  1.4.0  ');
      expect(wrapper.emitted('changed')).toBeUndefined();

      cleanup();
      render();
      await vi.waitFor(() => expect(badges('OpenCode')).toEqual(['1.4.0']));
    });

    it('安装（版本号留空或全空白）：POST 只带 action', async () => {
      installServer();
      render();
      await findButton('安装 OpenCode');
      typeInto(versionInput(), '   ');
      await nextTick();
      userClick(button('安装 OpenCode'));
      await findMessage('ok', 'OpenCode 任务完成');
      expect(callsOf('POST', '/opencode/install')[0]?.body).toBe(
        JSON.stringify({ action: 'install' }),
      );
      await vi.waitFor(() => expect(badges('OpenCode')).toEqual(['9.9.9']));
    });

    it('卸载：确认框文案 → 取消不发请求 → 确认后 POST 只带 action（不带版本号）→ 行变未安装并保留鉴权提示', async () => {
      installServer();
      render();
      await findButton('卸载 Qwen Code');
      typeInto(versionInput(), '2.0.0');
      await nextTick();
      expect(query('[data-slot="alert-dialog-action"]')).toBeNull();

      userClick(button('卸载 Qwen Code'));
      await settle();
      expect(must('[data-slot="alert-dialog-title"]').textContent?.trim()).toBe(
        '确认卸载',
      );
      expect(
        must('[data-slot="alert-dialog-description"]').textContent?.trim(),
      ).toBe(
        '将从该 Worker 容器卸载 Qwen Code。安装状态会丢失，已保存的鉴权可保留。',
      );
      expect(
        must('[data-slot="alert-dialog-cancel"]').textContent?.trim(),
      ).toBe('取消');
      userClick(must('[data-slot="alert-dialog-cancel"]'));
      await settle(300);
      expect(
        server.calls.filter((call) => call.method === 'POST'),
      ).toHaveLength(0);
      expect(badges('Qwen Code')).toEqual(['0.25.0', '鉴权已配置']);

      userClick(button('卸载 Qoder'));
      await settle();
      expect(
        must('[data-slot="alert-dialog-description"]').textContent?.trim(),
      ).toBe(
        '将从该 Worker 容器卸载 Qoder。安装状态会丢失，已保存的鉴权可保留。',
      );
      userClick(must('[data-slot="alert-dialog-cancel"]'));
      await settle(300);

      userClick(button('卸载 Qwen Code'));
      await settle();
      userClick(must('[data-slot="alert-dialog-action"]'));
      await findMessage('ok', 'Qwen Code 任务完成');
      const posts = server.calls.filter((call) => call.method === 'POST');
      expect(posts).toHaveLength(1);
      expect(posts[0]?.url).toBe(`${BASE}/qwen-code/install`);
      expect(posts[0]?.body).toBe(JSON.stringify({ action: 'uninstall' }));

      await vi.waitFor(() =>
        expect(badges('Qwen Code')).toEqual(['未安装', '鉴权已配置']),
      );
      expect(
        row('Qwen Code').textContent?.includes(
          '容器重建后需重新安装；已保存的鉴权可保留',
        ),
      ).toBe(true);
      expect(button('安装 Qwen Code').disabled).toBe(false);
      expect(queryButton('编辑 Qwen Code 配置')).toBeUndefined();
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(true);
      expect(button(HARMONY).disabled).toBe(true);
    });

    it('轮询：running 期间保持禁用，每 1.5 秒查一次，done 后才重新探测', async () => {
      installServer({
        script: [
          { state: 'running' },
          { status: 'running' },
          { status: 'done' },
        ],
      });
      render();
      userClick(await findButton('安装 OpenCode'));
      await vi.waitFor(() =>
        expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(1),
      );
      await settle(200);
      expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(1);
      expect(button('安装 OpenCode').disabled).toBe(true);
      expect(message()).toBeNull();
      expect(callsOf('GET', '/coding-cli')).toHaveLength(1);

      await vi.waitFor(
        () => expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(2),
        { timeout: 3000 },
      );
      expect(button('安装 OpenCode').disabled).toBe(true);
      expect(callsOf('GET', '/coding-cli')).toHaveLength(1);

      await findMessage('ok', 'OpenCode 任务完成', 5000);
      expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(3);
      await vi.waitFor(() =>
        expect(callsOf('GET', '/coding-cli')).toHaveLength(2),
      );
      await vi.waitFor(() => expect(badges('OpenCode')).toEqual(['9.9.9']));
    }, 20_000);

    it.each([
      [
        { state: 'failed', stderr_tail: 'tail wins', stderr: 'full' },
        'tail wins',
      ],
      [{ status: 'failed', stderr: 'npm ERR' }, 'npm ERR'],
      [{ state: 'failed', stderr_tail: '', exit_code: 3 }, '退出码 3'],
      [{ state: 'failed' }, '安装失败'],
    ])(
      '任务失败 %j：提示「%s」，不重新探测，按钮恢复可点',
      async (step, expected) => {
        installServer({ script: [step] });
        render();
        userClick(await findButton('安装 OpenCode'));
        await findMessage('err', expected);
        expect(callsOf('GET', '/coding-cli')).toHaveLength(1);
        expect(badges('OpenCode')).toEqual(['未安装']);
        await vi.waitFor(() =>
          expect(button('安装 OpenCode').disabled).toBe(false),
        );
      },
    );

    it.each([
      [409, { error: 'busy' }, '该 CLI 已有安装任务进行中', false],
      [403, { error: 'no' }, READ_ONLY, true],
      [200, { task_id: 't' }, 'HTTP 200', false],
      [500, { message: 'exec failed' }, 'exec failed', false],
      [502, {}, '无法在该 Worker 容器内执行管理命令', false],
      [
        503,
        {},
        '当前部署模式不支持容器内安装与配置（embedded 才可执行）',
        false,
      ],
      [202, {}, '安装请求未返回任务 ID', false],
      [202, { task_id: '' }, '安装请求未返回任务 ID', false],
    ])(
      '安装请求返回 %i %j：提示「%s」，不轮询',
      async (status, body, expected, readOnly) => {
        installServer();
        intercept('POST', '/opencode/install', () => json(body, status));
        render();
        userClick(await findButton('安装 OpenCode'));
        await findMessage('err', expected);
        expect(
          server.calls.filter((call) => call.url.includes('/install/')),
        ).toHaveLength(0);
        expect(callsOf('GET', '/coding-cli')).toHaveLength(1);
        await vi.waitFor(() =>
          expect(button('安装 OpenCode').disabled).toBe(readOnly),
        );
        expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(readOnly);
        expect(row('OpenCode').className).toContain('border-primary/60');
      },
    );

    it('安装请求或轮询抛错 / 轮询非 2xx：显示消息或兜底文案，按钮恢复', async () => {
      installServer();
      render();
      await findButton('安装 OpenCode');

      intercept('POST', '/opencode/install', () => {
        throw new Error('offline');
      });
      userClick(button('安装 OpenCode'));
      await findMessage('err', 'offline');
      await vi.waitFor(() =>
        expect(button('安装 OpenCode').disabled).toBe(false),
      );

      intercept('POST', '/opencode/install', () => {
        throwNonError();
      });
      userClick(button('安装 OpenCode'));
      await findMessage('err', '安装请求失败');
      await vi.waitFor(() =>
        expect(button('安装 OpenCode').disabled).toBe(false),
      );

      intercept('GET', '/opencode/install/t1', () => {
        throw new Error('poll offline');
      });
      userClick(button('安装 OpenCode'));
      await findMessage('err', 'poll offline');
      await vi.waitFor(() =>
        expect(button('安装 OpenCode').disabled).toBe(false),
      );

      intercept('GET', '/opencode/install/t2', () => {
        throwNonError();
      });
      userClick(button('安装 OpenCode'));
      await findMessage('err', '查询任务失败');
      await vi.waitFor(() =>
        expect(button('安装 OpenCode').disabled).toBe(false),
      );

      intercept('GET', '/opencode/install/t3', () =>
        json({ message: 'task lost' }, 500),
      );
      userClick(button('安装 OpenCode'));
      await findMessage('err', 'task lost');
      await vi.waitFor(() =>
        expect(button('安装 OpenCode').disabled).toBe(false),
      );
      expect(callsOf('GET', '/coding-cli')).toHaveLength(1);
    });

    it('轮询超过 5 分钟：提示「安装仍在进行，请稍后刷新」并停止轮询、恢复按钮', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      installServer({ script: [] });
      render();
      await vi.advanceTimersByTimeAsync(10);
      userClick(button('安装 OpenCode'));
      await vi.advanceTimersByTimeAsync(10);
      expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
      expect(button('安装 OpenCode').disabled).toBe(true);
      expect(message()).toBeNull();
      const before = callsOf('GET', '/opencode/install/t1').length;
      expect(before).toBeGreaterThanOrEqual(200);

      await vi.advanceTimersByTimeAsync(3000);
      expect(message()).toEqual({
        kind: 'err',
        text: '安装仍在进行，请稍后刷新',
      });
      expect(button('安装 OpenCode').disabled).toBe(false);
      const after = callsOf('GET', '/opencode/install/t1').length;
      expect(after).toBeLessThanOrEqual(before + 1);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(after);
      expect(callsOf('GET', '/coding-cli')).toHaveLength(1);
    });

    it('轮询途中卸载组件：不再发请求', async () => {
      installServer({ script: [] });
      const wrapper = render();
      userClick(await findButton('安装 OpenCode'));
      await vi.waitFor(() =>
        expect(callsOf('GET', '/opencode/install/t1')).toHaveLength(1),
      );
      await settle(50);
      wrapper.unmount();
      const count = server.calls.length;
      await settle(1800);
      expect(server.calls).toHaveLength(count);
    });
  },
);

describe(
  'WorkerCodingCliPanel 加载与只读 / 禁用条件',
  { timeout: 20_000 },
  () => {
    it('加载中 → 就绪：加载文案与图标；就绪后标题、刷新、三行、版本输入、模板区齐全', async () => {
      installServer();
      const gate = deferred<Response>();
      intercept('GET', '/coding-cli', () => gate.promise);
      render();
      await settle();
      const loading = must('[data-v-app] > div');
      expect(loading.className).toBe(
        'flex items-center gap-2 pt-2 text-xs text-muted-foreground',
      );
      expect(ownText(loading)).toBe('编码 CLI 加载中…');
      expect(loading.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(loading.querySelector('svg')?.getAttribute('class')).toContain(
        'h-3.5 w-3.5 animate-spin',
      );

      gate.resolve(route({ method: 'GET', url: BASE }));
      const title = await findText('编码 CLI（探测 / 安装 / 配置）');
      expect(title.className).toBe('text-muted-foreground');
      expect(must('[data-v-app] > div').className).toBe('space-y-2 pt-2');
      expect(button('刷新').className).toContain('h-6 px-2 text-xs');
      expect(
        queryAll('button[aria-pressed]').map((item) => [
          item.getAttribute('aria-label'),
          item.getAttribute('aria-pressed'),
          item.className,
          item.getAttribute('type'),
        ]),
      ).toEqual([
        ['选择 Qwen Code', 'true', 'font-mono text-xs', 'button'],
        ['选择 OpenCode', 'false', 'font-mono text-xs', 'button'],
        ['选择 Qoder', 'false', 'font-mono text-xs', 'button'],
      ]);
      expect(badges('Qwen Code')).toEqual(['0.25.0', '鉴权已配置']);
      expect(badges('OpenCode')).toEqual(['未安装']);
      expect(badges('Qoder')).toEqual(['1.2.3']);
      expect(row('Qwen Code').className).toBe(
        'rounded-md border px-2 py-1.5 border-primary/60',
      );
      expect(row('OpenCode').className).toBe(
        'rounded-md border px-2 py-1.5 border-border/60',
      );
      expect(
        row('Qwen Code').querySelector('[data-slot="badge"]')?.className,
      ).toContain('h-4 px-1 text-xs');
      expect(button('编辑 Qwen Code 配置').textContent?.trim()).toBe(
        '编辑配置',
      );
      expect(button('卸载 Qwen Code').textContent?.trim()).toBe('卸载');
      expect(button('安装 OpenCode').textContent?.trim()).toBe('安装');
      expect(button('安装 OpenCode').className).toContain('h-6 px-2 text-xs');
      expect(hasText('安装版本（可选）')).toBe(true);
      expect(versionInput().value).toBe('');
      expect(versionInput().disabled).toBe(false);
      expect(
        hasText(
          '场景模板（只写模型名，工具链/MCP 需确认）· 当前 CLI：Qwen Code',
        ),
      ).toBe(true);
      expect(
        queryAll('div.flex.flex-wrap.gap-1 > button').map((item) =>
          item.textContent?.trim(),
        ),
      ).toEqual(PRESET_NAMES);
      for (const name of PRESET_NAMES) {
        expect(button(name).disabled).toBe(false);
        expect(button(name).className).toContain('h-6 px-2 text-xs');
      }
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(false);
      expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(false);
      expect(message()).toBeNull();
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(query('[aria-label="QwenPaw × QwenCode 桥"]')).toBeNull();
    });

    it('已安装但没有版本号：徽标显示「已安装」', async () => {
      installServer({ probe: { qoder: { installed: true } } });
      render();
      await vi.waitFor(() => expect(badges('Qoder')).toEqual(['已安装']));
      expect(badges('Qwen Code')).toEqual(['未安装']);
    });

    it('探测失败：错误框样式与文案，重试后恢复；抛错显示消息或「网络错误」', async () => {
      installServer();
      intercept('GET', '/coding-cli', () => json({ message: 'ctl down' }, 500));
      render();
      const text = await findText('加载失败：ctl down');
      expect(text.className).toBe('flex-1');
      expect(text.parentElement?.className).toBe(
        'flex items-center gap-2 rounded-md border border-red-300 bg-red-50 p-2.5 text-xs text-red-700 dark:border-red-800 dark:bg-red-950/40 dark:text-red-300',
      );
      expect(queryButton('刷新')).toBeUndefined();
      expect(button('重试').className).toContain('h-6 px-2 text-xs');

      intercept('GET', '/coding-cli', () => {
        throw new Error('dns fail');
      });
      userClick(button('重试'));
      await findText('加载失败：dns fail');

      intercept('GET', '/coding-cli', () => {
        throwNonError();
      });
      userClick(button('重试'));
      await findText('加载失败：网络错误');

      userClick(button('重试'));
      await findText('编码 CLI（探测 / 安装 / 配置）');
      expect(callsOf('GET', '/coding-cli')).toHaveLength(4);
      expect(queryButton('重试')).toBeUndefined();
    });

    it('探测 404：不可用占位的样式与文案，没有任何操作入口', async () => {
      installServer();
      intercept('GET', '/coding-cli', () => json({ error: 'nf' }, 404));
      render();
      const text = await findText(
        '该 Worker 的编码 CLI 管理暂不可用，升级 AgentTeams 后自动生效。',
      );
      expect(text.tagName).toBe('SPAN');
      expect(text.parentElement?.className).toBe(
        'flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200',
      );
      expect(queryAll('button')).toHaveLength(0);
    });

    it('刷新：只重新探测，不动已打开的 settings 草稿与提示', async () => {
      installServer();
      render();
      await openSettings();
      typeInto(field('模型名'), 'draft');
      typeInto(patchBox(), '{bad');
      await save();
      await findMessage('err', '补丁不是合法 JSON');

      server.probe.opencode = { installed: true, version: '3.0.0' };
      userClick(button('刷新'));
      await vi.waitFor(() => expect(badges('OpenCode')).toEqual(['3.0.0']));
      expect(callsOf('GET', '/coding-cli')).toHaveLength(2);
      expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(1);
      expect(field('模型名').value).toBe('draft');
      expect(patchBox().value).toBe('{bad');
      expect(message()).toEqual({ kind: 'err', text: '补丁不是合法 JSON' });
    });

    it('workerName 变化：按新名字（URL 编码）重新探测', async () => {
      installServer();
      const wrapper = render();
      await findText('编码 CLI（探测 / 安装 / 配置）');
      await wrapper.setProps({ workerName: 'w 2/x' });
      await vi.waitFor(() =>
        expect(server.calls.map((call) => call.url)).toEqual([
          BASE,
          '/api/agentteams/workers/w%202%2Fx/coding-cli',
        ]),
      );
      userClick(button('编辑 Qoder 配置'));
      await vi.waitFor(() =>
        expect(server.calls.at(-1)?.url).toBe(
          '/api/agentteams/workers/w%202%2Fx/coding-cli/qoder/settings',
        ),
      );
    });

    it('打开 settings：加载中文案 → 表单各项文案与样式；模型名候选来自 modelAliases', async () => {
      installServer({
        files: {
          'qwen-code': {
            model: { name: 'm' },
            voiceModel: 'v',
            security: { auth: { apiKey: 'k' } },
          },
        },
      });
      const gate = deferred<Response>();
      intercept('GET', '/qwen-code/settings', () => gate.promise);
      render({ modelAliases: ['alias-a', 'alias-b'] });
      userClick(await findButton('编辑 Qwen Code 配置'));
      const loading = await findText('加载 settings…');
      expect(loading.tagName).toBe('P');
      expect(loading.className).toBe('text-xs text-muted-foreground');
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(button('编辑 Qwen Code 配置').disabled).toBe(false);

      gate.resolve(route({ method: 'GET', url: `${BASE}/qwen-code/settings` }));
      const pre = await findField<HTMLElement>('当前配置只读预览');
      expect(hasText('加载 settings…')).toBe(false);
      expect(pre.tagName).toBe('PRE');
      expect(pre.className).toBe(
        'max-h-40 overflow-auto rounded bg-muted/40 p-2 font-mono text-xs',
      );
      expect(pre.textContent).toBe(
        JSON.stringify(
          {
            model: { name: 'm' },
            voiceModel: 'v',
            security: { auth: { apiKey: '***' } },
          },
          null,
          2,
        ),
      );
      expect(pre.parentElement?.className).toBe(
        'space-y-1.5 rounded-md border border-border/60 p-2',
      );
      expect(hasText('Qwen Code settings')).toBe(true);
      expect(hasText('当前配置（只读）')).toBe(true);
      const model = field('模型名');
      expect(model.getAttribute('role')).toBe('combobox');
      expect(model.placeholder).toBe('选择或输入模型别名');
      expect(model.closest('[data-slot="combobox"]')?.className).toContain(
        'mt-0.5',
      );
      expect(model.closest('label')?.className).toBe(
        'block text-xs text-muted-foreground',
      );
      model.dispatchEvent(new FocusEvent('focus'));
      await nextTick();
      expect(
        queryAll('[role="listbox"] [role="option"]').map((item) =>
          item.textContent?.trim(),
        ),
      ).toEqual(['alias-a', 'alias-b']);
      userClick(must('[role="listbox"] [role="option"]'));
      await nextTick();
      expect(field('模型名').value).toBe('alias-a');

      const voice = field('语音模型');
      expect(voice.value).toBe('v');
      expect(voice.className).toContain('mt-0.5 h-11 w-full min-w-0 text-sm');
      expect(voice.closest('div.rounded-md')?.className).toBe(
        'min-w-0 space-y-1 rounded-md border border-border/60 bg-muted/20 p-2',
      );
      expect(
        hasText(
          'QwenCode 语音/转写模型（写入顶层 voiceModel）；留空=使用 CLI 默认，从未设置过则不写盘。',
        ),
      ).toBe(true);
      expect(
        normalize(
          field(/^security\.auth\.apiKey/).closest('label')?.textContent,
        ),
      ).toBe('security.auth.apiKey（已保存，留空保留）');
      expect(patchBox().placeholder).toBe('{"mcp":{"enabled":true}}');
      expect(patchBox().className).toContain(
        'mt-0.5 min-h-16 font-mono text-xs',
      );
      expect(button('保存配置').className).toContain('h-7 text-xs');

      await save();
      await findMessage('ok', '已保存');
      expect(callsOf('PUT', '/qwen-code/settings')[0]?.body).toBe(
        JSON.stringify({
          model: { name: 'alias-a' },
          security: { auth: { apiKey: '***' } },
        }),
      );
    });

    it('settings 响应形态：数组 / settings 非对象 → 空配置；没有 settings 包装时取整体', async () => {
      installServer();
      intercept('GET', '/qwen-code/settings', () => json([1, 2]));
      render();
      await openSettings();
      expect(preview()).toBe('{}');
      expect(field('模型名').value).toBe('');

      intercept('GET', '/qwen-code/settings', () => json({ settings: 'oops' }));
      userClick(button('编辑 Qwen Code 配置'));
      await vi.waitFor(() =>
        expect(callsOf('GET', '/qwen-code/settings')).toHaveLength(2),
      );
      await findField('当前配置只读预览');
      expect(preview()).toBe('{}');

      intercept('GET', '/qwen-code/settings', () =>
        json({ model: 'flat-model' }),
      );
      userClick(button('编辑 Qwen Code 配置'));
      await vi.waitFor(() =>
        expect(labelled('模型名')?.value).toBe('flat-model'),
      );
      typeInto(field('模型名'), 'flat-2');
      await save();
      await vi.waitFor(() =>
        expect(callsOf('PUT', '/qwen-code/settings')[0]?.body).toBe(
          JSON.stringify({ model: { name: 'flat-2' } }),
        ),
      );
    });

    it('打开 settings 失败：403 转只读并收起；其他错误显示原因并收起；抛错显示消息或「加载 settings 失败」', async () => {
      installServer();
      render();
      await findButton('编辑 Qwen Code 配置');

      intercept('GET', '/qwen-code/settings', () =>
        json({ message: 'no file' }, 500),
      );
      userClick(button('编辑 Qwen Code 配置'));
      await findMessage('err', 'no file');
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(hasText('加载 settings…')).toBe(false);

      intercept('GET', '/qwen-code/settings', () => {
        throw new Error('reset');
      });
      userClick(button('编辑 Qwen Code 配置'));
      await findMessage('err', 'reset');

      intercept('GET', '/qwen-code/settings', () => {
        throwNonError();
      });
      userClick(button('编辑 Qwen Code 配置'));
      await findMessage('err', '加载 settings 失败');
      expect(hasText('加载 settings…')).toBe(false);
      expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(false);

      intercept('GET', '/qoder/settings', () => json({ error: 'no' }, 403));
      userClick(button('编辑 Qoder 配置'));
      await findMessage('err', READ_ONLY);
      expect(hasText('当前角色仅可查看，不能修改编码 CLI。')).toBe(true);
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(hasText('加载 settings…')).toBe(false);
      expect(row('Qoder').className).toContain('border-primary/60');
      expect(button('编辑 Qoder 配置').disabled).toBe(true);
      expect(button('编辑 Qwen Code 配置').disabled).toBe(true);
      expect(versionInput().disabled).toBe(true);
      for (const name of PRESET_NAMES) expect(button(name).disabled).toBe(true);
    });

    it('点 CLI 名称：切换选中、收起 settings 并丢弃补丁草稿、作废在途的 settings 请求；不发请求', async () => {
      installServer();
      render();
      await openSettings();
      typeInto(patchBox(), '{"a":1}');
      await nextTick();
      const count = server.calls.length;

      userClick(button('选择 OpenCode'));
      await nextTick();
      expect(button('选择 OpenCode').getAttribute('aria-pressed')).toBe('true');
      expect(row('OpenCode').className).toContain('border-primary/60');
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(hasText('加载 settings…')).toBe(false);
      expect(
        hasText(
          '场景模板（只写模型名，工具链/MCP 需确认）· 当前 CLI：OpenCode',
        ),
      ).toBe(true);
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(true);
      for (const name of PRESET_NAMES) expect(button(name).disabled).toBe(true);
      expect(server.calls).toHaveLength(count);

      await openSettings();
      expect(patchBox().value).toBe('');

      const gate = deferred<Response>();
      intercept('GET', '/qoder/settings', () => gate.promise);
      userClick(button('编辑 Qoder 配置'));
      await findText('加载 settings…');
      userClick(button('选择 Qwen Code'));
      await nextTick();
      expect(hasText('加载 settings…')).toBe(false);
      gate.resolve(json({ settings: { model: { name: 'late' } } }));
      await settle(50);
      expect(labelled('当前配置只读预览')).toBeNull();
      expect(button('选择 Qwen Code').getAttribute('aria-pressed')).toBe(
        'true',
      );
    });

    it('未安装的 CLI 被选中：模板全部禁用并提示；已安装则可用', async () => {
      installServer({
        probe: {
          'qwen-code': { installed: false },
          opencode: { installed: true, version: '1.0.0' },
        },
      });
      render();
      await findText('先安装当前 CLI，再套用场景模板');
      for (const name of PRESET_NAMES) expect(button(name).disabled).toBe(true);
      userClick(button('选择 OpenCode'));
      await nextTick();
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(false);
      for (const name of PRESET_NAMES)
        expect(button(name).disabled).toBe(false);
      userClick(button('选择 Qoder'));
      await nextTick();
      expect(hasText('先安装当前 CLI，再套用场景模板')).toBe(true);
    });

    it('提示条：成功为绿色对勾、失败为红色警示，图标 aria-hidden', async () => {
      installServer();
      render();
      userClick(await findButton(GENCODE));
      await findMessage('ok', `已套用 ${GENCODE}`);
      const ok = must('span.text-emerald-600');
      expect(ok.className).toBe(
        'flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400',
      );
      expect(ok.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
      expect(ok.querySelector('svg')?.getAttribute('class')).toContain(
        'h-3 w-3',
      );

      intercept('PUT', '/qwen-code/settings', () => json({ error: 'x' }, 500));
      userClick(button(HARMONY));
      await findMessage('err', 'x');
      const err = must('span.text-red-600');
      expect(err.className).toBe(
        'flex items-center gap-1 text-xs text-red-600 dark:text-red-400',
      );
      expect(err.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
        'true',
      );
      expect(query('span.text-emerald-600')).toBeNull();
    });

    it('桥卡片：仅 qwenpaw 且选中 Qwen Code 时显示；桥安装成功冒泡 changed 一次', async () => {
      installServer();
      const wrapper = render({ runtime: 'qwenpaw' });
      const card = await vi.waitFor(() =>
        must('[aria-label="QwenPaw × QwenCode 桥"]'),
      );
      expect(card).toBeTruthy();
      expect(api.getWorkerPlugins).toHaveBeenCalledWith('w1');

      userClick(button('选择 OpenCode'));
      await nextTick();
      expect(query('[aria-label="QwenPaw × QwenCode 桥"]')).toBeNull();
      userClick(button('选择 Qwen Code'));
      await vi.waitFor(() =>
        expect(query('[aria-label="QwenPaw × QwenCode 桥"]')).not.toBeNull(),
      );

      const install = await vi.waitFor(() => {
        const found = queryAll<HTMLButtonElement>(
          '[aria-label="QwenPaw × QwenCode 桥"] button',
        ).find((item) => normalize(item.textContent) === '安装 0.3.0');
        if (!found || found.disabled) throw new Error('桥安装按钮未就绪');
        return found;
      });
      userClick(install);
      await vi.waitFor(() =>
        expect(wrapper.emitted('changed')).toHaveLength(1),
      );
      expect(api.installWorkerPlugin).toHaveBeenCalledTimes(1);
      expect(server.calls.map((call) => call.url)).toEqual([BASE]);

      cleanup();
      installServer();
      render({ runtime: 'openclaw' });
      await findText('编码 CLI（探测 / 安装 / 配置）');
      expect(query('[aria-label="QwenPaw × QwenCode 桥"]')).toBeNull();
    });
  },
);
