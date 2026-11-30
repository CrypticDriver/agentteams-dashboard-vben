import type { VueWrapper } from '@vue/test-utils';

import type { GNode } from './knowledge-section';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  assembleGraph,
  chipWidth,
  clampZoomView,
  clusterGridLayout,
  focusView,
  KB2D,
  KnowledgeGraph,
} from './knowledge-section';
import KnowledgeSection from './knowledge-section.vue';

// 3D 引擎走 defineAsyncComponent 按需分包：全量套件并行下拉取 + 初始化 three
// chunk 实测 >3s（单跑 ~1s），默认 1s 的等待不够 → 本文件放宽到 5s。
const ASYNC_TIMEOUT = 5000;

// 预热 3D chunk：把异步组件的目标模块提前拉进模块缓存，消除并行负载下
// 首次渲染拉 chunk 的延迟方差（根治 ②/③ 的偶发超时）。
beforeAll(async () => {
  await import('@/components/dashboard/knowledge-graph3d.vue');
});

interface MockWorker {
  name: string;
  role: string;
  runtime: string;
  team: string;
}

// 可变 holder：⑥ 号用例模拟轮询重取后列表顺序漂移（Controller 顺序不稳定）
const workersHolder = await vi.hoisted(async () => {
  const { shallowRef } = await import('vue');
  return {
    list: shallowRef<MockWorker[]>([
      { name: 'w1', team: 't1', role: 'team_leader', runtime: 'qwenpaw' },
      { name: 'w2', team: 't2', role: 'worker', runtime: 'qwenpaw' },
    ]),
  };
});
vi.mock('@/hooks/use-agentteams-workers', () => ({
  useWorkers: () => ({
    data: workersHolder.list,
    isLoading: false,
    error: null,
  }),
}));

// MarkdownMessage 替身（避免拉聊天栈；断言透传 content）
vi.mock(
  '@/components/dashboard/sections/chat/markdown-message.vue',
  async () => {
    const { defineComponent, h } = await import('vue');
    return {
      default: defineComponent({
        props: { content: { type: String, required: true } },
        setup(props) {
          return () => h('div', { 'data-testid': 'md' }, props.content);
        },
      }),
    };
  },
);

const TREE_TOP = {
  directory: 'workspace',
  entries: [
    {
      kind: 'directory',
      name: 'memory',
      path: 'memory',
      size: null,
      modified_at: '',
      preview_kind: '',
    },
    {
      kind: 'directory',
      name: 'digest',
      path: 'digest',
      size: null,
      modified_at: '',
      preview_kind: '',
    },
    {
      kind: 'directory',
      name: 'nm-protocol',
      path: 'nm-protocol',
      size: null,
      modified_at: '',
      preview_kind: '',
    },
    {
      kind: 'file',
      name: 'MEMORY.md',
      path: 'MEMORY.md',
      size: 10,
      modified_at: '',
      preview_kind: 'markdown',
    },
    {
      kind: 'file',
      name: 'agent.json',
      path: 'agent.json',
      size: 20,
      modified_at: '',
      preview_kind: 'binary',
    },
  ],
  has_more: false,
  next_cursor: null,
};
const TREE_MEMORY = {
  directory: 'memory',
  entries: [
    {
      kind: 'file',
      name: 'a.md',
      path: 'memory/a.md',
      size: 10,
      modified_at: '',
      preview_kind: 'markdown',
    },
    {
      kind: 'file',
      name: 'b.md',
      path: 'memory/b.md',
      size: 10,
      modified_at: '',
      preview_kind: 'markdown',
    },
  ],
  has_more: false,
  next_cursor: null,
};
const TREE_DIGEST = {
  directory: 'digest',
  entries: [],
  has_more: false,
  next_cursor: null,
};

// a.md 链接 [[b]] 与 [[MEMORY]] → 每 Worker 2 条边
const CONTENTS: Record<string, string> = {
  'MEMORY.md': '# 总索引',
  'memory/a.md': 'see [[b]] and [[MEMORY]]',
  'memory/b.md': '',
};

function mockFetch(statuses?: {
  content?: number;
  digest?: number;
  memory?: number;
  top?: number;
  topError?: string;
}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const u = url;
      let status = 200;
      let body: unknown = {};
      if (u.includes('/tree')) {
        if (u.includes('path=memory')) {
          status = statuses?.memory ?? 200;
          body = TREE_MEMORY;
        } else if (u.includes('path=digest')) {
          status = statuses?.digest ?? 200;
          body = TREE_DIGEST;
        } else {
          status = statuses?.top ?? 200;
          body = TREE_TOP;
        }
      } else if (u.includes('/file-content')) {
        const m = u.match(/path=([^&]+)/);
        const p = m ? decodeURIComponent(m[1]!) : '';
        status = statuses?.content ?? 200;
        body = {
          content: CONTENTS[p] ?? '',
          eof: true,
          offset: 0,
          next_offset: 0,
          etag: 'x',
        };
      }
      if (
        status >= 400 &&
        statuses?.topError &&
        u.includes('/tree') &&
        !u.includes('path=memory') &&
        !u.includes('path=digest')
      ) {
        body = { error: statuses.topError };
      }
      return {
        ok: status < 400,
        status,
        headers: new Headers(),
        json: async () => body,
        blob: async () => new Blob([String(body)]),
      } as unknown as Response;
    }),
  );
}

// ── 查询辅助（对应 testing-library 的 screen.*；语义同其默认匹配器）──────
const wrappers: VueWrapper[] = [];

function render(component: unknown, props?: Record<string, unknown>) {
  const wrapper = mount(component as Parameters<typeof mount>[0], {
    attachTo: document.body,
    props,
  });
  wrappers.push(wrapper);
  return { container: wrapper.element.parentElement as HTMLElement };
}

