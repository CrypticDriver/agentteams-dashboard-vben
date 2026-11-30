import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerCodingCliPanel from './worker-coding-cli-panel.vue';

const PROBE = {
  clis: [
    {
      id: 'qwen-code',
      installed: true,
      version: '0.25.0',
      auth_configured: true,
    },
    { id: 'opencode', installed: false, auth_configured: false },
    { id: 'qoder', installed: true, version: '1.2.3', auth_configured: true },
  ],
};

const SETTINGS = {
  model: { name: 'qwen3-coder' },
  api_key: { redacted: true, has_value: true },
};

// Controller probe response captured by the local Qoder PAT-only regression.
const CONTROLLER_PROBE = {
  'qwen-code': { cli: 'qwen-code', installed: false },
  opencode: { cli: 'opencode', installed: false },
  qoder: {
    cli: 'qoder',
    installed: true,
    version: '1.1.71',
    auth: { configured: true, method: 'env' },
  },
};

interface FetchResult {
  body: unknown;
  status: number;
}
interface Call {
  body?: string;
  method: string;
  url: string;
}
let results: FetchResult[] = [];
let calls: Call[] = [];

function fakeResponse(status: number, payload: unknown): Response {
  return {
    ok: status >= 200 && status < 400,
    status,
    json: async () => payload,
  } as Response;
}

function record(input: RequestInfo | URL, init?: RequestInit): Call {
  const call: Call = {
    url: String(input),
    method: (init?.method ?? 'GET').toUpperCase(),
    body: typeof init?.body === 'string' ? init.body : undefined,
  };
  calls.push(call);
  return call;
}

function mockFetch(results_: FetchResult[]) {
  results = results_;
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const idx = calls.length;
    record(input, init);
    const r = results[idx] ?? results.at(-1);
    return fakeResponse(r ? r.status : 200, r ? r.body : PROBE);
  });
  vi.stubGlobal('fetch', fn);
}

function render(props: Record<string, unknown> = {}) {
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

function getByText(matcher: Matcher): HTMLElement {
  const found = allByText(matcher);
  if (found.length !== 1) {
    throw new Error(`按文本 ${matcher} 命中 ${found.length} 个元素（应为 1）`);
  }
  return found[0] as HTMLElement;
}

async function findByText(
  matcher: Matcher,
  timeout = 1000,
): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher), { timeout });
}

function allByLabelText(matcher: Matcher): HTMLElement[] {
  const found = new Set<HTMLElement>();
  for (const el of queryAll('[aria-label]')) {
    if (matches(normalize(el.getAttribute('aria-label')), matcher)) {
      found.add(el);
    }
  }
  for (const label of queryAll('label')) {
    if (!matches(normalize(label.textContent), matcher)) continue;
    for (const control of label.querySelectorAll<HTMLElement>(
      'input, textarea, select',
    )) {
      found.add(control);
    }
  }
  return [...found];
}

function queryByLabelText<T extends HTMLElement = HTMLInputElement>(
  matcher: Matcher,
): null | T {
  const found = allByLabelText(matcher);
  if (found.length > 1) {
    throw new Error(`按标签 ${matcher} 命中 ${found.length} 个元素`);
  }
  return (found[0] as T | undefined) ?? null;
}

function getByLabelText<T extends HTMLElement = HTMLInputElement>(
  matcher: Matcher,
): T {
  const found = queryByLabelText<T>(matcher);
  if (!found) throw new Error(`找不到标签：${matcher}`);
  return found;
}

async function findByLabelText<T extends HTMLElement = HTMLInputElement>(
  matcher: Matcher,
): Promise<T> {
  return vi.waitFor(() => getByLabelText<T>(matcher));
}

