import type {
  MillforgeBuildResult,
  MillforgeIndex,
  MillforgePack,
  TeamModulesResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MillforgeDialog from './millforge-dialog.vue';

// 原版 millforge-dialog.test.tsx 的逐条转写（16 条，6 组，一条不少）。
// 与原版的写法差异（断言内容不变）：
// - 原版把 shadcn Select 替换成原生 <select> 再读 `.value` / `.options`；这里用
//   真实的 Select 封装：点开触发器，读弹层里 `[role=option]` 的 data-value 与
//   aria-selected（见 selectState）。
// - testing-library 的 getByText / getByLabelText / getByRole 换成下面几个等价的
//   小工具（同样要求「恰好一个」）。
// - hooks 的假实现返回 `{ data: ref(...) }`（vue-query 的返回形态）。

const mocks = vi.hoisted(() => ({
  api: {
    getMillforgeSource: vi.fn(),
    putMillforgeSource: vi.fn(),
    importMillforgePack: vi.fn(),
    getMillforgePacks: vi.fn(),
    getMillforgePackFile: vi.fn(),
    compileMillforge: vi.fn(),
    preflightMillforgeSouls: vi.fn(),
    injectMillforge: vi.fn(),
    rollbackMillforgeSoul: vi.fn(),
    promptMillforge: vi.fn(),
    parseMillforgeTeamJson: vi.fn(),
    getMillforgeInjections: vi.fn(),
    getMillforgeIndex: vi.fn(),
    getTeamModules: vi.fn(),
    getWorkerPlugins: vi.fn(),
    getManagerPlugins: vi.fn(),
    installTeamModule: vi.fn(),
    installWorkerPlugin: vi.fn(),
    installManagerPlugin: vi.fn(),
  },
}));

vi.mock('@/lib/agentteams-api', () => ({ agentteamsApi: mocks.api }));

vi.mock('@/hooks/use-agentteams-teams', async () => {
  const { ref } = await import('vue');
  return { useTeams: () => ({ data: ref([teamFixture]) }) };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref(workersFixture) }) };
});
vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref } = await import('vue');
  return { useManagers: () => ({ data: ref([]) }) };
});

vi.mock('@/core/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

function worker(
  name: string,
  patch: Partial<WorkerResponse> = {},
): WorkerResponse {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team: 'alpha',
    role: 'worker',
    skills: [],
    mcpServers: [],
    ...patch,
  } as unknown as WorkerResponse;
}

const teamFixture = {
  name: 'alpha',
  teamName: 'Alpha',
  phase: 'Active',
  description: '',
  admin: null,
  humanMembers: [],
  leaderName: 'lead',
  leaderHeartbeat: null,
  workerIdleTimeout: '720m',
  teamRoomID: '!team:server',
  leaderDMRoomID: '!dm:server',
  leaderReady: true,
  readyWorkers: 3,
  totalWorkers: 3,
  message: '',
  peerMentions: true,
  workerNames: ['w1', 'w2'],
  workerExposedPorts: {},
} as unknown as TeamResponse;

const workersFixture = [
  worker('lead', { role: 'team_leader' }),
  worker('w1'),
  worker('w2'),
];

const packFixture: MillforgePack = {
  pack: 'millforge',
  meta: {
    url: 'https://github.com/LUOSENGWA/millforge.git',
    ref: 'main',
    commit: 'abcdef1234567',
    imported_at: '2026-11-08T00:00:00Z',
  },
  index: {
    skeletons: [],
    industry: [],
    domain: [],
    fragments: [],
    teams: [],
  },
  parse_error: null,
};

const buildFixture: MillforgeBuildResult = {
  ok: true,
  build_id: 'b-1',
  pack: 'millforge',
  team: 'alpha',
  lang: 'zh',
  source: 'template',
  roles: [
    {
      role: 'lead-role',
      kind: 'leader',
      lines: 100,
      budget: 200,
      budget_ok: true,
      soul_sha256: 'a'.repeat(64),
      soul: '# LEAD SOUL',
    },
    {
      role: 'worker-role',
      kind: 'worker',
      lines: 90,
      budget: 200,
      budget_ok: true,
      soul_sha256: 'b'.repeat(64),
      soul: '# WORKER SOUL',
    },
  ],
  fragments: ['core/baseline'],
  spawn_specs: [],
  provenance: { millforge: true },
};