function cleanup() {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
}

type Matcher = RegExp | string;

function matches(text: string, matcher: Matcher): boolean {
  const normalized = text.replaceAll(/\s+/g, ' ').trim();
  return typeof matcher === 'string'
    ? normalized === matcher
    : matcher.test(normalized);
}

/** 元素自身文本节点的拼接（testing-library getNodeText 同口径）。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('');
}

function queryAllByText(matcher: Matcher, selector = '*'): Element[] {
  return [...document.body.querySelectorAll(selector)].filter(
    (el) =>
      el.tagName !== 'SCRIPT' &&
      el.tagName !== 'STYLE' &&
      matches(ownText(el), matcher),
  );
}

function single<T>(found: T[], what: string): T {
  if (found.length === 0) throw new Error(`找不到：${what}`);
  if (found.length > 1)
    throw new Error(`匹配到多个（${found.length}）：${what}`);
  return found[0]!;
}

function getByText(matcher: Matcher): Element {
  return single(queryAllByText(matcher), `文本 ${String(matcher)}`);
}

function queryByText(matcher: Matcher): Element | null {
  const found = queryAllByText(matcher);
  if (found.length > 1) throw new Error(`匹配到多个：文本 ${String(matcher)}`);
  return found[0] ?? null;
}

function findByText(matcher: Matcher): Promise<Element> {
  return vi.waitFor(() => getByText(matcher), { timeout: ASYNC_TIMEOUT });
}

const ROLE_SELECTOR: Record<string, string> = {
  button: 'button, [role="button"]',
  combobox: 'select, [role="combobox"]',
  img: 'img, [role="img"]',
};

function queryAllByRole(role: string, name: Matcher): Element[] {
  return [...document.body.querySelectorAll(ROLE_SELECTOR[role]!)].filter(
    (el) =>
      matches(el.getAttribute('aria-label') ?? el.textContent ?? '', name),
  );
}

function getByRole(role: string, name: Matcher): Element {
  return single(queryAllByRole(role, name), `${role} ${String(name)}`);
}

function queryByRole(role: string, name: Matcher): Element | null {
  return queryAllByRole(role, name)[0] ?? null;
}

function findByRole(role: string, name: Matcher): Promise<Element> {
  return vi.waitFor(() => getByRole(role, name), { timeout: ASYNC_TIMEOUT });
}

function getByTestId(id: string): Element {
  return single(
    [...document.body.querySelectorAll(`[data-testid="${id}"]`)],
    `testid ${id}`,
  );
}

function waitFor<T>(fn: () => T): Promise<T> {
  return vi.waitFor(fn, { timeout: ASYNC_TIMEOUT });
}

/** 对应 fireEvent.*：派发后等 Vue 刷新（React 侧 fireEvent 自带 act 刷新）。 */
async function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  await nextTick();
}

async function change(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
}

/** 切 2D（jsdom 无 WebGL：默认 3D 视图先落降级横幅，点「回到 2D」） */
async function switchTo2D() {
  await click(await findByRole('button', '回到 2D'));
  return (await findByRole('img', /wikilink 图谱/)) as SVGSVGElement;
}

describe('assembleGraph（v4 图谱模型——对齐插件 kb_graph / QwenPaw ReMe 同款）', () => {
  const label = (nodes: { id: string; label: string }[], id: string) =>
    nodes.find((n) => n.id === id)?.label;

  it('结构边：digest 三分类虚拟根（非空才生成）→ 分桶文件（任意深度）', () => {
    const paths = [
      'digest/wiki/a.md',
      'digest/wiki/sub/e.md',
      'digest/personal/b.md',
      'digest/procedure/c.md',
      'digest/other/d.md',
    ];
    const { nodes, edges } = assembleGraph(
      paths,
      paths.map(() => ''),
    );
    expect(nodes.some((n) => n.id === 'virtual:wiki')).toBe(true);
    expect(nodes.some((n) => n.id === 'virtual:personal')).toBe(true);
    expect(nodes.some((n) => n.id === 'virtual:procedure')).toBe(true);
    expect(nodes.some((n) => n.id === 'virtual:other')).toBe(false); // other 非三桶，无根
    const wi = nodes.findIndex((n) => n.id === 'virtual:wiki');
    expect(label(nodes, 'virtual:wiki')).toBe('wiki');
    const edgeOf = (t: string) =>
      edges.find(
        (e) => e.t === nodes.findIndex((n) => n.id === t) && e.s === wi,
      );
    expect(edgeOf('digest/wiki/a.md')).toBeTruthy(); // 深度 1
    expect(edgeOf('digest/wiki/sub/e.md')).toBeTruthy(); // 深度 2（任意深度）
    expect(
      edges.some(
        (e) => e.t === nodes.findIndex((n) => n.id === 'digest/other/d.md'),
      ),
    ).toBe(false);
  });

  it('兜底 hub：无 digest 分桶时 MEMORY.md → depth-1 memory 文件（depth-2 不挂）', () => {
    const paths = ['MEMORY.md', 'memory/2026-01-01.md', 'memory/sub/x.md'];
    const { nodes, edges } = assembleGraph(
      paths,
      paths.map(() => ''),
    );
    expect(nodes.some((n) => n.virtual)).toBe(false); // 无 digest 分桶 → 无虚拟根
    const mi = nodes.findIndex((n) => n.id === 'MEMORY.md');
    expect(
      edges.some(
        (e) =>
          e.s === mi &&
          e.t === nodes.findIndex((n) => n.id === 'memory/2026-01-01.md'),
      ),
    ).toBe(true);
    expect(
      edges.some(
        (e) =>
          e.s === mi &&
          e.t === nodes.findIndex((n) => n.id === 'memory/sub/x.md'),
      ),
    ).toBe(false);
  });

  it('wikilink：干名/大小写/|alias/#anchor 四种形态匹配 + 自链跳过', () => {
    const paths = ['x.md', 'y.md', 'z.md'];
    const contents = ['[[y]] [[Y|alias]] [[z#sec]] [[x]]', '', ''];
    const { nodes, edges } = assembleGraph(paths, contents);
    const xi = 0;
    const yi = 1;
    const zi = 2;
    const to = (t: number) => edges.filter((e) => e.s === xi && e.t === t);
    expect(to(yi).length).toBe(1); // [[y]] 与 [[Y|alias]] 去重为一条
    expect(to(zi).length).toBe(1); // #anchor 剥掉后匹配
    expect(edges.some((e) => e.s === xi && e.t === xi)).toBe(false); // 自链跳过
    expect(nodes.length).toBe(3); // 未产生灰点
  });

  it('→/← 路径块引用（ReMe inlinks/outlinks 行约定）', () => {
    const paths = ['x.md', 'y.md', 'z.md'];
    const contents = ['→ y.md\n← z\n→ not-exist', '', ''];
    const { nodes, edges } = assembleGraph(paths, contents);
    const xi = 0;
    expect(edges.some((e) => e.s === xi && e.t === 1)).toBe(true); // → y.md
    expect(edges.some((e) => e.s === xi && e.t === 2)).toBe(true); // ← z
    const ghost = nodes.find((n) => n.id === 'not-exist');
    expect(ghost?.resolved).toBe(false); // 未解析 → 灰点
    expect(
      edges.some(
        (e) =>
          e.s === xi && e.t === nodes.findIndex((n) => n.id === 'not-exist'),
      ),
    ).toBe(true);
  });

  it('http / 绝对路径不成边不建点；完整路径（缺 .md）可解析', () => {
    const paths = ['x.md', 'memory/a.md'];
    const contents = ['[[http://x.com/a]] [[/abs/path]] [[memory/a]]', ''];
    const { nodes, edges } = assembleGraph(paths, contents);
    expect(nodes.length).toBe(2); // 无灰点
    expect(edges.length).toBe(1);
    expect(edges[0]).toEqual({ s: 0, t: 1 });
  });
});