function getButton(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter(
    (item) =>
      normalize(item.getAttribute('aria-label') ?? item.textContent) === name,
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${name} 命中 ${found.length} 个（应为 1）`);
  }
  return found[0] as HTMLButtonElement;
}

async function findButton(name: string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => getButton(name));
}

function putBody(): unknown {
  const put = calls.find((c) => c.method === 'PUT');
  expect(put).toBeTruthy();
  return JSON.parse(String(put?.body));
}

vi.setConfig({ testTimeout: 15_000 });

describe('B7 WorkerCodingCliPanel（#1360 消费）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① GET 200 → 渲染三行 CLI 状态（含 Qoder）', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render();
    expect(await findByText('编码 CLI（探测 / 安装 / 配置）')).toBeTruthy();
    expect(getByText('Qwen Code')).toBeTruthy();
    expect(getByText('OpenCode')).toBeTruthy();
    expect(getByText('Qoder')).toBeTruthy();
    expect(getByText('0.25.0')).toBeTruthy();
    expect(getByText('1.2.3')).toBeTruthy();
    expect(getByText('未安装')).toBeTruthy();
    expect(calls[0]?.url).toBe('/api/agentteams/workers/w1/coding-cli');
  });

  it('Controller 嵌套 auth.configured → 显示 Qoder PAT 已配置', async () => {
    mockFetch([{ status: 200, body: CONTROLLER_PROBE }]);
    render();
    expect(await findByText('1.1.71')).toBeTruthy();
    expect(allByText('鉴权已配置')).toHaveLength(1);
  });

  it('Controller settings 包装 → 模型保存后回显，密钥补丁不带包装路径', async () => {
    const settings = {
      model: { name: 'qwen3-coder' },
      security: { auth: { apiKey: { redacted: true, has_value: true } } },
    };
    const envelope = {
      cli: 'qoder',
      path: '/root/.qoder/settings.json',
      exists: true,
      settings,
    };
    const saved = {
      ...envelope,
      settings: { ...settings, model: { name: 'auto' } },
    };
    mockFetch([
      { status: 200, body: CONTROLLER_PROBE },
      { status: 200, body: envelope },
      { status: 200, body: saved },
      { status: 200, body: saved },
    ]);
    render();
    userClick(await findButton('编辑 Qoder 配置'));
    await vi.waitFor(() =>
      expect(getByLabelText('模型名').value).toBe('qwen3-coder'),
    );
    expect(getByLabelText(/security.auth.apiKey/).value).toBe('');
    expect(getByLabelText('当前配置只读预览').textContent).not.toContain(
      '/root/.qoder',
    );
    typeInto(getByLabelText('模型名'), 'auto');
    await nextTick();
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({
        model: { name: 'auto' },
        security: { auth: { apiKey: '***' } },
      });
      expect(calls).toHaveLength(4);
      expect(getByLabelText('模型名').value).toBe('auto');
    });
  });

  it('Controller settings 文件不存在 → 空配置可创建且不提交包装元数据', async () => {
    mockFetch([
      { status: 200, body: CONTROLLER_PROBE },
      {
        status: 200,
        body: {
          cli: 'qoder',
          path: '/root/.qoder/settings.json',
          exists: false,
          settings: {},
        },
      },
      { status: 200, body: { settings: { model: { name: 'auto' } } } },
      { status: 200, body: { settings: { model: { name: 'auto' } } } },
    ]);
    render();
    userClick(await findButton('编辑 Qoder 配置'));
    const preview = await findByLabelText('当前配置只读预览');
    expect(preview.textContent).toContain('{}');
    typeInto(getByLabelText('模型名'), 'auto');
    await nextTick();
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ model: { name: 'auto' } });
    });
  });

  it('Controller state running → done 后刷新安装状态并解除按钮禁用', async () => {
    mockFetch([
      { status: 200, body: { qoder: { cli: 'qoder', installed: false } } },
      { status: 202, body: { task_id: 'qoder-install', state: 'running' } },
      { status: 200, body: { task_id: 'qoder-install', state: 'running' } },
      {
        status: 200,
        body: { task_id: 'qoder-install', state: 'done', exit_code: 0 },
      },
      { status: 200, body: CONTROLLER_PROBE },
    ]);
    render();
    userClick(await findButton('安装 Qoder'));
    await nextTick();
    expect(getButton('安装 Qoder').disabled).toBe(true);
    expect(await findByText('Qoder 任务完成', 4000)).toBeTruthy();
    expect(await findByText('1.1.71')).toBeTruthy();
    expect(getButton('编辑 Qoder 配置').disabled).toBe(false);
    expect(
      calls.filter((c) => c.url.endsWith('/install/qoder-install')),
    ).toHaveLength(2);
  });

  it('Controller state failed → 显示 stderr_tail 并允许重试', async () => {
    mockFetch([
      { status: 200, body: { qoder: { cli: 'qoder', installed: false } } },
      { status: 202, body: { task_id: 'qoder-failed', state: 'running' } },
      {
        status: 200,
        body: {
          task_id: 'qoder-failed',
          state: 'failed',
          stderr_tail: 'npm ETARGET',
          exit_code: 1,
        },
      },
    ]);
    render();
    userClick(await findButton('安装 Qoder'));
    expect(await findByText('npm ETARGET')).toBeTruthy();
    expect(getButton('安装 Qoder').disabled).toBe(false);
  });

  it('② GET 404 → 占位文案，不含 PR 数字', async () => {
    mockFetch([{ status: 404, body: { error: 'not found' } }]);
    render();
    const banner = await findByText(/编码 CLI 管理暂不可用/);
    expect(banner).toBeTruthy();
    expect(banner.textContent).not.toMatch(/1360|#\d+/);
    expect(allByText('编码 CLI（探测 / 安装 / 配置）')).toHaveLength(0);
  });

  it('③ 密钥留空且 has_value → PUT body 含 ***', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: SETTINGS },
      { status: 200, body: { ok: true } },
      { status: 200, body: SETTINGS },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    expect(await findByLabelText(/api_key/)).toBeTruthy();
    const preview = getByLabelText('当前配置只读预览');
    expect(preview.textContent).toContain('***');
    expect(preview.textContent).not.toMatch(/"redacted"/);
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ api_key: '***' });
    });
  });

  it('④ 安装 202 → 轮询到 done 后再次探测', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false, auth_configured: false },
            { id: 'opencode', installed: false, auth_configured: false },
          ],
        },
      },
      { status: 202, body: { task_id: 't1' } },
      { status: 200, body: { task_id: 't1', status: 'done' } },
      { status: 200, body: PROBE },
    ]);
    render();
    userClick(await findButton('安装 Qwen Code'));
    expect(await findByText(/任务完成/)).toBeTruthy();
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url.endsWith('/qwen-code/install'),
      ),
    ).toBe(true);
    expect(calls.some((c) => c.url.endsWith('/qwen-code/install/t1'))).toBe(
      true,
    );
    expect(
      calls.filter((c) => c.method === 'GET' && c.url.endsWith('/coding-cli'))
        .length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('⑤ 安装 failed → 展示 stderr', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 202, body: { task_id: 't2' } },
      {
        status: 200,
        body: { status: 'failed', stderr: 'npm ETARGET', exit_code: 1 },
      },
    ]);
    render();
    userClick(await findButton('安装 Qwen Code'));
    expect(await findByText('npm ETARGET')).toBeTruthy();
  });

  it('⑥ 503 → kube/embedded 文案', async () => {
    mockFetch([{ status: 503, body: { error: 'not embedded' } }]);
    render();
    expect(await findByText(/当前部署模式不支持容器内安装与配置/)).toBeTruthy();
  });

  it('⑦ 应用鸿蒙 preset → PUT 仅为 model.name，并出现需确认清单', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { ok: true } },
    ]);
    render();
    userClick(await findButton('鸿蒙 AI 开发'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ model: { name: 'qwen3.6-27b-fp8' } });
    });
    expect(await findByText(/建议清单（需人工确认/)).toBeTruthy();
    expect(getByText(/CLT 26.0.0/)).toBeTruthy();
    expect(getByText(/\/mnt\/agentteam\/toolchains\/harmony\//)).toBeTruthy();
    expect(getByText(/团队级决策/)).toBeTruthy();
  });

  it('⑦b 应用 MCU/Embedded preset → 建议清单含共享卷与架构注意', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { ok: true } },
    ]);
    render();
    userClick(await findButton('MCU / Embedded'));
    await vi.waitFor(() => {
      expect(calls.some((c) => c.method === 'PUT')).toBe(true);
    });
    expect(await findByText(/建议清单（需人工确认/)).toBeTruthy();
    expect(getByText(/\/mnt\/agentteam\/toolchains\/embedded\//)).toBeTruthy();
    expect(getByText(/useRipgrep:false/)).toBeTruthy();
  });

  it('⑧ auth_configured 且未安装 → 重装提示', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false, auth_configured: true },
            { id: 'opencode', installed: false, auth_configured: false },
          ],
        },
      },
    ]);
    render();
    expect(await findByText(/容器重建后需重新安装/)).toBeTruthy();
  });

  it('⑨ POST 403（Leader 只读）→ 整面板转只读', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 403, body: { error: 'forbidden' } },
    ]);
    render();
    userClick(await findButton('安装 Qwen Code'));
    expect(await findByText('当前角色仅可查看，不能修改编码 CLI')).toBeTruthy();
    expect(getButton('安装 Qwen Code').disabled).toBe(true);
  });

  it('⑩ POST 409 → 占用中说明', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
      { status: 409, body: { error: 'busy' } },
    ]);
    render();
    userClick(await findButton('安装 Qwen Code'));
    expect(await findByText('该 CLI 已有安装任务进行中')).toBeTruthy();
  });

  it('⑪ GET 502 → 容器不可达文案', async () => {
    mockFetch([{ status: 502, body: { error: 'unreachable' } }]);
    render();
    expect(await findByText(/无法在该 Worker 容器内执行管理命令/)).toBeTruthy();
  });

  it('⑫ settings 只读预览 + JSON 补丁并入 PUT', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      {
        status: 200,
        body: { model: { name: 'qwen3-coder' }, temperature: 0.2 },
      },
      { status: 200, body: { ok: true } },
      {
        status: 200,
        body: { model: { name: 'qwen3-coder' }, temperature: 0.2 },
      },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    const preview = await findByLabelText('当前配置只读预览');
    expect(preview.textContent).toContain('temperature');
    typeInto(
      getByLabelText<HTMLTextAreaElement>(/可选 JSON 补丁/),
      '{"mcp":{"enabled":true}}',
    );
    await nextTick();
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ mcp: { enabled: true } });
    });
  });

  it('⑬ 切换 CLI 加载失败时不串档上一份 settings', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: true, version: '0.25.0' },
            { id: 'opencode', installed: true, version: '1.0.0' },
          ],
        },
      },
      { status: 200, body: SETTINGS },
      { status: 500, body: { error: 'boom' } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    expect(await findByLabelText(/api_key/)).toBeTruthy();
    userClick(getButton('编辑 OpenCode 配置'));
    expect(await findByText('boom')).toBeTruthy();
    expect(queryByLabelText(/api_key/)).toBeNull();
    expect(queryByLabelText('当前配置只读预览')).toBeNull();
    expect(allByText('加载 settings…')).toHaveLength(0);
  });

  it('⑭ settings 404 → 占位横幅', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 404, body: { error: 'not found' } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    const banner = await findByText(/编码 CLI 管理暂不可用/);
    expect(banner.textContent).not.toMatch(/1360|#\d+/);
  });

  it('⑮ 卸载需确认后才 POST', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 202, body: { task_id: 'u1' } },
      { status: 200, body: { task_id: 'u1', status: 'done' } },
      { status: 200, body: PROBE },
    ]);
    render();
    userClick(await findButton('卸载 Qwen Code'));
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    userClick(await findButton('确认卸载'));
    expect(await findByText(/任务完成/)).toBeTruthy();
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url.endsWith('/qwen-code/install'),
      ),
    ).toBe(true);
  });

  it('⑯ POST 403 后编辑配置禁用', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 403, body: { error: 'forbidden' } },
    ]);
    render();
    userClick(await findButton('卸载 Qwen Code'));
    userClick(await findButton('确认卸载'));
    expect(await findByText('当前角色仅可查看，不能修改编码 CLI')).toBeTruthy();
    expect(getButton('编辑 Qwen Code 配置').disabled).toBe(true);
  });

  it('⑰ 未安装时场景模板禁用', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: false },
            { id: 'opencode', installed: false },
          ],
        },
      },
    ]);
    render();
    expect(await findByText(/先安装当前 CLI/)).toBeTruthy();
    expect(getButton('鸿蒙 AI 开发').disabled).toBe(true);
  });

  it('⑱ 慢请求返回后不覆盖后点开的 CLI settings', async () => {
    let releaseQwen = () => {};
    const qwenHold = new Promise<void>((resolve) => {
      releaseQwen = resolve;
    });
    const both = {
      clis: [
        { id: 'qwen-code', installed: true, version: '0.25.0' },
        { id: 'opencode', installed: true, version: '1.0.0' },
      ],
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { url } = record(input, init);
        if (url.endsWith('/coding-cli')) return fakeResponse(200, both);
        if (url.includes('qwen-code/settings')) {
          await qwenHold;
          return fakeResponse(200, SETTINGS);
        }
        if (url.includes('opencode/settings')) {
          return fakeResponse(200, { model: { name: 'opencode-model' } });
        }
        return fakeResponse(200, {});
      }),
    );
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    userClick(await findButton('编辑 OpenCode 配置'));
    const preview = await findByLabelText('当前配置只读预览');
    expect(preview.textContent).toContain('opencode-model');
    releaseQwen();
    await vi.waitFor(() => {
      expect(queryByLabelText(/api_key/)).toBeNull();
    });
    expect(getByLabelText('当前配置只读预览').textContent).toContain(
      'opencode-model',
    );
  });

  it('⑲ JSON 补丁含脱敏占位则拒绝 PUT', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    await findByLabelText('当前配置只读预览');
    typeInto(
      getByLabelText<HTMLTextAreaElement>(/可选 JSON 补丁/),
      '{"api_key":{"redacted":true,"has_value":true}}',
    );
    await nextTick();
    userClick(getButton('保存配置'));
    expect(await findByText(/补丁不能包含脱敏占位/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('⑳ 通用 Coding 空补丁不发 PUT', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render();
    userClick(await findButton('通用 Coding（最小形态）'));
    expect(await findByText(/已套用 通用 Coding/)).toBeTruthy();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
});

describe('CodingCLI QwenCode 语音模型（voiceModel，对齐插件 16.142）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('㉑ QwenCode settings 渲染「语音（Voice）」分组 + 字段，触控 ≥44', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    const input = await findByLabelText('语音模型');
    expect(getByText('语音（Voice）')).toBeTruthy();
    expect(getByText(/语音模型 \/ Voice model/)).toBeTruthy();
    expect(input.getAttribute('placeholder')).toBe('留空使用 CLI 默认');
    // 触控目标 44px（h-11），窄屏 w-full + min-w-0 不横溢
    expect(input.classList.contains('h-11')).toBe(true);
    expect(input.classList.contains('w-full')).toBe(true);
    expect(input.classList.contains('min-w-0')).toBe(true);
  });

  it('㉒ 输入语音模型 → PUT body 含顶层 voiceModel', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
      { status: 200, body: { ok: true } },
      {
        status: 200,
        body: {
          model: { name: 'qwen3-coder' },
          voiceModel: 'qwen-voice-tts-1',
        },
      },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    typeInto(await findByLabelText('语音模型'), 'qwen-voice-tts-1');
    await nextTick();
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ voiceModel: 'qwen-voice-tts-1' });
    });
    await vi.waitFor(() =>
      expect(getByLabelText('语音模型').value).toBe('qwen-voice-tts-1'),
    );
  });

  it('㉓ 已有值回填；清空 → 空串清除覆盖（merge 无删键语义）', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      {
        status: 200,
        body: { model: { name: 'qwen3-coder' }, voiceModel: 'old-voice' },
      },
      { status: 200, body: { ok: true } },
      { status: 200, body: { model: { name: 'qwen3-coder' }, voiceModel: '' } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    const input = await findByLabelText('语音模型');
    expect(input.value).toBe('old-voice');
    typeInto(input, '');
    await nextTick();
    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      // controller settings PUT 只深合并、不删键：空串=清除覆盖（插件 16.142 同口径）
      expect(putBody()).toEqual({ voiceModel: '' });
    });
  });

  it('㉔ 从未设置过 + 留空 → 不写空值、payload 无 voiceModel 键', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render();
    userClick(await findButton('编辑 Qwen Code 配置'));
    const input = await findByLabelText('语音模型');
    expect(input.value).toBe('');
    userClick(getButton('保存配置'));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThanOrEqual(2));
    // 无实际改动 → 不 PUT；即使 PUT，body 也不会带空 voiceModel
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });

  it('㉕ OpenCode / Qoder 编辑配置不显示语音分组', async () => {
    mockFetch([
      {
        status: 200,
        body: {
          clis: [
            { id: 'qwen-code', installed: true, version: '0.25.0' },
            { id: 'opencode', installed: true, version: '1.0.0' },
            { id: 'qoder', installed: true, version: '1.2.3' },
          ],
        },
      },
      { status: 200, body: { model: { name: 'opencode-model' } } },
      { status: 200, body: { model: { name: 'qoder-model' } } },
    ]);
    render();
    userClick(await findButton('编辑 OpenCode 配置'));
    await vi.waitFor(() =>
      expect(getByLabelText('当前配置只读预览').textContent).toContain(
        'opencode-model',
      ),
    );
    expect(allByText('语音（Voice）')).toHaveLength(0);
    expect(queryByLabelText('语音模型')).toBeNull();

    userClick(getButton('编辑 Qoder 配置'));
    await vi.waitFor(() =>
      expect(getByLabelText('当前配置只读预览').textContent).toContain(
        'qoder-model',
      ),
    );
    expect(allByText('语音（Voice）')).toHaveLength(0);
    expect(queryByLabelText('语音模型')).toBeNull();
  });

  // CodingCLI 桥的唯一入口：QwenCode 卡展开、且 Worker 是 qwenpaw 运行时。
  it('㉖ qwenpaw + QwenCode 卡展开 → 显示「QwenPaw × QwenCode 桥」', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render({ runtime: 'qwenpaw' });
    expect(await findByLabelText('QwenPaw × QwenCode 桥')).toBeTruthy();
  });

  it('㉗ 非 qwenpaw 运行时 → QwenCode 卡内不渲染桥栏', async () => {
    mockFetch([{ status: 200, body: PROBE }]);
    render({ runtime: 'openclaw' });
    await findByText('编码 CLI（探测 / 安装 / 配置）');
    expect(queryByLabelText('QwenPaw × QwenCode 桥')).toBeNull();
  });
});

describe('CodingCLI 模型名候选（与 Worker 模型编辑同源）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('模型名有别名候选，且仍可自由输入', async () => {
    mockFetch([
      { status: 200, body: PROBE },
      { status: 200, body: { model: { name: 'qwen3-coder' } } },
    ]);
    render({ modelAliases: ['qwen3.5-plus', 'team-chat'] });
    userClick(await findButton('编辑 Qwen Code 配置'));

    const field = await findByLabelText('模型名');
    expect(field.value).toBe('qwen3-coder');

    field.dispatchEvent(new FocusEvent('focus'));
    await nextTick();
    const listboxes = queryAll('[role="listbox"]');
    expect(listboxes).toHaveLength(1);
    expect(
      [...(listboxes[0]?.querySelectorAll('[role="option"]') ?? [])].map(
        (option) => option.textContent,
      ),
    ).toEqual(['qwen3.5-plus', 'team-chat']);

    typeInto(field, 'custom-cli-model');
    await nextTick();
    expect(field.value).toBe('custom-cli-model');

    userClick(getButton('保存配置'));
    await vi.waitFor(() => {
      expect(putBody()).toEqual({ model: { name: 'custom-cli-model' } });
    });
  });
});