const moduleIndexFixture: MillforgeIndex = {
  schema: 1,
  channel: 'beta',
  source: 'github',
  repo: 'LUOSENGWA/millforge',
  fetched_at: '2026-11-08T00:00:00Z',
  modules: {
    teamharness: {
      kind: 'plugin',
      latest: '0.2.0',
      versions: {
        '0.1.0': { artifacts: [{ name: 'a.zip', sha256: 'a' }] },
        '0.2.0': { artifacts: [{ name: 'b.zip', sha256: 'b' }] },
      },
    },
    'up-to-date-mod': {
      kind: 'plugin',
      latest: '1.0.0',
      versions: { '1.0.0': { artifacts: [{ name: 'c.zip', sha256: 'c' }] } },
    },
    'inconsistent-mod': {
      kind: 'plugin',
      latest: '0.2.0',
      versions: {
        '0.1.0': { artifacts: [{ name: 'd.zip', sha256: 'd' }] },
        '0.2.0': { artifacts: [{ name: 'e.zip', sha256: 'e' }] },
      },
    },
    // CodingCLI 桥在索引里出现（真实 index 就这样），但千锻模块面必须过滤掉。
    'qwenpaw-qwencode-bridge': {
      kind: 'plugin',
      pluginId: 'qwen-code-bridge',
      latest: '0.3.0',
      versions: {
        '0.3.0': {
          artifacts: [
            { name: 'qwenpaw-qwencode-bridge-0.3.0.zip', sha256: 'f' },
          ],
        },
      },
    },
  },
};

const teamModulesFixture: TeamModulesResponse = {
  team: 'alpha',
  modules: [
    {
      module: 'teamharness',
      versions: { '0.1.0': 1 },
      consistent: true,
      members: [{ worker: 'w1', version: '0.1.0', loaded: true }],
    },
    {
      module: 'up-to-date-mod',
      versions: { '1.0.0': 1 },
      consistent: true,
      members: [],
    },
    {
      module: 'inconsistent-mod',
      versions: { '0.1.0': 1, '0.2.0': 1 },
      consistent: false,
      members: [
        { worker: 'w1', version: '0.1.0', loaded: true },
        { worker: 'w2', version: '0.2.0', loaded: true },
      ],
    },
    // 已装注册表里也可能出现桥（团队装了它）；千锻模块面同样不得渲染。
    {
      module: 'qwenpaw-qwencode-bridge',
      versions: { '0.2.0': 1 },
      consistent: true,
      members: [{ worker: 'w1', version: '0.2.0', loaded: true }],
    },
  ],
};

const wrappers: Array<{ unmount: () => void }> = [];