describe('KnowledgeSection（v3：3D/2D 图谱 / 预览与图谱分离 / 团队聚合 / 选择记忆）', () => {
  beforeEach(() => {
    vi.useRealTimers();
    workersHolder.list.value = [
      { name: 'w1', team: 't1', role: 'team_leader', runtime: 'qwenpaw' },
      { name: 'w2', team: 't2', role: 'worker', runtime: 'qwenpaw' },
    ];
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① 顶层 404 → 显示服务端真实错误（容器/工作区缺失，非版本横幅）', async () => {
    mockFetch({ top: 404, topError: '容器 agentteams-worker-w1 不存在' });
    render(KnowledgeSection);
    expect(await findByText(/容器 agentteams-worker-w1 不存在/)).toBeTruthy();
  });

  it('② 默认 3D：jsdom 无 WebGL → 降级横幅 + 一键回 2D（图谱不炸 tab）', async () => {
    mockFetch();
    render(KnowledgeSection);
    expect(await findByText(/3D 图谱不可用/)).toBeTruthy();
    expect(getByText('已自动保留 2D 图谱视图')).toBeTruthy();
    const svg = await switchTo2D();
    const texts = [...svg.querySelectorAll('text')].map(
      (t) => t.textContent ?? '',
    );
    expect(texts).toContain('MEMORY'); // MEMORY.md 干
    expect(texts).toContain('a');
    expect(texts).toContain('b');
    // v4：a.md 的 [[b]]/[[MEMORY]] 2 条 wikilink 边 + MEMORY.md 兜底 hub
    // →memory/a、memory/b 2 条结构边 = 4 条（无 digest 分桶触发兜底）
    expect(svg.querySelectorAll('line').length).toBe(4);
  });

  it('③ 点图谱节点 → 打开预览 且 图谱仍驻留（预览与图谱分离，回退不空白）', async () => {
    mockFetch();
    render(KnowledgeSection);
    const svg = await switchTo2D();
    // v3 语义验证：该测试图无 virtual 根 → 度数 top 文件（a.md 等）=伪根 hub，
    // 伪根仍走预览（单击=文件预览语义保留；virtual 根才单击聚焦）。
    const nodeA = [...svg.querySelectorAll('text')].find(
      (t) => t.textContent === 'a',
    )!;
    await click(nodeA);
    // 预览卡更新
    expect(await findByText('memory/a.md')).toBeTruthy();
    const md = await waitFor(() => getByTestId('md'));
    expect(md.textContent).toBe('see [[b]] and [[MEMORY]]');
    // 图谱卡仍在（未切换视图、无空白态）
    expect(getByRole('img', /wikilink 图谱/)).toBeTruthy();
    // 空预览提示消失
    expect(queryByText(/点击左侧文件查看内容/)).toBeNull();
  });

  it('④ 四分类分组常驻左栏 + 展开 memory → 点文件预览（图谱卡并存）', async () => {
    mockFetch();
    render(KnowledgeSection);
    await findByText('知识文件');
    // 四分类分组头常驻（左栏文件树，无需切视图）。
    // findByText：文件树在顶层 fetch 落地后渲染，同步断言在重渲染负载下会
    // 偶发抢跑（2D 图谱机件落地后首帧变重，实测 ~10% flake）。
    expect(await findByText('档案')).toBeTruthy();
    expect(queryAllByText('文件', 'p').length).toBe(1);
    expect(getByText('日记 memory')).toBeTruthy();
    expect(getByText('知识库 digest')).toBeTruthy();
    // 档案=顶层 md（MEMORY.md 入档案组）；文件组=agent.json；顶层目录 nm-protocol 只列不展开
    expect(getByText('MEMORY.md')).toBeTruthy();
    expect(getByText('agent.json')).toBeTruthy();
    expect(getByText('nm-protocol/')).toBeTruthy();
    // 展开 memory/ → 点 a.md 预览
    await click(getByText('memory/'));
    const fileBtn = await findByText('a.md');
    await click(fileBtn);
    expect(await findByText('memory/a.md')).toBeTruthy();
    await waitFor(() =>
      expect(getByTestId('md').textContent).toBe('see [[b]] and [[MEMORY]]'),
    );
    // 图谱卡标题常驻
    expect(getByText('知识图谱（wikilink 引用网络）')).toBeTruthy();
  });

  it('⑧ 502 → 错误横幅透出服务端详情（{message} 错误体）', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 502,
            headers: new Headers(),
            json: async () => ({ message: 'worker workspace API unreachable' }),
          }) as unknown as Response,
      ),
    );
    render(KnowledgeSection);
    expect(
      await findByText(/tree → worker workspace API unreachable/),
    ).toBeTruthy();
  });

  it('⑨ 200 + HTML 响应体 → 可读报错而非 SyntaxError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            '<!doctype html><html><body>gateway page</body></html>',
            {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            },
          ),
      ),
    );
    render(KnowledgeSection);
    expect(
      await findByText(/tree → 服务返回了非预期的页面而非 JSON/),
    ).toBeTruthy();
  });

  it('⑩ 401 → 提示重新登录', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'Unauthorized' }, { status: 401 }),
      ),
    );
    render(KnowledgeSection);
    expect(await findByText(/登录已过期，请刷新页面重新登录/)).toBeTruthy();
  });

  it('⑥ 默认 worker 钉住：轮询重取顺序漂移不重置视图（展开的目录保留）', async () => {
    mockFetch();
    render(KnowledgeSection);
    const select = getByRole('combobox', /选择 Worker/) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('w1')); // 首份列表钉住 w1
    // 展开 memory/（等文件树落地——顶层 fetch 是异步的）
    await click(await findByText('memory/'));
    await findByText('a.md');
    // 轮询重取：列表顺序漂移（w2 变第一）+ 触发重渲染（折叠/展开图谱卡）
    workersHolder.list.value = [
      { name: 'w2', team: 't2', role: 'worker', runtime: 'qwenpaw' },
      { name: 'w1', team: 't1', role: 'team_leader', runtime: 'qwenpaw' },
    ];
    await click(getByRole('button', '收起'));
    await waitFor(() => expect(select.value).toBe('w1')); // 钉住不跟随 workers[0]
    expect(getByText('a.md')).toBeTruthy(); // 展开状态保留
  });

  it('⑤ 团队透传：选择器按 team 分组（optgroup）+ 负责人标记', async () => {
    mockFetch();
    render(KnowledgeSection);
    const select = getByRole('combobox', /选择 Worker/) as HTMLSelectElement;
    const groups = [...select.querySelectorAll('optgroup')];
    expect(groups.map((g) => g.label)).toEqual(['t1', 't2']);
    const g1 = [...groups[0]!.querySelectorAll('option')];
    expect(g1.map((o) => o.textContent)).toEqual(['w1 · 负责人']);
    const g2 = [...groups[1]!.querySelectorAll('option')];
    expect(g2.map((o) => o.textContent)).toEqual(['w2']);
  });

  it('⑦ 团队聚合图谱：跨 Worker 合并建图 + 按 Worker 着色图例 + 聚合范围标注', async () => {
    mockFetch();
    render(KnowledgeSection);
    expect(await findByText('当前 Worker 图谱')).toBeTruthy();
    await click(getByRole('button', /团队聚合图谱/));
    // 聚合范围行（2 Workers）+ 聚合团队选择器（全部团队/t1/t2）
    expect(await findByText('聚合 2 个 Worker')).toBeTruthy();
    const teamSel = getByRole('combobox', '聚合团队') as HTMLSelectElement;
    expect([...teamSel.options].map((o) => o.textContent)).toEqual([
      '全部团队（2 Workers）',
      't1（1）',
      't2（1）',
    ]);
    // 切 2D 断言合并图：w1+w2 各 3 文件 → 6 节点；
    // v4 每 Worker 4 边（MEMORY.md 兜底 hub→memory/a、memory/b 两条结构边
    // + a.md 的 [[b]]/[[MEMORY]] 两条 wikilink 边）→ 共 8 边
    const svg = await switchTo2D();
    // v4：节点=chip（rect，无虚线框属性）；块框 rect 带 stroke-dasharray
    const chips = [...svg.querySelectorAll('rect')].filter(
      (r) => !r.getAttribute('stroke-dasharray'),
    );
    expect(chips.length).toBe(6);
    expect(svg.querySelectorAll('line').length).toBe(8);
    // 图例=两个 Worker（按 Agent 着色）——option 文案带后缀/计数，图例为精确名
    expect(queryAllByText('w1').length).toBeGreaterThanOrEqual(1);
    expect(queryAllByText('w2').length).toBeGreaterThanOrEqual(1);
    expect(queryByText('→ 引用方向')).toBeNull();
  });

  it('⑧ 选择记忆：worker 选择持久化 + 失效值回退（列表落地后校验）', async () => {
    mockFetch();
    window.localStorage.setItem('agentteams:kb:worker', 'w2');
    render(KnowledgeSection);
    const select = getByRole('combobox', /选择 Worker/) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('w2')); // 记忆恢复
    // 手动切回 w1 → 持久化更新
    await change(select, 'w1');
    expect(window.localStorage.getItem('agentteams:kb:worker')).toBe('w1');
  });

  it('⑨ 选择记忆：失效 worker（列表无此人）→ 回退默认推导，不卡死', async () => {
    mockFetch();
    window.localStorage.setItem('agentteams:kb:worker', 'ghost-worker');
    render(KnowledgeSection);
    const select = getByRole('combobox', /选择 Worker/) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('w1')); // 回退首名（推导默认）
    // 失效值不被当有效选择持久化——空选择=清除记忆键（回退=推导而非写入）
    expect(window.localStorage.getItem('agentteams:kb:worker')).toBeNull();
  });

  it('⑩ KB 面按 runtime 过滤：非 qwenpaw Worker 不进下拉（FUNC-10）', async () => {
    mockFetch();
    workersHolder.list.value = [
      { name: 'w1', team: 't1', role: 'team_leader', runtime: 'qwenpaw' },
      { name: 'w2', team: 't2', role: 'worker', runtime: 'openclaw' },
      { name: 'w3', team: 't2', role: 'worker', runtime: 'deepseek-harness' },
    ];
    render(KnowledgeSection);
    const select = getByRole('combobox', /选择 Worker/) as HTMLSelectElement;
    await waitFor(() => expect(select.value).toBe('w1'));
    const options = [...select.querySelectorAll('option')].map((o) => o.value);
    expect(options).toContain('w1');
    expect(options).not.toContain('w2');
    expect(options).not.toContain('w3');
  });

  it('⑪ 全非 qwenpaw → 空态横幅说明数据面专属原因（FUNC-10）', async () => {
    mockFetch();
    workersHolder.list.value = [
      { name: 'w2', team: 't2', role: 'worker', runtime: 'openclaw' },
    ];
    render(KnowledgeSection);
    const banner = await findByText(/知识库当前仅支持 QwenPaw 运行时的 Worker/);
    expect(banner).toBeTruthy();
    // 下拉空态文案同步切换
    expect(getByText('（无 QwenPaw Worker）')).toBeTruthy();
  });
});

