import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { VueWrapper } from '@vue/test-utils';

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  keydown,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { hashForSection, roomHash } from '@/lib/nav-hash';
import { fetchWorkerDetail, invalidateWorkerDetail } from '@/lib/worker-detail';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerDetailPanel from './worker-detail-panel.vue';
import WorkerDrawer from './worker-drawer.vue';

// 原版 worker-drawer.test.tsx 测的是「抽屉壳 + 详情面板」整体；抽屉壳自己的
// 单测在 worker-drawer.test.ts（替身面板）。这里沿用原版做法：真实抽屉 +
// 真实面板，把各叶子面板换成替身并计数挂载次数。

interface StubOptions {
  emits?: string[];
  onMount?: (props: Record<string, unknown>) => void;
  props?: string[];
  text: (props: Record<string, unknown>) => string;
}

const hoisted = vi.hoisted(() => {
  const mounts = {
    surface: {} as Record<string, number>,
    qwenpaw: 0,
    mcp: 0,
    tools: 0,
    skills: 0,
    channels: 0,
    approval: 0,
    coding: 0,
    workspace: 0,
    env: 0,
    llm: 0,
    plugins: 0,
    checkpoints: 0,
    chats: 0,
  };
  const detailState = { worker: null as unknown };
  const setHash = vi.fn();
  async function stub(name: string, options: StubOptions) {
    const { defineComponent, h } = await import('vue');
    return {
      default: defineComponent({
        name,
        inheritAttrs: false,
        props: options.props ?? [],
        emits: options.emits ?? [],
        setup(props, { emit }) {
          options.onMount?.(props);
          return () =>
            h(
              'div',
              { 'data-stub': name, 'data-stub-props': JSON.stringify(props) },
              [
                options.text(props),
                ...(options.emits ?? []).map((event) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      onClick: () =>
                        event.startsWith('update:')
                          ? emit(event, false)
                          : emit(event),
                    },
                    `emit-${name}-${event}`,
                  ),
                ),
              ],
            );
        },
      }),
    };
  }
  return { detailState, mounts, setHash, stub };
});

const { detailState, mounts } = hoisted;

vi.mock('@/lib/worker-detail', () => ({
  fetchWorkerDetail: vi.fn(async () => hoisted.detailState.worker),
  invalidateWorkerDetail: vi.fn(),
}));
vi.mock('@/hooks/use-now-tick', async () => {
  const { ref } = await import('vue');
  return { useNowTick: () => ref(0) };
});
vi.mock('@/hooks/use-agentteams-worker-skills', async () => {
  const { ref } = await import('vue');
  return {
    useWorkerSkills: () => ({ data: ref(['disk-skill']) }),
    useUploadWorkerSkill: () => ({ mutateAsync: vi.fn(), isPending: false }),
  };
});
vi.mock('@/core/router-bridge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/core/router-bridge')>()),
  setHash: hoisted.setHash,
}));

vi.mock('./worker-runtime-config-surface.vue', () =>
  hoisted.stub('surface', {
    props: ['bucket', 'canWrite', 'runtime', 'workerName'],
    emits: ['changed'],
    onMount: (props) => {
      const bucket = (props.bucket as string | undefined) ?? 'config';
      hoisted.mounts.surface[bucket] =
        (hoisted.mounts.surface[bucket] ?? 0) + 1;
    },
    text: (props) =>
      `surface-${(props.bucket as string | undefined) ?? 'config'}`,
  }),
);
vi.mock('./qwenpaw-runtime-config-panel.vue', () =>
  hoisted.stub('qwenpaw', {
    props: ['canWrite', 'workerName'],
    emits: ['changed'],
    onMount: () => {
      hoisted.mounts.qwenpaw += 1;
    },
    text: (props) =>
      `qwenpaw-runtime-${String(props.workerName)}-${props.canWrite ? 'rw' : 'ro'}`,
  }),
);
vi.mock('./worker-tools-panel.vue', () =>
  hoisted.stub('tools', {
    props: ['runtime', 'workerName'],
    onMount: () => {
      hoisted.mounts.tools += 1;
    },
    text: () => 'tools-panel',
  }),
);
vi.mock('./worker-mcp-panel.vue', () =>
  hoisted.stub('mcp', {
    props: ['canEdit', 'worker', 'workerName', 'workerTeam'],
    emits: ['changed'],
    onMount: () => {
      hoisted.mounts.mcp += 1;
    },
    text: (props) =>
      (
        (props.worker as { mcpServers?: Array<{ name: string }> }).mcpServers ??
        []
      )
        .map((server) => server.name)
        .join(','),
  }),
);
vi.mock('./worker-skill-assign.vue', () =>
  hoisted.stub('skills', {
    props: ['worker'],
    emits: ['saved'],
    onMount: () => {
      hoisted.mounts.skills += 1;
    },
    text: () => 'skills-panel',
  }),
);
vi.mock('./worker-skill-upload-dialog.vue', () =>
  hoisted.stub('upload', {
    props: ['existingSkills', 'open', 'workerName'],
    emits: ['update:open', 'uploaded'],
    text: () => 'upload-dialog',
  }),
);
vi.mock('./worker-channels-panel.vue', () =>
  hoisted.stub('channels', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.channels += 1;
    },
    text: () => 'channels-panel',
  }),
);
vi.mock('./worker-approval-control.vue', () =>
  hoisted.stub('approval', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.approval += 1;
    },
    text: () => 'approval-panel',
  }),
);
vi.mock('./worker-coding-cli-panel.vue', () =>
  hoisted.stub('coding', {
    props: ['modelAliases', 'runtime', 'workerName'],
    emits: ['changed'],
    onMount: () => {
      hoisted.mounts.coding += 1;
    },
    text: () => 'coding-panel',
  }),
);
vi.mock('./worker-workspace-files-panel.vue', () =>
  hoisted.stub('workspace', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.workspace += 1;
    },
    text: () => 'workspace-panel',
  }),
);
vi.mock('./worker-env-card.vue', () =>
  hoisted.stub('env', {
    props: ['worker'],
    emits: ['saved'],
    onMount: () => {
      hoisted.mounts.env += 1;
    },
    text: () => 'env-panel',
  }),
);
vi.mock('./worker-llm-tuning-panel.vue', () =>
  hoisted.stub('llm', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.llm += 1;
    },
    text: () => 'llm-panel',
  }),
);
vi.mock('./worker-plugins-card.vue', () =>
  hoisted.stub('plugins', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.plugins += 1;
    },
    text: () => 'plugins-panel',
  }),
);
vi.mock('./worker-checkpoints-card.vue', () =>
  hoisted.stub('checkpoints', {
    props: ['workerName'],
    onMount: () => {
      hoisted.mounts.checkpoints += 1;
    },
    text: () => 'checkpoints-card',
  }),
);
// 原版没有替换会话面板（用例也不打开它）；这里换成替身，补测「会话」卡的入参。
vi.mock('./worker-chats-panel.vue', () =>
  hoisted.stub('chats', {
    props: ['showKindTabs', 'workerName'],
    onMount: () => {
      hoisted.mounts.chats += 1;
    },
    text: () => 'chats-panel',
  }),
);