async function renderDialog(
  overrides: {
    canInstall?: boolean;
    modelAliases?: string[];
    onInjected?: () => void;
  } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  wrappers.push(
    mount(MillforgeDialog, {
      attachTo: document.body,
      props: {
        open: true,
        team: teamFixture,
        workers: workersFixture,
        canInstall: overrides.canInstall ?? true,
        modelAliases: overrides.modelAliases,
        'onUpdate:open': () => {},
        onInjected: overrides.onInjected,
      },
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  // 弹层挂载是异步的（Portal）；等它落定再查询。
  await settle();
}

type Matcher = RegExp | string;

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function matches(text: string, matcher: Matcher): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

/** 元素自己的文本（直接子文本节点拼起来）——与 testing-library 的 getByText 同口径。 */
function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join(''),
  );
}

function allByText(matcher: Matcher, root: ParentNode = document): Element[] {
  return [...root.querySelectorAll('*')].filter((el) => {
    const text = ownText(el);
    return text.length > 0 && matches(text, matcher);
  });
}

/** 等价 getByText：恰好一个，否则抛错。 */
function getByText(matcher: Matcher, root: ParentNode = document): Element {
  const found = allByText(matcher, root);
  if (found.length !== 1) {
    throw new Error(`按文本 ${String(matcher)} 找到 ${found.length} 个元素`);
  }
  return found[0] as Element;
}

/** 等价 findByText：轮询到恰好出现一个。 */
function findByText(
  matcher: Matcher,
  options: { timeout?: number } = {},
): Promise<Element> {
  return vi.waitFor(() => getByText(matcher), options);
}

/** 等价 getByLabelText：aria-label 或 `<label for>` 关联到的控件，恰好一个。 */
function getByLabel<T extends HTMLElement = HTMLElement>(text: string): T {
  const found = new Set<HTMLElement>();
  for (const el of queryAll('[aria-label]')) {
    if (el.getAttribute('aria-label') === text) found.add(el);
  }
  for (const label of queryAll<HTMLLabelElement>('label')) {
    if (norm(label.textContent) !== text || !label.htmlFor) continue;
    const control = document.querySelector<HTMLElement>(
      `[id="${label.htmlFor}"]`,
    );
    if (control) found.add(control);
  }
  if (found.size !== 1) {
    throw new Error(`按标签「${text}」找到 ${found.size} 个控件`);
  }
  return [...found][0] as T;
}

function findByLabel<T extends HTMLElement = HTMLElement>(
  text: string,
): Promise<T> {
  return vi.waitFor(() => getByLabel<T>(text));
}

/** 等价 getByRole('button', { name })：可访问名 = aria-label，否则取文字。 */
function getButton(
  name: Matcher,
  root: ParentNode = document,
): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].filter(
    (el) =>
      (el.getAttribute('role') ?? 'button') === 'button' &&
      matches(el.getAttribute('aria-label') ?? norm(el.textContent), name),
  );
  if (found.length !== 1) {
    throw new Error(`按名字 ${String(name)} 找到 ${found.length} 个按钮`);
  }
  return found[0] as HTMLButtonElement;
}

function getByTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  return must<T>(`[data-testid="${id}"]`);
}

function findByTestId<T extends HTMLElement = HTMLElement>(
  id: string,
): Promise<T> {
  return vi.waitFor(() => getByTestId<T>(id));
}

/**
 * 等价原版 `expect(await screen.findBy…()).toBeInTheDocument()`：
 * 等到异步查到的元素出现，并断言它确实挂在文档里。
 */
async function expectConnected(found: Promise<Element>) {
  const el = await found;
  expect(el.isConnected).toBe(true);
}

function tabButton(name: string): HTMLElement {
  const found = queryAll('[role="tab"]').find(
    (el) => norm(el.textContent) === name,
  );
  if (!found) throw new Error(`找不到 tab：${name}`);
  return found;
}

async function switchTab(name: string) {
  userClick(tabButton(name));
  await settle(0);
}

/** pack 自动选中是异步的：编译按钮 enabled 才代表 core.pack 已就位。 */
async function waitForCompileReady() {
  const button = getByTestId<HTMLButtonElement>('millforge-compile');
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  return button;
}

/**
 * 读一个 Select 的候选项与当前值（等价原版对原生 select 的 `.options` / `.value`）：
 * 点开触发器 → 读它控制的 listbox 里的条目 → 再点一次收起。
 */