// ── clusterGridLayout（2D v4 簇块网格布局——确定性几何单测）────────────────
describe('clusterGridLayout（2D v4 簇块网格布局）', () => {
  const node = (id: string, extra: Partial<GNode> = {}): GNode => ({
    id,
    path: id,
    label: id,
    deg: 0,
    isMemory: false,
    ...extra,
  });
  const pairsOf = (nodes: GNode[], edges: Array<[string, string]>) =>
    edges.filter(
      ([a, b]) =>
        nodes.some((n) => n.id === a) && nodes.some((n) => n.id === b),
    );
  interface Layout {
    pos: Map<string, { x: number; y: number }>;
    size: Map<string, { h: number; w: number }>;
  }
  const chipBox = (r: Layout, id: string) => {
    const p = r.pos.get(id)!;
    const s = r.size.get(id)!;
    return {
      x0: p.x - s.w / 2,
      x1: p.x + s.w / 2,
      y0: p.y - s.h / 2,
      y1: p.y + s.h / 2,
    };
  };
  const noOverlap = (r: Layout, ids: string[]) => {
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const a = chipBox(r, ids[i]!);
        const b = chipBox(r, ids[j]!);
        const sep =
          a.x1 <= b.x0 + 1e-6 ||
          b.x1 <= a.x0 + 1e-6 ||
          a.y1 <= b.y0 + 1e-6 ||
          b.y1 <= a.y0 + 1e-6;
        expect(sep, `${ids[i]} × ${ids[j]} 重叠`).toBe(true);
      }
    }
  };

  it('① 空图 → 默认视野，不炸', () => {
    const { view, blocks } = clusterGridLayout([], []);
    expect(view.width).toBeGreaterThan(0);
    expect(view.height).toBeGreaterThan(0);
    expect(blocks).toHaveLength(0);
  });

  it('② 单根 + 三文件 → hub 在上行，文件在下行，chip 互不重叠', () => {
    const nodes = [
      node('virtual:wiki', { virtual: true }),
      node('a.md'),
      node('b.md'),
      node('c.md'),
    ];
    const pairs: Array<[string, string]> = [
      ['virtual:wiki', 'a.md'],
      ['virtual:wiki', 'b.md'],
      ['virtual:wiki', 'c.md'],
    ];
    const r = clusterGridLayout(nodes, pairsOf(nodes, pairs));
    // 单簇 hub 在列顶（y 最小），文件行在其下
    const hub = r.pos.get('virtual:wiki')!;
    for (const f of ['a.md', 'b.md', 'c.md']) {
      expect(r.pos.get(f)!.y).toBeGreaterThan(hub.y);
      expect(Number.isFinite(r.pos.get(f)!.x)).toBe(true);
    }
    noOverlap(r, ['virtual:wiki', 'a.md', 'b.md', 'c.md']);
    // chip 尺寸齐备
    for (const n of nodes) expect(r.size.get(n.id)).toBeDefined();
  });

  it('③ 确定性：同输入两次 → 逐点相同', () => {
    const nodes = [
      node('virtual:wiki', { virtual: true }),
      node('virtual:personal', { virtual: true }),
      ...['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'f.md'].map((id) => node(id)),
    ];
    const pairs: Array<[string, string]> = [
      ['virtual:wiki', 'a.md'],
      ['virtual:wiki', 'b.md'],
      ['virtual:wiki', 'c.md'],
      ['virtual:personal', 'd.md'],
      ['virtual:personal', 'e.md'],
      ['virtual:personal', 'f.md'],
      ['a.md', 'd.md'], // 跨簇 wikilink（跨簇边走 hub 线层）
    ];
    const p = pairsOf(nodes, pairs);
    const r1 = clusterGridLayout(nodes, p);
    const r2 = clusterGridLayout(nodes, p);
    expect([...r1.pos.entries()]).toEqual([...r2.pos.entries()]);
    // v4 语义：a↔d 链接把两个 virtual 根连进同一分量 → 单簇单 hub（取首个 virtual）
    expect(r1.hubs).toEqual(['virtual:wiki']);
    // 断开链接 → 两个分量 → 两个 hub
    const p2 = pairs.filter(
      ([a, b]) =>
        !((a === 'a.md' && b === 'd.md') || (a === 'd.md' && b === 'a.md')),
    );
    expect(clusterGridLayout(nodes, p2).hubs).toEqual([
      'virtual:wiki',
      'virtual:personal',
    ]);
  });

  it('④ 孤立节点（无边）→ 自成单节点簇，位置有限', () => {
    const nodes = [
      node('virtual:wiki', { virtual: true }),
      node('a.md'),
      node('loner.md'),
    ];
    const r = clusterGridLayout(
      nodes,
      pairsOf(nodes, [['virtual:wiki', 'a.md']]),
    );
    const l = r.pos.get('loner.md')!;
    expect(Number.isFinite(l.x)).toBe(true);
    // v4 语义：孤立=独立连通分量=独立簇（hub=自身），不再挂末簇
    expect(r.sectorOf.get('loner.md')).toBe('loner.md');
    expect(r.hubs).toEqual(['virtual:wiki', 'loner.md']);
  });

  it('⑤ 聚合模式（agentOrder）→ 每 Worker 一个块，hub 优先 virtual 根，块不重叠', () => {
    const nodes = [
      node('w1::virtual:wiki', { virtual: true, agent: 'w1' }),
      node('w1::memory/a.md', { agent: 'w1' }),
      node('w1::memory/b.md', { agent: 'w1' }),
      node('w2::MEMORY.md', { agent: 'w2' }),
      node('w2::memory/c.md', { agent: 'w2' }),
    ];
    const pairs: Array<[string, string]> = [
      ['w1::virtual:wiki', 'w1::memory/a.md'],
      ['w1::virtual:wiki', 'w1::memory/b.md'],
      ['w2::MEMORY.md', 'w2::memory/c.md'],
    ];
    const r = clusterGridLayout(nodes, pairsOf(nodes, pairs), ['w1', 'w2']);
    expect(r.hubs).toEqual(['w1::virtual:wiki', 'w2::MEMORY.md']); // w2 无 virtual 根→最高度数文件
    // 每簇成员位置互异（chip 网格天然成立——含 chip 尺寸判重叠）
    noOverlap(
      r,
      nodes.map((n) => n.id),
    );
    // 两块包围盒不交（簇分离）
    const b1 = r.blocks[0]!;
    const b2 = r.blocks[1]!;
    const sep =
      b1.minX + b1.w <= b2.minX + 1e-6 ||
      b2.minX + b2.w <= b1.minX + 1e-6 ||
      b1.minY + b1.h <= b2.minY + 1e-6 ||
      b2.minY + b2.h <= b1.minY + 1e-6;
    expect(sep, '两块包围盒重叠').toBe(true);
  });

  it('⑥ 视野自适应：viewBox 包住全部节点（含留白）', () => {
    const nodes = [
      node('virtual:wiki', { virtual: true }),
      ...['a.md', 'b.md'].map((id) => node(id)),
    ];
    const r = clusterGridLayout(
      nodes,
      pairsOf(nodes, [
        ['virtual:wiki', 'a.md'],
        ['virtual:wiki', 'b.md'],
      ]),
    );
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    r.pos.forEach((p) => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    });
    expect(r.view.minX).toBeLessThanOrEqual(minX);
    expect(r.view.minY).toBeLessThanOrEqual(minY);
    expect(r.view.minX + r.view.width).toBeGreaterThanOrEqual(maxX);
    expect(r.view.minY + r.view.height).toBeGreaterThanOrEqual(maxY);
  });
});