// ── testing-library 查询的等价物（同样的归一化：trim + 折叠空白）──

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

type Matcher = RegExp | string;

function matches(matcher: Matcher, text: string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => matches(matcher, ownText(el)));
}

/** `screen.getByText`：恰好一个元素的自身文本匹配，否则抛错。 */
function getByText(matcher: Matcher): HTMLElement {
  const found = allByText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  return found[0] as HTMLElement;
}

/** `screen.findByText`。 */
function findByText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher));
}

/** `screen.getAllByRole('button', { name })`：aria-label 优先，否则取文本。 */
function allButtons(name: Matcher): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    matches(name, norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
}

/** `screen.getByRole('button', { name })`。 */
function getButton(name: Matcher): HTMLButtonElement {
  const found = allButtons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

/** `screen.findByRole('link', { name })`。 */
function findLink(name: RegExp): Promise<HTMLAnchorElement> {
  return vi.waitFor(() => {
    const found = queryAll<HTMLAnchorElement>('a').filter((el) =>
      name.test(norm(el.textContent)),
    );
    if (found.length !== 1) {
      throw new Error(
        `链接 ${String(name)} 期望命中 1 个，实际 ${found.length}`,
      );
    }
    return found[0] as HTMLAnchorElement;
  });
}

const allLinks = (name: RegExp) =>
  queryAll<HTMLAnchorElement>('a').filter((el) =>
    name.test(norm(el.textContent)),
  );

const worker = {
  name: 'worker-a',
  phase: 'Running',
  state: 'Running',
  containerManaged: true,
  model: 'gpt-5',
  // CoPaw exposes every card (legacy migration card included) and routes the
  // capability cards through the runtime surface (non-QwenPaw path).
  runtime: 'copaw',
  image: 'img:latest',
  containerState: 'running',
  matrixUserID: '@worker-a:server',
  roomID: '!room:server',
  message: '',
  team: 'team-alpha',
  role: 'worker',
  agentStatus: 'idle',
  runningTaskCount: 0,
  lastActivityAt: new Date(Date.now() - 60_000).toISOString(),
  env: { A: '1', B: '2' },
  skills: ['s1'],
  mcpServers: [{ name: 'ctx7', url: 'http://mcp', transport: 'http' }],
} as unknown as WorkerResponse;

const qwenpawWorker = {
  ...worker,
  runtime: 'qwenpaw',
} as unknown as WorkerResponse;

function patched(patch: Record<string, unknown>): WorkerResponse {
  return { ...worker, ...patch } as unknown as WorkerResponse;
}

const wrappers: VueWrapper[] = [];

function newQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

async function renderDrawerFor(target: WorkerResponse, userLevel = 3) {
  detailState.worker = target;
  const wrapper = mount(WorkerDrawer, {
    attachTo: document.body,
    props: {
      worker: target,
      'onUpdate:open': vi.fn(),
      modelOptions: [],
      userLevel,
      onChanged: vi.fn(),
    },
    global: {
      plugins: [[VueQueryPlugin, { queryClient: newQueryClient() }]],
    },
  });
  wrappers.push(wrapper);
  await settle();
  return wrapper;
}

function renderDrawer(userLevel = 3) {
  return renderDrawerFor(worker, userLevel);
}

interface PanelOptions {
  class?: string;
  modelOptions?: ModelSelectionOption[];
  onClose?: () => void;
  onDm?: (mxid: string, roomId?: string) => void;
  userLevel?: number;
}

async function renderPanel(
  target: WorkerResponse = worker,
  options: PanelOptions = {},
) {
  detailState.worker = target;
  const onChanged = vi.fn();
  const onDeleted = vi.fn();
  const { userLevel = 3, modelOptions = [], ...rest } = options;
  const wrapper = mount(WorkerDetailPanel, {
    attachTo: document.body,
    props: {
      worker: target,
      modelOptions,
      userLevel,
      onChanged,
      onDeleted,
      ...rest,
    },
    global: {
      plugins: [[VueQueryPlugin, { queryClient: newQueryClient() }]],
    },
  });
  wrappers.push(wrapper);
  await settle();
  return { onChanged, onDeleted, wrapper };
}

function stubEl(name: string): HTMLElement {
  const found = queryAll(`[data-stub="${name}"]`);
  if (found.length !== 1) {
    throw new Error(`替身 ${name} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLElement;
}

function stubProps(name: string): Record<string, unknown> {
  return JSON.parse(stubEl(name).dataset.stubProps ?? '{}') as Record<
    string,
    unknown
  >;
}

async function openCardDialog(title: string): Promise<HTMLElement> {
  userClick(getButton(title));
  await settle();
  const dialog = queryAll('[role="dialog"]').at(-1);
  if (!dialog) throw new Error(`「${title}」弹窗没有打开`);
  return dialog;
}

/** 状态区某一行的值（Row：label + value 两个 span）。 */
function rowValue(label: string): null | string {
  const labelEl = allByText(label).find(
    (el) => el.tagName === 'SPAN' && el.classList.contains('w-20'),
  );
  return labelEl ? norm(labelEl.nextElementSibling?.textContent) : null;
}

interface FetchCall {
  init?: RequestInit;
  url: string;
}
let fetchCalls: FetchCall[] = [];

function stubFetch(
  reply: (url: string) => Response | undefined = () => undefined,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      fetchCalls.push({ url, init });
      const custom = reply(url);
      if (custom) return custom;
      if (url.includes('/observability')) {
        return Response.json({ error: '仅管理员' }, { status: 403 });
      }
      return new Response('{}', { status: 404 });
    }),
  );
}

beforeEach(() => {
  mounts.surface = {};
  mounts.qwenpaw = 0;
  mounts.mcp = 0;
  mounts.tools = 0;
  mounts.skills = 0;
  mounts.channels = 0;
  mounts.approval = 0;
  mounts.coding = 0;
  mounts.workspace = 0;
  mounts.env = 0;
  mounts.llm = 0;
  mounts.plugins = 0;
  mounts.checkpoints = 0;
  mounts.chats = 0;
  fetchCalls = [];
  hoisted.setHash.mockReset();
  vi.mocked(fetchWorkerDetail).mockClear();
  vi.mocked(invalidateWorkerDetail).mockClear();
  stubFetch();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

const CARDS: Array<{ content: string; title: string }> = [
  { title: '运行配置', content: 'surface-config' },
  { title: 'MCP', content: 'surface-mcp' },
  { title: '工具', content: 'surface-tools' },
  { title: '技能', content: 'surface-skills' },
  { title: '频道', content: 'surface-channels' },
  { title: '审批模式', content: 'surface-approval' },
  { title: 'Coding CLI', content: 'coding-panel' },
  { title: '工作区文件', content: 'workspace-panel' },
  { title: '环境变量与网关', content: 'env-panel' },
  { title: 'LLM 调优', content: 'llm-panel' },
  { title: 'Worker 插件', content: 'plugins-panel' },
  {
    title: '运行时升级',
    content:
      '将运行时从 CoPaw 升级到 QwenPaw。升级前请备份持久化数据，并避免在任务执行中切换。',
  },
  { title: '检查点', content: 'checkpoints-card' },
];

describe('WorkerDrawer', () => {
  it('renders header, status and model card', async () => {
    await renderDrawer();
    expect(getByText('worker-a').isConnected).toBe(true);
    expect(getByText('成员').isConnected).toBe(true);
    expect(getByText('心跳').isConnected).toBe(true);
    expect(getByText('最近活动').isConnected).toBe(true);
    expect(getByText('在跑任务').isConnected).toBe(true);
    expect(getByText('上次运行').isConnected).toBe(true);
    expect(getByText('上次完成').isConnected).toBe(true);
    expect(allByText('gpt-5').length).toBeGreaterThanOrEqual(1);
    expect(getButton('编辑模型').isConnected).toBe(true);
  });

  it('renders every resource card as an entry point (13 cards)', async () => {
    await renderDrawer();
    expect(allButtons(/./)).not.toHaveLength(0);
    for (const card of CARDS) {
      expect(getButton(card.title).isConnected).toBe(true);
    }
    expect(getByText('2 个变量 · 模型 / MCP 网关探测').isConnected).toBe(true);
    // non-QwenPaw runtimes route the five capability cards through the surface
    expect(allByText('CoPaw 配置面（surface 驱动）')).toHaveLength(5);
  });

  it('does not mount panel content until a card is opened', async () => {
    await renderDrawer();
    expect(allByText('checkpoints-card')).toHaveLength(0);
    expect(mounts.checkpoints).toBe(0);
    expect(mounts.surface).toEqual({});
    expect(mounts.qwenpaw).toBe(0);
    expect(mounts.coding).toBe(0);
  });

  it('routes QwenPaw runtime config to the legacy panel instead of the surface', async () => {
    await renderDrawerFor(qwenpawWorker);

    userClick(getButton('运行配置'));

    const panel = await findByText('qwenpaw-runtime-worker-a-rw');
    expect(panel.isConnected).toBe(true);
    expect(mounts.qwenpaw).toBe(1);
    expect(mounts.surface).toEqual({});
  });

  it('treats an empty runtime as non-QwenPaw (surface-driven, no fake fields)', async () => {
    await renderDrawerFor(patched({ runtime: '' }));

    userClick(getButton('运行配置'));

    const panel = await findByText('surface-config');
    expect(panel.isConnected).toBe(true);
    expect(mounts.qwenpaw).toBe(0);
  });

  it.each(CARDS)(
    'opens "$title" in a dialog and closes it',
    async ({ title, content }) => {
      await renderDrawer();
      userClick(getButton(title));

      const panel = await findByText(content);
      expect(panel.isConnected).toBe(true);
      // one modal, sized for the desktop panel
      const dialog = queryAll('[role="dialog"]').at(-1);
      expect(dialog).toBeTruthy();

      userClick(getButton('关闭弹窗'));
      await vi.waitFor(() => expect(allByText(content)).toHaveLength(0));
    },
  );

  it('closes the card dialog with Escape', async () => {
    await renderDrawer();
    userClick(getButton('MCP'));
    const panel = await findByText('surface-mcp');
    expect(panel.isConnected).toBe(true);

    const dialog = queryAll('[role="dialog"]').at(-1);
    keydown(dialog as HTMLElement, 'Escape');
    await vi.waitFor(() => expect(allByText('surface-mcp')).toHaveLength(0));
  });

  it('shows delete only for L1 (dashboard level 3)', async () => {
    const wrapper = await renderDrawer(2);
    expect(allButtons(/删除/)).toHaveLength(0);
    wrapper.unmount();
    await renderDrawer(3);
    expect(getButton(/删除/).isConnected).toBe(true);
  });

  it('shows Tracing only when observability is configured', async () => {
    stubFetch((url) =>
      url.includes('/observability')
        ? Response.json({
            enabled: true,
            publicUrl: 'https://langfuse.example.com',
          })
        : undefined,
    );
    await renderDrawer(3);
    const link = await findLink(/Tracing/);
    expect(link.getAttribute('href')).toBe('https://langfuse.example.com');
  });
});

// lib/ux-adapt.test.ts「Worker 抽屉与资源大弹窗窄屏全屏 + 内容独立滚动」里
// 针对本文件的那一条断言（抽屉壳那两条归 worker-drawer）。
describe('ux-adapt：资源大弹窗内容独立滚动', () => {
  it('worker-detail-panel 源码含滚动容器 class', () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const source = fs.readFileSync(
      path.join(here, 'worker-detail-panel.vue'),
      'utf8',
    );
    expect(source).toMatch(/min-h-0 flex-1 overflow-y-auto px-5 py-4/);
  });

  it('渲染出来的弹窗正文就是这个滚动容器；弹窗桌面 960×86vh、窄屏全屏', async () => {
    await renderPanel();
    const dialog = await openCardDialog('检查点');
    const body = stubEl('checkpoints').parentElement as HTMLElement;
    expect(body.className).toBe('min-h-0 flex-1 overflow-y-auto px-5 py-4');
    for (const name of [
      'h-[86vh]',
      'w-[min(96vw,960px)]',
      'max-w-none',
      'max-sm:h-[100dvh]',
      'max-sm:w-full',
      'max-sm:rounded-none',
    ]) {
      expect(dialog.classList.contains(name)).toBe(true);
    }
  });
});

describe('WorkerDetailPanel：头部与状态区', () => {
  it('根节点 class = flex min-w-0 flex-col + 调用方 class', async () => {
    const { wrapper } = await renderPanel(worker, { class: 'min-h-0 flex-1' });
    const root = wrapper.element as HTMLElement;
    expect(root.className).toBe('flex min-w-0 flex-col min-h-0 flex-1');
  });

  it('不传 onClose 没有关闭按钮；传了才有，点击即调用', async () => {
    const first = await renderPanel();
    expect(allButtons('关闭详情面板')).toHaveLength(0);
    first.wrapper.unmount();

    const onClose = vi.fn();
    await renderPanel(worker, { onClose });
    const close = getButton('关闭详情面板');
    expect(norm(close.textContent)).toBe('关闭');
    expect(close.classList.contains('min-h-11')).toBe(true);
    expect(close.classList.contains('min-w-11')).toBe(true);
    userClick(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['team_leader', '团队负责人'],
    ['leader', '团队负责人'],
    ['member', '成员'],
    ['critic', '评审'],
    ['custom-role', 'custom-role'],
    [undefined, '成员'],
  ])('角色 %s → 徽章「%s」', async (role, label) => {
    await renderPanel(patched({ role }));
    const badge = getByText('worker-a').nextElementSibling;
    expect(norm(badge?.textContent)).toBe(label);
  });

  it('头像取名字首字母大写；未设置模型时头部与模型卡各自的占位文案', async () => {
    await renderPanel(patched({ model: '', modelProvider: undefined }));
    expect(getByText('W').isConnected).toBe(true);
    expect(getByText('未设置模型').isConnected).toBe(true);
    expect(getByText('未设置').isConnected).toBe(true);
    expect(getByText('provider: -').isConnected).toBe(true);
  });

  it('provider：worker.modelProvider 优先，其次按模型别名查候选绑定', async () => {
    const options = [
      { alias: 'gpt-5', kind: 'builtin', binding: { providerName: 'openai' } },
    ] as unknown as ModelSelectionOption[];
    const first = await renderPanel(worker, { modelOptions: options });
    expect(getByText('provider: openai').isConnected).toBe(true);
    first.wrapper.unmount();

    await renderPanel(patched({ modelProvider: 'azure' }), {
      modelOptions: options,
    });
    expect(getByText('provider: azure').isConnected).toBe(true);
  });

  it('状态区：叙述 + 五行；缺省值走「未上报 / 暂无」', async () => {
    await renderPanel(
      patched({
        agentStatus: '',
        runningTaskCount: null,
        lastActivityAt: undefined,
        lastRunAt: undefined,
        lastFinishAt: undefined,
      }),
    );
    const section = query('section[aria-label="状态"]') as HTMLElement;
    expect(section.querySelector('p')?.textContent?.trim()).toBe(
      '运行中，暂无任务摘要',
    );
    expect(section.querySelector('p')?.getAttribute('title')).toBe(
      '运行中，暂无任务摘要',
    );
    expect(rowValue('心跳')).toBe('未上报');
    expect(rowValue('最近活动')).toBe('暂无');
    expect(rowValue('在跑任务')).toBe('暂无');
    expect(rowValue('上次运行')).toBe('暂无');
    expect(rowValue('上次完成')).toBe('暂无');
    expect(rowValue('loop 预算')).toBeNull();
  });

  it('状态区：有值时显示心跳与任务数', async () => {
    await renderPanel(patched({ runningTaskCount: 3, agentStatus: 'busy' }));
    expect(rowValue('心跳')).toBe('busy');
    expect(rowValue('在跑任务')).toBe('3 个');
  });

  it('挂载即按名字读一次详情（写前读），展示以详情为准', async () => {
    const listProjection = patched({ env: undefined, model: 'old-model' });
    detailState.worker = worker;
    const wrapper = mount(WorkerDetailPanel, {
      attachTo: document.body,
      props: { worker: listProjection, modelOptions: [], userLevel: 3 },
      global: {
        plugins: [[VueQueryPlugin, { queryClient: newQueryClient() }]],
      },
    });
    wrappers.push(wrapper);
    expect(allByText('old-model').length).toBeGreaterThanOrEqual(1);
    expect(getByText('0 个变量 · 模型 / MCP 网关探测').isConnected).toBe(true);
    await settle();
    expect(vi.mocked(fetchWorkerDetail).mock.calls).toEqual([['worker-a']]);
    expect(allByText('old-model')).toHaveLength(0);
    expect(getByText('2 个变量 · 模型 / MCP 网关探测').isConnected).toBe(true);
  });

  it('详情读取失败 → 保留列表快照，不报错', async () => {
    vi.mocked(fetchWorkerDetail).mockRejectedValueOnce(new Error('boom'));
    await renderPanel();
    expect(getByText('worker-a').isConnected).toBe(true);
    expect(getByText('2 个变量 · 模型 / MCP 网关探测').isConnected).toBe(true);
  });
});

describe('WorkerDetailPanel：loop 预算与 Tracing', () => {
  it('有房间 → GET loops/status?session_id=matrix:<room>（no-store）；有 state 才显示一行', async () => {
    stubFetch((url) =>
      url.includes('/loops/status')
        ? Response.json({ state: 'running', mode: { name: '夜间巡检' } })
        : undefined,
    );
    await renderPanel();
    await vi.waitFor(() =>
      expect(rowValue('loop 预算')).toBe('running · 夜间巡检'),
    );
    const call = fetchCalls.find((item) => item.url.includes('/loops/status'));
    expect(call?.url).toBe(
      '/api/agentteams/workers/worker-a/loops/status?session_id=matrix%3A!room%3Aserver',
    );
    expect(call?.init).toEqual({ cache: 'no-store' });
  });

  it('loop 没有模式名 → 只显示 state；404 / 无 state → 整行不显', async () => {
    stubFetch((url) =>
      url.includes('/loops/status')
        ? Response.json({ state: 'paused' })
        : undefined,
    );
    const first = await renderPanel();
    await vi.waitFor(() => expect(rowValue('loop 预算')).toBe('paused'));
    first.wrapper.unmount();

    stubFetch();
    const second = await renderPanel();
    expect(rowValue('loop 预算')).toBeNull();
    second.wrapper.unmount();

    stubFetch((url) =>
      url.includes('/loops/status') ? Response.json({ mode: {} }) : undefined,
    );
    await renderPanel();
    expect(rowValue('loop 预算')).toBeNull();
  });

  it('没有房间 → 不查 loop', async () => {
    await renderPanel(patched({ roomID: '' }));
    expect(fetchCalls.some((item) => item.url.includes('/loops/'))).toBe(false);
  });

  it('userLevel < 3 不请求 observability，也没有 Tracing', async () => {
    stubFetch((url) =>
      url.includes('/observability')
        ? Response.json({ enabled: true, publicUrl: 'https://lf.example.com' })
        : undefined,
    );
    await renderPanel(worker, { userLevel: 2 });
    expect(fetchCalls.some((item) => item.url.includes('/observability'))).toBe(
      false,
    );
    expect(allLinks(/Tracing/)).toHaveLength(0);
  });

  it('userLevel 3：GET /api/agentteams/observability（no-store）；403 → 无 Tracing', async () => {
    await renderPanel(worker, { userLevel: 3 });
    const call = fetchCalls.find((item) => item.url.includes('/observability'));
    expect(call?.url).toBe('/api/agentteams/observability');
    expect(call?.init).toEqual({ cache: 'no-store' });
    expect(allLinks(/Tracing/)).toHaveLength(0);
  });

  it('enabled=false → 无 Tracing；publicUrl 缺省回落 langfuseUrl 并去掉尾部斜杠；新窗口打开', async () => {
    stubFetch((url) =>
      url.includes('/observability')
        ? Response.json({ enabled: false, publicUrl: 'https://lf.example.com' })
        : undefined,
    );
    const first = await renderPanel();
    expect(allLinks(/Tracing/)).toHaveLength(0);
    first.wrapper.unmount();

    stubFetch((url) =>
      url.includes('/observability')
        ? Response.json({ enabled: true, langfuseUrl: 'https://lf.internal//' })
        : undefined,
    );
    await renderPanel();
    const link = await findLink(/Tracing/);
    expect(link.getAttribute('href')).toBe('https://lf.internal');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

describe('WorkerDetailPanel：私聊', () => {
  it('传了 onDm → 回调 (mxid, roomId)，不动地址栏', async () => {
    const onDm = vi.fn();
    await renderPanel(worker, { onDm });
    userClick(getButton('私聊'));
    expect(onDm).toHaveBeenCalledExactlyOnceWith(
      '@worker-a:server',
      '!room:server',
    );
    expect(hoisted.setHash).not.toHaveBeenCalled();
  });

  it('没传 onDm → 有房间跳房间 hash；没房间跳聊天首页', async () => {
    const first = await renderPanel();
    userClick(getButton('私聊'));
    expect(hoisted.setHash).toHaveBeenCalledExactlyOnceWith(
      roomHash('!room:server'),
    );
    first.wrapper.unmount();
    hoisted.setHash.mockReset();

    const onDm = vi.fn();
    const second = await renderPanel(patched({ roomID: '' }), { onDm });
    userClick(getButton('私聊'));
    expect(onDm).toHaveBeenCalledExactlyOnceWith('@worker-a:server', undefined);
    second.wrapper.unmount();

    await renderPanel(patched({ roomID: '' }));
    userClick(getButton('私聊'));
    expect(hoisted.setHash).toHaveBeenCalledExactlyOnceWith(
      hashForSection('chat'),
    );
  });

  it('没有 MXID → 不显示私聊按钮', async () => {
    await renderPanel(patched({ matrixUserID: '' }));
    expect(allButtons('私聊')).toHaveLength(0);
  });
});

describe('WorkerDetailPanel：生命周期按钮的显示条件', () => {
  it.each([
    ['Running', '休眠', false],
    ['Ready', '休眠', false],
    ['Sleeping', '唤醒', false],
    ['Stopped', '唤醒', true],
    ['Pending', '休眠', true],
    ['Failed', '休眠', false],
  ])(
    'phase=%s → 「%s」；Ensure Ready 显示=%s',
    async (phase, label, ensure) => {
      await renderPanel(patched({ phase }));
      expect(getButton(label).disabled).toBe(false);
      expect(allButtons(label === '休眠' ? '唤醒' : '休眠')).toHaveLength(0);
      expect(allButtons('Ensure Ready')).toHaveLength(ensure ? 1 : 0);
      expect(getButton('重启').disabled).toBe(false);
    },
  );

  it.each([
    [1, 0],
    [2, 0],
    [3, 1],
  ])('userLevel=%i → 删除按钮 %i 个', async (userLevel, count) => {
    await renderPanel(worker, { userLevel });
    expect(allButtons('删除')).toHaveLength(count);
    // 唤醒/休眠、重启、编辑模型不按等级隐藏（同原版：由后端鉴权）
    expect(getButton('休眠').isConnected).toBe(true);
    expect(getButton('重启').isConnected).toBe(true);
    expect(getButton('编辑模型').isConnected).toBe(true);
  });

  it('删除 → 二次确认弹窗（标题带名字 + 团队占用说明）；取消即关，不发请求', async () => {
    await renderPanel();
    userClick(getButton('删除'));
    const title = await findByText('删除 Worker worker-a');
    expect(title.isConnected).toBe(true);
    expect(
      getByText(
        '删除 Worker CR 及其容器。若该 Worker 属于某团队，Controller 会拒绝删除（请先从团队移除）。',
      ).isConnected,
    ).toBe(true);
    expect(getButton('确认删除').disabled).toBe(false);
    const before = fetchCalls.length;
    userClick(getButton('取消'));
    await vi.waitFor(() =>
      expect(allByText('删除 Worker worker-a')).toHaveLength(0),
    );
    expect(fetchCalls).toHaveLength(before);
  });

  it('编辑模型 → 打开模型弹窗（标题带名字）', async () => {
    await renderPanel();
    expect(allByText('编辑模型 - worker-a')).toHaveLength(0);
    userClick(getButton('编辑模型'));
    const title = await findByText('编辑模型 - worker-a');
    expect(title.isConnected).toBe(true);
  });
});

describe('WorkerDetailPanel：资源卡（入口 + 懒挂载）', () => {
  it('CoPaw：14 张卡，顺序与文案同原版（含会话、运行时升级）', async () => {
    await renderPanel();
    const cards = queryAll<HTMLButtonElement>('button.min-h-11.w-full').map(
      (el) => [
        el.getAttribute('aria-label'),
        norm(el.querySelector('span.truncate')?.textContent),
      ],
    );
    const surface = 'CoPaw 配置面（surface 驱动）';
    expect(cards).toEqual([
      ['运行配置', 'CoPaw · 分组 / 搜索 / 已改计数 / 回滚'],
      ['MCP', surface],
      ['工具', surface],
      ['技能', surface],
      ['频道', surface],
      ['审批模式', surface],
      ['Coding CLI', '安装 / 升级 / 配置（含 QwenCode 桥）'],
      ['工作区文件', 'MEMORY / memory / digest · 文本可编辑'],
      ['环境变量与网关', '2 个变量 · 模型 / MCP 网关探测'],
      ['LLM 调优', '重试 / 限流 + 流式超时'],
      ['Worker 插件', 'id / 名称 / 版本 / 启用（只读）'],
      ['会话', '会话列表 / 子代理会话（只读）'],
      ['运行时升级', 'CoPaw → QwenPaw（二次确认）'],
      ['检查点', '回迁 / 恢复'],
    ]);
  });

  it('QwenPaw：13 张卡（无运行时升级），能力卡显示各自摘要', async () => {
    await renderPanel(qwenpawWorker);
    const cards = queryAll<HTMLButtonElement>('button.min-h-11.w-full').map(
      (el) => [
        el.getAttribute('aria-label'),
        norm(el.querySelector('span.truncate')?.textContent),
      ],
    );
    expect(cards.slice(0, 6)).toEqual([
      ['运行配置', 'QwenPaw · 全部配置分区 / 循环 / 重启生效'],
      ['MCP', '1 个声明 server · 声明 + 自注册合并'],
      ['工具', '内置工具启用列表'],
      ['技能', '1 项 · 目录 / 分配矩阵'],
      ['频道', '频道配置 + 二维码授权 + 重启'],
      ['审批模式', '审批三档 + 保存'],
    ]);
    expect(cards).toHaveLength(13);
    expect(allButtons('运行时升级')).toHaveLength(0);
  });

  it('卡片描述带 title（截断时可悬停看全）；弹窗标题与描述取自卡片', async () => {
    await renderPanel();
    const card = getButton('Coding CLI');
    expect(card.querySelector('span.truncate')?.getAttribute('title')).toBe(
      '安装 / 升级 / 配置（含 QwenCode 桥）',
    );
    const dialog = await openCardDialog('Coding CLI');
    expect(norm(dialog.querySelector('h2')?.textContent)).toBe('Coding CLI');
    expect(dialog.textContent).toContain(
      '安装 / 升级 / 配置（含 QwenCode 桥）',
    );
    const close = getButton('关闭弹窗');
    expect(norm(close.textContent)).toBe('×');
    expect(close.classList.contains('h-11')).toBe(true);
    expect(close.classList.contains('w-11')).toBe(true);
  });

  it('弹窗没开：所有叶子面板零挂载，也没有它们的请求', async () => {
    await renderPanel(qwenpawWorker);
    expect(queryAll('[data-stub]').map((el) => el.dataset.stub)).toEqual([
      'upload',
    ]);
    expect(mounts).toEqual({
      surface: {},
      qwenpaw: 0,
      mcp: 0,
      tools: 0,
      skills: 0,
      channels: 0,
      approval: 0,
      coding: 0,
      workspace: 0,
      env: 0,
      llm: 0,
      plugins: 0,
      checkpoints: 0,
      chats: 0,
    });
    // 面板自己只发 loop 预算与 observability 两个读请求
    expect(fetchCalls.map((item) => item.url).toSorted()).toEqual([
      '/api/agentteams/observability',
      '/api/agentteams/workers/worker-a/loops/status?session_id=matrix%3A!room%3Aserver',
    ]);
  });

  it('关掉再开同一张卡 → 面板重新挂载（关闭即卸载）', async () => {
    await renderPanel(qwenpawWorker);
    await openCardDialog('工具');
    expect(mounts.tools).toBe(1);
    userClick(getButton('关闭弹窗'));
    await vi.waitFor(() =>
      expect(queryAll('[data-stub="tools"]')).toHaveLength(0),
    );
    await openCardDialog('工具');
    expect(mounts.tools).toBe(2);
  });

  it.each([
    ['MCP', 'mcp'],
    ['工具', 'tools'],
    ['技能', 'skills'],
    ['频道', 'channels'],
    ['审批模式', 'approval'],
    ['Coding CLI', 'coding'],
    ['工作区文件', 'workspace'],
    ['环境变量与网关', 'env'],
    ['LLM 调优', 'llm'],
    ['Worker 插件', 'plugins'],
    ['会话', 'chats'],
    ['检查点', 'checkpoints'],
  ] as const)(
    'QwenPaw：「%s」卡挂载 %s 面板且只挂这一个',
    async (title, name) => {
      await renderPanel(qwenpawWorker);
      await openCardDialog(title);
      expect(stubEl(name).isConnected).toBe(true);
      expect(mounts[name]).toBe(1);
      expect(mounts.surface).toEqual({});
      expect(
        queryAll('[data-stub]')
          .map((el) => el.dataset.stub)
          .filter((item) => item !== 'upload'),
      ).toEqual([name]);
    },
  );

  it('各面板入参：workerName / runtime / worker / modelAliases / showKindTabs', async () => {
    const options = [
      { alias: 'gpt-5', kind: 'builtin' },
      { alias: 'qwen3', kind: 'builtin' },
    ] as unknown as ModelSelectionOption[];
    await renderPanel(qwenpawWorker, { modelOptions: options });

    await openCardDialog('工具');
    expect(stubProps('tools')).toEqual({
      workerName: 'worker-a',
      runtime: 'qwenpaw',
    });
    userClick(getButton('关闭弹窗'));
    await settle();

    await openCardDialog('Coding CLI');
    expect(stubProps('coding')).toEqual({
      workerName: 'worker-a',
      runtime: 'qwenpaw',
      modelAliases: ['gpt-5', 'qwen3'],
    });
    userClick(getButton('关闭弹窗'));
    await settle();

    await openCardDialog('会话');
    expect(stubProps('chats')).toEqual({
      workerName: 'worker-a',
      showKindTabs: '',
    });
    userClick(getButton('关闭弹窗'));
    await settle();

    await openCardDialog('环境变量与网关');
    expect((stubProps('env').worker as { name: string }).name).toBe('worker-a');
    userClick(getButton('关闭弹窗'));
    await settle();

    await openCardDialog('MCP');
    const mcp = stubProps('mcp');
    expect(mcp.workerName).toBe('worker-a');
    expect(mcp.workerTeam).toBe('team-alpha');
    expect(norm(stubEl('mcp').firstChild?.textContent)).toBe('ctx7');
  });

  it('CoPaw 的能力卡走 surface：bucket = 卡片 id，runtime 透传', async () => {
    await renderPanel();
    await openCardDialog('频道');
    expect(stubProps('surface')).toEqual({
      workerName: 'worker-a',
      runtime: 'copaw',
      bucket: 'channels',
      canWrite: true,
    });
    expect(mounts.surface).toEqual({ channels: 1 });
    expect(mounts.channels).toBe(0);
  });

  it('技能卡：分配面板 + 「上传技能包」按钮；点击打开上传弹窗并带上磁盘技能', async () => {
    await renderPanel(qwenpawWorker);
    expect(stubProps('upload')).toEqual({
      open: false,
      workerName: 'worker-a',
      existingSkills: ['disk-skill'],
    });
    await openCardDialog('技能');
    const upload = getButton('上传技能包');
    expect(upload.classList.contains('h-11')).toBe(true);
    expect(upload.classList.contains('sm:h-9')).toBe(true);
    userClick(upload);
    await settle();
    expect(stubProps('upload').open).toBe(true);
    userClick(getButton('emit-upload-update:open'));
    await settle();
    expect(stubProps('upload').open).toBe(false);
  });

  it('运行时升级卡 → 「升级到 QwenPaw」先关卡片再开二次确认；取消即关，不发请求', async () => {
    await renderPanel();
    await openCardDialog('运行时升级');
    userClick(getButton('升级到 QwenPaw'));
    const desc = await findByText(
      '将 Worker "worker-a" 的运行时从 CoPaw 改为 QwenPaw。工作区、会话、记忆和凭据会按 Controller 迁移链路保留。',
    );
    expect(desc.isConnected).toBe(true);
    expect(allButtons('关闭弹窗')).toHaveLength(0);
    expect(getButton('确认升级').disabled).toBe(false);
    const before = fetchCalls.length;
    userClick(getButton('取消'));
    await vi.waitFor(() => expect(allButtons('确认升级')).toHaveLength(0));
    expect(fetchCalls).toHaveLength(before);
  });

  it('worker 换名 → 关掉已打开的卡片并重读详情', async () => {
    const { wrapper } = await renderPanel(qwenpawWorker);
    await openCardDialog('工具');
    const next = { ...qwenpawWorker, name: 'worker-b' } as WorkerResponse;
    detailState.worker = next;
    await wrapper.setProps({ worker: next });
    await vi.waitFor(() =>
      expect(queryAll('[data-stub="tools"]')).toHaveLength(0),
    );
    expect(getByText('worker-b').isConnected).toBe(true);
    expect(vi.mocked(fetchWorkerDetail).mock.calls).toEqual([
      ['worker-a'],
      ['worker-b'],
    ]);
  });
});

describe('WorkerDetailPanel：只读 / 低等级门控（传给面板的写权限）', () => {
  it.each([
    [3, true],
    [2, false],
    [1, false],
  ])(
    'userLevel=%i → QwenPaw 运行配置 canWrite=%s',
    async (userLevel, canWrite) => {
      await renderPanel(qwenpawWorker, { userLevel });
      await openCardDialog('运行配置');
      expect(stubProps('qwenpaw')).toEqual({
        workerName: 'worker-a',
        canWrite,
      });
      expect(norm(stubEl('qwenpaw').firstChild?.textContent)).toBe(
        `qwenpaw-runtime-worker-a-${canWrite ? 'rw' : 'ro'}`,
      );
    },
  );

  it.each([
    [3, true],
    [2, false],
    [1, false],
  ])(
    'userLevel=%i → surface（运行配置与能力卡）canWrite=%s',
    async (userLevel, canWrite) => {
      await renderPanel(worker, { userLevel });
      await openCardDialog('运行配置');
      expect(stubProps('surface')).toEqual({
        workerName: 'worker-a',
        runtime: 'copaw',
        bucket: 'config',
        canWrite,
      });
      userClick(getButton('关闭弹窗'));
      await settle();
      await openCardDialog('审批模式');
      expect(stubProps('surface').canWrite).toBe(canWrite);
      expect(stubProps('surface').bucket).toBe('approval');
    },
  );

  it.each([
    [3, true],
    [2, true],
    [1, false],
  ])('userLevel=%i → MCP canEdit=%s', async (userLevel, canEdit) => {
    await renderPanel(qwenpawWorker, { userLevel });
    await openCardDialog('MCP');
    expect(stubProps('mcp').canEdit).toBe(canEdit);
  });

  it('没有团队 → MCP 面板不带 workerTeam', async () => {
    await renderPanel({
      ...qwenpawWorker,
      team: '',
    } as unknown as WorkerResponse);
    await openCardDialog('MCP');
    expect('workerTeam' in stubProps('mcp')).toBe(false);
  });
});

describe('WorkerDetailPanel：面板保存后回读（changed / saved → 强制重读详情）', () => {
  it.each([
    ['MCP', 'emit-mcp-changed'],
    ['技能', 'emit-skills-saved'],
    ['环境变量与网关', 'emit-env-saved'],
    ['运行配置', 'emit-qwenpaw-changed'],
  ])(
    '「%s」面板发出事件 → 失效缓存 + force 重读 + 向上发 changed，卡片显示新值',
    async (title, emitName) => {
      const { onChanged } = await renderPanel(qwenpawWorker);
      await openCardDialog(title);
      vi.mocked(fetchWorkerDetail).mockClear();
      detailState.worker = {
        ...qwenpawWorker,
        env: { A: '1', B: '2', C: '3' },
        skills: ['s1', 's2'],
        mcpServers: [],
      };
      userClick(getButton(emitName));
      await settle();
      expect(vi.mocked(invalidateWorkerDetail).mock.calls).toEqual([
        ['worker-a'],
      ]);
      expect(vi.mocked(fetchWorkerDetail).mock.calls).toEqual([
        ['worker-a', { force: true }],
      ]);
      expect(onChanged).toHaveBeenCalledTimes(1);
      expect(
        norm(
          getButton('环境变量与网关').querySelector('.truncate')?.textContent,
        ),
      ).toBe('3 个变量 · 模型 / MCP 网关探测');
      expect(
        norm(getButton('技能').querySelector('.truncate')?.textContent),
      ).toBe('2 项 · 目录 / 分配矩阵');
      expect(
        norm(getButton('MCP').querySelector('.truncate')?.textContent),
      ).toBe('0 个声明 server · 声明 + 自注册合并');
      // 卡片保持打开
      expect(getButton('关闭弹窗').isConnected).toBe(true);
    },
  );

  it('surface 面板 changed 同样触发重读', async () => {
    const { onChanged } = await renderPanel();
    await openCardDialog('运行配置');
    vi.mocked(fetchWorkerDetail).mockClear();
    userClick(getButton('emit-surface-changed'));
    await settle();
    expect(vi.mocked(fetchWorkerDetail).mock.calls).toEqual([
      ['worker-a', { force: true }],
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('上传弹窗 uploaded 触发重读', async () => {
    const { onChanged } = await renderPanel(qwenpawWorker);
    vi.mocked(fetchWorkerDetail).mockClear();
    userClick(getButton('emit-upload-uploaded'));
    await settle();
    expect(vi.mocked(invalidateWorkerDetail)).toHaveBeenCalledWith('worker-a');
    expect(vi.mocked(fetchWorkerDetail).mock.calls).toEqual([
      ['worker-a', { force: true }],
    ]);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it('Coding CLI 的 changed 只向上转发，不重读详情（同原版）', async () => {
    const { onChanged } = await renderPanel(qwenpawWorker);
    await openCardDialog('Coding CLI');
    vi.mocked(fetchWorkerDetail).mockClear();
    userClick(getButton('emit-coding-changed'));
    await settle();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(vi.mocked(invalidateWorkerDetail)).not.toHaveBeenCalled();
    expect(vi.mocked(fetchWorkerDetail)).not.toHaveBeenCalled();
  });

  it('重读失败 → 保留当前展示，changed 仍发出', async () => {
    const { onChanged } = await renderPanel(qwenpawWorker);
    await openCardDialog('MCP');
    vi.mocked(fetchWorkerDetail).mockRejectedValueOnce(new Error('boom'));
    userClick(getButton('emit-mcp-changed'));
    await settle();
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(
      norm(getButton('技能').querySelector('.truncate')?.textContent),
    ).toBe('1 项 · 目录 / 分配矩阵');
  });
});