async function selectState(trigger: HTMLElement) {
  userClick(trigger);
  await settle();
  const listbox = must(`[id="${trigger.getAttribute('aria-controls') ?? ''}"]`);
  const options = [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  const state = {
    texts: options.map((option) => norm(option.textContent)),
    value:
      options.find((option) => option.getAttribute('aria-selected') === 'true')
        ?.dataset.value ?? '',
    values: options.map((option) => option.dataset.value),
  };
  userClick(trigger);
  await settle();
  return state;
}

async function selectTexts(trigger: HTMLElement) {
  const state = await selectState(trigger);
  return state.texts;
}

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      disconnect() {}
      observe() {}
      unobserve() {}
    },
  );
  Object.values(mocks.api).forEach((mock) => mock.mockReset());
  mocks.api.getMillforgeSource.mockResolvedValue({
    kind: 'github',
    repo: 'LUOSENGWA/millforge',
    custom_url: '',
    resolved_url: 'https://github.com/LUOSENGWA/millforge.git',
  });
  mocks.api.putMillforgeSource.mockResolvedValue({
    kind: 'github',
    repo: 'LUOSENGWA/millforge',
    custom_url: '',
    resolved_url: 'https://github.com/LUOSENGWA/millforge.git',
  });
  mocks.api.getMillforgePacks.mockResolvedValue({ packs: [packFixture] });
  mocks.api.getMillforgeInjections.mockResolvedValue({ injections: [] });
  mocks.api.getMillforgeIndex.mockResolvedValue(moduleIndexFixture);
  mocks.api.getTeamModules.mockResolvedValue(teamModulesFixture);
  mocks.api.getWorkerPlugins.mockResolvedValue([]);
  mocks.api.getManagerPlugins.mockResolvedValue([]);
  mocks.api.compileMillforge.mockResolvedValue(buildFixture);
  mocks.api.preflightMillforgeSouls.mockResolvedValue({
    build_id: 'b-1',
    targets: [],
    conflict_count: 0,
  });
  mocks.api.injectMillforge.mockResolvedValue({
    ok: true,
    partial: false,
    build_id: 'b-1',
    team: 'alpha',
    souls: [
      {
        worker: 'lead',
        role_id: 'lead-role',
        status: 'ok',
        verified: true,
        mode: 'apply',
      },
      {
        worker: 'w1',
        role_id: 'worker-role',
        status: 'ok',
        verified: true,
        mode: 'apply',
      },
    ],
    created: [],
    core_skill: { status: 'skipped' },
  });
  mocks.api.installTeamModule.mockResolvedValue({ updated: ['w1', 'w2'] });
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('MillforgeDialog · 四 tab 骨架', () => {
  it('标题带团队名，四个 tab 可切换', async () => {
    await renderDialog();
    expect(getByText('千锻 — alpha').isConnected).toBe(true);
    for (const name of ['注入', '自定义团队', '模块更新', '注入历史']) {
      expect(tabButton(name).isConnected).toBe(true);
    }
    await switchTab('自定义团队');
    await expectConnected(findByLabel('LLM 返回的 JSON'));
    await switchTab('注入历史');
    await expectConnected(findByText('注入历史（最近 50 条）'));
  });
});