// ── 2D v4：簇块分离 / chip 尺寸 / sectorOf 契约 ─────────────────────────────
describe('clusterGridLayout v4（簇块分离 + chip 尺寸）', () => {
  const node = (id: string, extra: Partial<GNode> = {}): GNode => ({
    id,
    path: id,
    label: id,
    deg: 0,
    isMemory: false,
    ...extra,
  });

  it('⑦ R=3 三簇 → 三块，块内 chip 互不重叠，块间包围盒不交', () => {
    const nodes = [
      node('r1', { virtual: true, deg: 3 }),
      node('r2', { virtual: true, deg: 3 }),
      node('r3', { virtual: true, deg: 3 }),
      ...['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'].map((id) =>
        node(id),
      ),
    ];
    const pairs: Array<[string, string]> = [
      ['r1', 'a1'],
      ['r1', 'a2'],
      ['r1', 'a3'],
      ['r2', 'b1'],
      ['r2', 'b2'],
      ['r2', 'b3'],
      ['r3', 'c1'],
      ['r3', 'c2'],
      ['r3', 'c3'],
    ];
    const r = clusterGridLayout(nodes, pairs);
    expect(r.hubs).toEqual(['r1', 'r2', 'r3']);
    expect(r.blocks).toHaveLength(3);
    for (const b of r.blocks) {
      for (const nd of nodes) {
        if (r.sectorOf.get(nd.id) !== b.hubId) continue;
        const p = r.pos.get(nd.id)!;
        expect(p.x).toBeGreaterThanOrEqual(b.minX - 1e-6);
        expect(p.x).toBeLessThanOrEqual(b.minX + b.w + 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(b.minY - 1e-6);
        expect(p.y).toBeLessThanOrEqual(b.minY + b.h + 1e-6);
      }
    }
  });

  it('⑧ chip 尺寸随标签宽度：长标签更宽且有上限', () => {
    const long = 'a-very-long-file-name-0123456789.md';
    const nodes = [node('hub', { virtual: true }), node(long), node('b.md')];
    const r = clusterGridLayout(nodes, [
      ['hub', long],
      ['hub', 'b.md'],
    ]);
    const sl = r.size.get(long)!;
    const sb = r.size.get('b.md')!;
    expect(sl.w).toBeGreaterThan(sb.w);
    expect(sl.w).toBeLessThanOrEqual(KB2D.MAX_W + 1e-6);
    expect(sb.w).toBeGreaterThanOrEqual(KB2D.MIN_W);
  });

  it('⑩ 无 virtual 根 → hub=分量内最高度数文件（v3 升序 bug 回归）', () => {
    const nodes = [
      node('leaf.md'),
      node('MEMORY.md'),
      node('x.md'),
      node('y.md'),
    ];
    const r = clusterGridLayout(nodes, [
      ['MEMORY.md', 'leaf.md'],
      ['MEMORY.md', 'x.md'],
      ['MEMORY.md', 'y.md'],
    ]);
    expect(r.hubs).toEqual(['MEMORY.md']); // 星心=最高度，不是首字母序
    expect(r.sectorOf.get('leaf.md')).toBe('MEMORY.md');
  });

  it('⑨ sectorOf 全覆盖（每节点恰属一个簇）', () => {
    const nodes = [
      node('r1', { virtual: true }),
      node('a.md'),
      node('loner.md'),
    ];
    const { sectorOf, hubs } = clusterGridLayout(nodes, [['r1', 'a.md']]);
    expect(hubs).toEqual(['r1', 'loner.md']); // 孤立节点独立成簇
    expect(sectorOf.size).toBe(nodes.length);
    nodes.forEach((nd) => expect(sectorOf.get(nd.id)).toBeDefined());
    expect(sectorOf.get('loner.md')).toBe('loner.md');
  });
});

describe('2D 缩放/聚焦纯函数（v3）', () => {
  const fit = { minX: -100, minY: -50, width: 200, height: 100 };

  it('focusView：空集 → null；四点包围盒 + 留白精确', () => {
    expect(focusView([])).toBeNull();
    const v = focusView(
      [
        { x: -10, y: -5 },
        { x: 10, y: -5 },
        { x: -10, y: 5 },
        { x: 10, y: 5 },
      ],
      70,
    )!;
    expect(v.minX).toBe(-80);
    expect(v.minY).toBe(-75);
    expect(v.width).toBe(160);
    expect(v.height).toBe(150); // (5-(-5)) + 2*70
  });

  it('clampZoomView：范围内直通；超上限钳 8×（中心锚）；超下限钳 0.25×', () => {
    expect(clampZoomView(fit, fit)).toBe(fit);
    const zoomed = clampZoomView(
      {
        ...fit,
        width: fit.width / 16,
        height: fit.height / 16,
        minX: fit.minX + (fit.width / 16) * 0.5,
        minY: fit.minY + (fit.height / 16) * 0.5,
      },
      fit,
    );
    expect(zoomed.width).toBeCloseTo(fit.width / 8, 6);
    // 中心锚：钳制后中心不变
    const cx0 = fit.minX + (fit.width / 16) * 0.5 + fit.width / 16 / 2;
    expect(zoomed.minX + zoomed.width / 2).toBeCloseTo(cx0, 6);
    const out = clampZoomView(
      { ...fit, width: fit.width * 8, height: fit.height * 8 },
      fit,
    );
    expect(out.width).toBeCloseTo(fit.width * 4, 6); // 0.25× = 视野 4× fit
  });
});

describe('KnowledgeGraph v3（缩放/聚焦交互）', () => {
  afterEach(cleanup); // 组件用例间清 DOM（文件级无全局 cleanup）
  function smallGraph() {
    const n = (id: string, extra: Partial<GNode> = {}): GNode => ({
      id,
      path: id,
      label: id,
      deg: 0,
      isMemory: false,
      ...extra,
    });
    const nodes = [
      n('virtual:wiki', { virtual: true, deg: 2 }),
      n('a.md', { deg: 1 }),
      n('b.md', { deg: 1 }),
      n('virtual:notes', { virtual: true, deg: 1 }),
      n('c.md', { deg: 1 }),
    ];
    const pairs: Array<[string, string]> = [
      ['virtual:wiki', 'a.md'],
      ['virtual:wiki', 'b.md'],
      ['virtual:notes', 'c.md'],
    ];
    const { pos, size, blocks, view, sectorOf, hubs } = clusterGridLayout(
      nodes,
      pairs,
    );
    return { nodes, pos, size, blocks, view, sectorOf, hubs };
  }
  const renderGraph = (g: ReturnType<typeof smallGraph>) =>
    render(KnowledgeGraph, {
      nodes: g.nodes,
      edges: [],
      pos: g.pos,
      size: g.size,
      blocks: g.blocks,
      view: g.view,
      sectorOf: g.sectorOf,
      hubs: g.hubs,
      onSelect: () => {},
    });
  const svgOf = (container: HTMLElement) =>
    container.querySelector('svg') as SVGSVGElement;
  const labelParent = (svg: SVGSVGElement, label: string) => {
    const t = [...svg.querySelectorAll('text')].find(
      (x) => x.textContent === label,
    );
    expect(t, `label ${label} 未渲染`).toBeTruthy();
    return t!.parentElement!;
  };

  it('⑩ wheel 缩放：宽度按 1/1.18 收缩；连缩多次钳制在 0.25×（fit*4）', async () => {
    const g = smallGraph();
    const { container } = renderGraph(g);
    const svg = svgOf(container);
    const w0 = g.view.width;
    svg.dispatchEvent(
      new WheelEvent('wheel', { deltaY: -100, cancelable: true }),
    );
    await nextTick();
    const vb1 = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect(vb1[2]).toBeCloseTo(w0 / 1.18, 6);
    for (let i = 0; i < 80; i += 1) {
      svg.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 100, cancelable: true }),
      );
      await nextTick();
    }
    const vb2 = svg.getAttribute('viewBox')!.split(' ').map(Number);
    expect(vb2[2]).toBeLessThanOrEqual(w0 * 4 + 1e-6);
  });

  it('⑪ 点簇根=聚焦：chip 出现 + 非簇节点淡出 0.1（恰好 2 个）', async () => {
    const g = smallGraph();
    const { container } = renderGraph(g);
    const svg = svgOf(container);
    await click(labelParent(svg, 'virtual:wiki'));
    const chip = getByRole('button', /退出/);
    expect(chip.textContent).toContain('virtual:wiki');
    const dimmed = [...svg.querySelectorAll('rect')].filter(
      (c) => c.getAttribute('fill-opacity') === '0.06',
    );
    expect(dimmed.length).toBe(2); // virtual:notes + c.md
  });

  it('⑫ Esc 退出聚焦：chip 消失', async () => {
    const g = smallGraph();
    const { container } = renderGraph(g);
    const svg = svgOf(container);
    await click(labelParent(svg, 'virtual:wiki'));
    expect(getByRole('button', /退出/)).toBeTruthy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(queryByRole('button', /退出/)).toBeNull();
  });

  it('⑬ 文件节点双击=邻域聚焦（chip 带节点名）', async () => {
    const g = smallGraph();
    const { container } = renderGraph(g);
    const svg = svgOf(container);
    labelParent(svg, 'a.md').dispatchEvent(
      new MouseEvent('dblclick', { bubbles: true, cancelable: true }),
    );
    await nextTick();
    const chip = getByRole('button', /a\.md/);
    expect(chip.textContent).toContain('a.md');
  });
});