describe('MillforgeDialog · 注入 tab', () => {
  it('编译 → mapping 按团队 leader/worker 预填 → 注入调用正确 API 并刷新抽屉', async () => {
    const onInjected = vi.fn();
    await renderDialog({ onInjected });

    await expectConnected(findByText('模板包（pack）'));
    userClick(await waitForCompileReady());
    await vi.waitFor(() =>
      expect(mocks.api.compileMillforge).toHaveBeenCalledWith({
        pack: 'millforge',
        team: 'alpha',
        lang: 'zh',
        template: {
          team_combo: undefined,
          industry: undefined,
          domains: [],
          members: { leader: 1, workers: 2, critic: 0 },
        },
      }),
    );

    await expectConnected(findByText(/LEAD SOUL/));
    expect(getByText(/编译预览（build b-1/).isConnected).toBe(true);

    const leadSelect = await selectState(
      must('[data-testid="millforge-mapping-lead-role"] [role="combobox"]'),
    );
    const workerSelect = await selectState(
      must('[data-testid="millforge-mapping-worker-role"] [role="combobox"]'),
    );
    expect(leadSelect.value).toBe('lead');
    expect(workerSelect.value).toBe('w1');

    userClick(getByTestId('millforge-inject'));
    await vi.waitFor(() =>
      expect(mocks.api.injectMillforge).toHaveBeenCalledWith({
        build_id: 'b-1',
        team: 'alpha',
        mapping: { 'lead-role': 'lead', 'worker-role': 'w1' },
        create_workers: [],
        core_skill: false,
        apply_soul: true,
        overwrite: false,
      }),
    );
    expect(mocks.api.preflightMillforgeSouls).toHaveBeenCalledWith('b-1', {
      'lead-role': 'lead',
      'worker-role': 'w1',
    });
    await expectConnected(findByText('注入结果（全部成功）'));
    await vi.waitFor(() => expect(onInjected).toHaveBeenCalled());
  });

  it('SOUL 冲突时先确认覆盖，overwrite=true 再注入', async () => {
    mocks.api.preflightMillforgeSouls.mockResolvedValue({
      build_id: 'b-1',
      conflict_count: 1,
      targets: [
        {
          worker: 'lead',
          role_id: 'lead-role',
          state: 'differs',
          prev_len: 10,
          prev_head: 'old soul',
        },
      ],
    });
    await renderDialog();
    await findByText('模板包（pack）');
    userClick(await waitForCompileReady());
    await findByText(/LEAD SOUL/);
    userClick(getByTestId('millforge-inject'));

    await expectConnected(findByText('现有 SOUL 将被覆盖'));
    expect(mocks.api.injectMillforge).not.toHaveBeenCalled();
    userClick(getButton('覆盖并注入'));
    await vi.waitFor(() =>
      expect(mocks.api.injectMillforge).toHaveBeenCalledWith(
        expect.objectContaining({ overwrite: true }),
      ),
    );
  });

  it('源/包端点 404/405 → 注入 tab 显示控制器不支持', async () => {
    mocks.api.getMillforgeSource.mockRejectedValue(
      new ApiError('API Error 404: not found', 404, '/millforge/source'),
    );
    mocks.api.getMillforgePacks.mockRejectedValue(
      new ApiError(
        'API Error 405: method not allowed',
        405,
        '/millforge/packs',
      ),
    );
    await renderDialog();
    const notices = await vi.waitFor(() => {
      const found = allByText(/控制器不支持该千锻端点/);
      if (found.length === 0) throw new Error('还没出现「控制器不支持」提示');
      return found;
    });
    expect(notices.length).toBeGreaterThan(0);
  });

  it('编译 422 → 展示分段错误', async () => {
    mocks.api.compileMillforge.mockRejectedValue(
      new ApiError(
        'API Error 422: {"stage":"compile","error":"boom","stderr_tail":"line1"}',
        422,
        '/millforge/compile',
      ),
    );
    await renderDialog();
    await findByText('模板包（pack）');
    userClick(await waitForCompileReady());
    await expectConnected(findByText('编译失败'));
    expect(getByText(/编译失败（compile）：boom/).isConnected).toBe(true);
  });
});

describe('MillforgeDialog · 自定义团队 tab', () => {
  it('生成提示词 / 校验 JSON / 编译 team_json 调用正确 API', async () => {
    mocks.api.promptMillforge.mockResolvedValue({
      ok: true,
      pack: 'millforge',
      prompt: 'PROMPT-BODY',
    });
    mocks.api.parseMillforgeTeamJson.mockResolvedValue({
      ok: true,
      team: { name: 'custom', roles: [{ role: 'a' }, { role: 'b' }] },
    });
    await renderDialog();
    await switchTab('自定义团队');

    typeInto(
      getByLabel<HTMLTextAreaElement>('最痛的 3 个问题（必填）'),
      '联调环境不稳',
    );
    await vi.waitFor(() =>
      expect(getByTestId<HTMLButtonElement>('millforge-prompt').disabled).toBe(
        false,
      ),
    );
    userClick(getByTestId('millforge-prompt'));
    await vi.waitFor(() =>
      expect(mocks.api.promptMillforge).toHaveBeenCalledWith('millforge', {
        members: '',
        task_types: '',
        runtime: '',
        pains: '联调环境不稳',
        team_name: '',
      }),
    );
    await expectConnected(findByText('PROMPT-BODY'));

    typeInto(
      getByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'),
      '{"name":"custom"}',
    );
    await settle(0);
    userClick(getByTestId('millforge-parse'));
    await vi.waitFor(() =>
      expect(mocks.api.parseMillforgeTeamJson).toHaveBeenCalledWith(
        'millforge',
        '{"name":"custom"}',
      ),
    );
    await expectConnected(findByText(/校验通过（2 个角色）/));

    userClick(getByTestId('millforge-compile-json'));
    await vi.waitFor(() =>
      expect(mocks.api.compileMillforge).toHaveBeenCalledWith(
        expect.objectContaining({
          team: 'alpha',
          team_json: { name: 'custom', roles: [{ role: 'a' }, { role: 'b' }] },
        }),
      ),
    );
  });

  it('校验失败逐项列出字段错误', async () => {
    mocks.api.parseMillforgeTeamJson.mockResolvedValue({
      ok: false,
      errors: [{ path: 'roles.0.role', message: 'required' }],
    });
    await renderDialog();
    await switchTab('自定义团队');
    typeInto(getByLabel<HTMLTextAreaElement>('LLM 返回的 JSON'), '{}');
    await vi.waitFor(() =>
      expect(getByTestId<HTMLButtonElement>('millforge-parse').disabled).toBe(
        false,
      ),
    );
    userClick(getByTestId('millforge-parse'));
    await expectConnected(findByText('roles.0.role — required'));
  });
});