// ── 12.12 回归：「簇重叠」行堆叠真根因 + CJK 字宽（双端同款修复）────────────
describe('clusterGridLayout 12.12 回归（簇重叠行堆叠 + CJK 字宽）', () => {
  const node = (id: string, extra: Partial<GNode> = {}): GNode => ({
    id,
    path: id,
    label: id,
    deg: 0,
    isMemory: false,
    ...extra,
  });
  const pairsOf = (nodes: GNode[], edges: Array<[string, string]>) =>
    edges.filter(
      ([a, b]) =>
        nodes.some((n) => n.id === a) && nodes.some((n) => n.id === b),
    );

  it('⑭ 多行堆叠：行高不等 → 无跨行重叠（「簇重叠」真根因回归）', () => {
    const long = '系统架构与部署方案设计说明文档'; // 15 CJK → MAX_W clamp
    const nodes: GNode[] = [node('w-a'), node('w-b'), node('w-c'), node('w-d')];
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < 40; i += 1) {
      const id = `w-a/f${i}`;
      nodes.push(node(id, { label: `${long}A${i}` }));
      pairs.push(['w-a', id]);
    }
    nodes.push(node('w-b/f0', { label: `${long}B` }));
    pairs.push(['w-b', 'w-b/f0']);
    for (let i = 0; i < 8; i += 1) {
      const id = `w-c/f${i}`;
      nodes.push(node(id, { label: `${long}C${i}` }));
      pairs.push(['w-c', id]);
    }
    for (let i = 0; i < 4; i += 1) {
      const id = `w-d/f${i}`;
      nodes.push(node(id, { label: `${long}D${i}` }));
      pairs.push(['w-d', id]);
    }
    const r = clusterGridLayout(nodes, pairsOf(nodes, pairs));
    const ids = nodes.map((n) => n.id);
    for (let i = 0; i < ids.length; i += 1) {
      for (let j = i + 1; j < ids.length; j += 1) {
        const pa = r.pos.get(ids[i]!)!;
        const sa = r.size.get(ids[i]!)!;
        const pb = r.pos.get(ids[j]!)!;
        const sb = r.size.get(ids[j]!)!;
        const sep =
          pa.x + sa.w / 2 <= pb.x - sb.w / 2 + 1e-6 ||
          pb.x + sb.w / 2 <= pa.x - sa.w / 2 + 1e-6 ||
          pa.y + sa.h / 2 <= pb.y - sb.h / 2 + 1e-6 ||
          pb.y + sb.h / 2 <= pa.y - sa.h / 2 + 1e-6;
        expect(sep, `${ids[i]} × ${ids[j]} 重叠`).toBe(true);
      }
    }
    const bs = r.blocks;
    for (let i = 0; i < bs.length; i += 1) {
      for (let j = i + 1; j < bs.length; j += 1) {
        const bi = bs[i]!;
        const bj = bs[j]!;
        const sep =
          bi.minX + bi.w <= bj.minX + 1e-6 ||
          bj.minX + bj.w <= bi.minX + 1e-6 ||
          bi.minY + bi.h <= bj.minY + 1e-6 ||
          bj.minY + bj.h <= bi.minY + 1e-6;
        expect(sep, `${bi.hubId} × ${bj.hubId} 块重叠`).toBe(true);
      }
    }
  });

  it('⑮ CJK 字宽加权：中文名 chip 不再低估（与插件同款）', () => {
    expect(chipWidth('知识库')).toBe(3 * KB2D.FONT_W_CJK + KB2D.CHIP_PAD_X * 2);
    expect(chipWidth('知识库架构设计')).toBe(
      7 * KB2D.FONT_W_CJK + KB2D.CHIP_PAD_X * 2,
    );
    // 纯拉丁维持原估宽；过短照旧钳到 MIN_W
    expect(chipWidth('ab')).toBe(KB2D.MIN_W);
  });
});