describe('MillforgeDialog · 注入历史 tab', () => {
  it('历史列表展示状态/团队/时间', async () => {
    mocks.api.getMillforgeInjections.mockResolvedValue({
      injections: [
        {
          id: 'i-1',
          at: '2026-11-08T10:00:00Z',
          build_id: 'b-1',
          team: 'alpha',
          partial: true,
          souls: [{ role_id: 'r', status: 'ok' }],
          created: [],
          core_skill: { status: 'skipped' },
        },
      ],
    });
    await renderDialog();
    await switchTab('注入历史');
    await expectConnected(findByText('部分失败'));
    expect(allByText('alpha').length).toBeGreaterThan(0);
    expect(getByText('1/1').isConnected).toBe(true);
  });

  it('历史读取失败可重试（其它 tab 不受影响）', async () => {
    mocks.api.getMillforgeInjections.mockRejectedValueOnce(
      new ApiError('API Error 502: down', 502, '/millforge/injections'),
    );
    await renderDialog();
    await switchTab('注入历史');
    await expectConnected(findByText(/注入历史读取失败/));
    mocks.api.getMillforgeInjections.mockResolvedValue({
      injections: [],
    });
    userClick(getButton('重试'));
    await expectConnected(findByText('暂无注入记录'));
    await switchTab('注入');
    expect(getByTestId('millforge-compile').isConnected).toBe(true);
  });
});

describe('MillforgeDialog · 模块更新 tab', () => {
  it('团队面默认当前团队；状态标签 + 版本下拉 + 单按钮安装', async () => {
    await renderDialog();
    await switchTab('模块更新');

    const row = await findByTestId('module-row-teamharness');
    expect(getByText('可更新', row).isConnected).toBe(true);
    const versionSelect = await selectState(
      must('[data-testid="module-row-teamharness"] [role="combobox"]'),
    );
    expect(versionSelect.values).toEqual(['0.2.0', '0.1.0']);
    expect(versionSelect.value).toBe('0.2.0');

    const latestRow = getByTestId('module-row-up-to-date-mod');
    expect(getByText('已是最新', latestRow).isConnected).toBe(true);

    const inconsistentRow = getByTestId('module-row-inconsistent-mod');
    expect(getByText('版本不一致', inconsistentRow).isConnected).toBe(true);

    userClick(getButton(/更新/, row));
    await expectConnected(findByText(/更新 teamharness/));
    userClick(getButton('确认更新'));
    await vi.waitFor(() =>
      expect(mocks.api.installTeamModule).toHaveBeenCalledWith(
        'alpha',
        'teamharness',
        {
          module: 'teamharness',
          source: 'github',
          channel: 'beta',
          version: '0.2.0',
        },
      ),
    );
  });

  it('index 404 → 显示控制器不支持，其它 tab 仍可用', async () => {
    mocks.api.getMillforgeIndex.mockRejectedValue(
      new ApiError('API Error 404: not found', 404, '/millforge/index'),
    );
    await renderDialog();
    await switchTab('模块更新');
    await expectConnected(findByText('控制器不支持', { timeout: 4000 }));
    await switchTab('注入');
    expect(getByTestId('millforge-compile').isConnected).toBe(true);
  });

  it('非管理员只看不装', async () => {
    await renderDialog({ canInstall: false });
    await switchTab('模块更新');
    const row = await findByTestId('module-row-teamharness');
    expect(getButton(/更新/, row).disabled).toBe(true);
    expect(getByText('更新需要管理员（L1）权限。', row).isConnected).toBe(true);
  });

  it('千锻模块面不渲染 CodingCLI 桥（索引与已装列表都过滤）', async () => {
    await renderDialog();
    await switchTab('模块更新');

    // 其它模块照常渲染，说明列表本身是好的（不是整表为空导致假阴性）。
    await expectConnected(findByTestId('module-row-teamharness'));

    expect(
      query('[data-testid="module-row-qwenpaw-qwencode-bridge"]'),
    ).toBeNull();
    expect(allByText('qwenpaw-qwencode-bridge')).toHaveLength(0);
    expect(allByText('qwen-code-bridge')).toHaveLength(0);
    // 已装但被过滤的模块也不该落进「索引外的已安装模块（只读）」兜底列表。
    expect(allByText('索引外的已安装模块（只读）')).toHaveLength(0);
  });
});

describe('MillforgeDialog · 枚举/模型字段控件形态', () => {
  it('发布通道是 Select（非自由输入框）', async () => {
    await renderDialog();
    await switchTab('模块更新');

    const panel = await findByTestId('millforge-modules-tab');
    const channel = [
      ...panel.querySelectorAll<HTMLElement>('[role="combobox"]'),
    ][0] as HTMLElement;
    // 原版断言它是原生 SELECT（Select 被替换成原生控件）；这里是真实 Select 封装的
    // 触发器按钮——同一个意思：是下拉选择，不是可输入的文本框。
    expect(channel.tagName).toBe('BUTTON');
    expect(channel.dataset.slot).toBe('select-trigger');
    expect(channel.getAttribute('aria-label')).toBe('发布通道');
    expect(await selectTexts(channel)).toEqual(['alpha', 'beta', 'stable']);
    expect(
      queryAll('input, textarea').filter(
        (el) => el.getAttribute('aria-label') === '发布通道',
      ),
    ).toHaveLength(0);
  });

  it('自定义团队的运行时给候选且可自由输入', async () => {
    await renderDialog();
    await switchTab('自定义团队');

    const runtime = await findByLabel<HTMLInputElement>('运行时（选填）');
    expect(runtime.tagName).toBe('INPUT');
    runtime.dispatchEvent(new FocusEvent('focus'));
    await settle(0);
    expect(
      queryAll('[role="option"]').map((option) => norm(option.textContent)),
    ).toEqual(['openclaw', 'hermes', 'qwenpaw', 'deepseek-harness']);

    typeInto(runtime, 'custom-runtime');
    await settle(0);
    expect(runtime.value).toBe('custom-runtime');
  });

  it('新建 Worker 行的模型字段有别名候选，也可自由输入', async () => {
    await renderDialog({ modelAliases: ['qwen3.5-plus', 'team-chat'] });
    await expectConnected(findByText('模板包（pack）'));
    userClick(await waitForCompileReady());
    await findByText(/编译预览（build b-1/);

    userClick(getButton('新建 Worker 并注入'));
    const model = await findByLabel<HTMLInputElement>('模型（lead-role）');
    model.dispatchEvent(new FocusEvent('focus'));
    await settle(0);

    const listboxes = queryAll('[role="listbox"]');
    expect(listboxes).toHaveLength(1);
    expect(
      [
        ...(listboxes[0] as HTMLElement).querySelectorAll('[role="option"]'),
      ].map((option) => norm(option.textContent)),
    ).toEqual(['qwen3.5-plus', 'team-chat']);

    typeInto(model, 'custom-alias');
    await settle(0);
    expect(model.value).toBe('custom-alias');
  });
});
