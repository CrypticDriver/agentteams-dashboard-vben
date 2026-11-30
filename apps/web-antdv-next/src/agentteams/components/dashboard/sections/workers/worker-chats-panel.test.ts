import type { ChatSpec } from './worker-chats-panel';

import {
  cleanup,
  keydown,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildSpawnChatRows,
  formatTs,
  isSpawnChat,
  renderContentBlock,
  spawnChatKey,
} from './worker-chats-panel';
import WorkerChatsPanel from './worker-chats-panel.vue';

const CHATS = [
  {
    id: 'c1',
    name: 'matrix:!room1:matrix.local',
    channel: 'matrix',
    updated_at: '2026-09-19T10:00:00Z',
    pinned: false,
    archived: false,
  },
];
const DETAIL = {
  messages: [
    { id: 'm1', role: 'user', content: [{ type: 'text', text: 'hello' }] },
    {
      id: 'm2',
      role: 'assistant',
      content: [
        { type: 'text', text: 'running…' },
        { type: 'tool_call', name: 'execute_shell_command' },
      ],
    },
  ],
  status: 'idle',
};

const BASE = '/api/agentteams/workers/w1/chats';
const LIST_HEADER = '会话（只读 · Agent 上下文）';
const HIDDEN_TEXT =
  '当前无可见会话——仅可查看你所加入房间内的会话；Controller 版本未含会话端点或无该 Worker 访问权时同样显示此提示。';
const EMPTY_LIST_TEXT =
  '当前账号在此 Worker 的可见范围内没有会话（L2 仅自己所在房间）。';
const EMPTY_SPAWN_TEXT = '暂无子代理会话（该 Worker 当前没有子代理会话）。';
const CONTEXT_TEXT =
  'Agent 上下文视图——可能含压缩历史与未发送的工具调用/输出，与实发房间消息不同。';
const DETAIL_HIDDEN_TEXT =
  '该会话不可见（不在你的访问范围内，或 Controller 不再持有它）。';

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

function matches(text: string, matcher: Matcher): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => matches(ownText(el), matcher));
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

/** `screen.queryByText`：没有返回 null，多于一个抛错。 */
function queryByText(matcher: Matcher): HTMLElement | null {
  const found = allByText(matcher);
  if (found.length > 1) {
    throw new Error(`文本 ${String(matcher)} 命中多个：${found.length}`);
  }
  return found[0] ?? null;
}

/** `screen.findByText`。 */
function findByText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher));
}

/** `screen.getByRole('button', { name })`：aria-label 优先，否则取文本。 */
function getButton(name: RegExp): HTMLElement {
  const found = queryAll('button, [role="button"]').filter((el) =>
    name.test(norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLElement;
}

function tab(name: RegExp): HTMLElement {
  const found = queryAll('[role="tab"]').filter((el) =>
    name.test(norm(el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(`tab ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLElement;
}

// ── 原版测试的 fetch 桩（按调用序号取应答）──

interface FetchResult {
  body: unknown;
  status: number;
}
let results: FetchResult[] = [];
let calls: Array<{ method: string; url: string }> = [];

function mockFetch(results_: FetchResult[]) {
  results = results_;
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const idx = calls.length;
    calls.push({ url, method: (init?.method ?? 'GET').toUpperCase() });
    const r = results[idx] ?? results[0];
    const status = r ? r.status : 200;
    const payload = r ? r.body : CHATS;
    return {
      ok: status < 400,
      status,
      json: async () => payload,
    } as Response;
  });
  vi.stubGlobal('fetch', fn);
}

// ── 补充用例的 fetch 桩（按路径路由，记录完整 init）──

interface Recorded {
  init: RequestInit | undefined;
  method: string;
  url: string;
}

type Reply = Promise<Response> | Response;

interface Routes {
  detail?: (chatId: string) => Reply;
  list?: () => Reply;
  status?: (chatId: string) => Reply;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function html(status: number): Response {
  return new Response('<html>Bad Gateway</html>', {
    status,
    headers: { 'content-type': 'text/html' },
  });
}

function failWith(reason: unknown): Promise<Response> {
  return new Promise<Response>((_resolve, reject) => {
    reject(reason);
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function installServer(routes: Routes = {}) {
  const recorded: Recorded[] = [];
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      recorded.push({
        init,
        method: (init?.method ?? 'GET').toUpperCase(),
        url,
      });
      if (url === BASE) return routes.list ? routes.list() : json(CHATS);
      if (!url.startsWith(`${BASE}/`)) return json({ error: 'not found' }, 404);
      const rest = url.slice(BASE.length + 1);
      if (rest.endsWith('/status')) {
        const chatId = decodeURIComponent(rest.slice(0, -'/status'.length));
        return routes.status
          ? routes.status(chatId)
          : json({ detail: 'Not Found' }, 404);
      }
      return routes.detail
        ? routes.detail(decodeURIComponent(rest))
        : json(DETAIL);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls: recorded,
    fetchMock,
    urls: () => recorded.map((call) => call.url),
    count: (url: string) => recorded.filter((call) => call.url === url).length,
  };
}

async function openFirstChat() {
  await findByText(LIST_HEADER);
  userClick(getButton(/matrix:!room1/));
}

describe('C WorkerChatsPanel（#1295 消费）', () => {
  beforeEach(() => {
    calls = [];
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('① GET 200 → 会话列表（名称/channel/时间）', async () => {
    mockFetch([{ status: 200, body: CHATS }]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    const found = await findByText(LIST_HEADER);
    expect(found.isConnected).toBe(true);
    expect(getByText('matrix:!room1:matrix.local').isConnected).toBe(true);
    expect(calls[0]?.url).toBe('/api/agentteams/workers/w1/chats');
  });

  it('② GET 404（旧 Controller / L2 边界外）→ 占位横幅（不渲染空列表）', async () => {
    mockFetch([{ status: 404, body: { detail: 'Not Found' } }]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    const found = await findByText(/当前无可见会话/);
    expect(found.isConnected).toBe(true);
    expect(queryByText(LIST_HEADER)).toBeNull();
  });

  it('③ GET 502（worker 不可达）→ 错误横幅 + 重试', async () => {
    mockFetch([{ status: 502, body: { error: 'worker unreachable' } }]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    const found = await findByText(/worker unreachable/);
    expect(found.isConnected).toBe(true);
    expect(getButton(/重试/).isConnected).toBe(true);
  });

  it('④ 点开会话 → 详情含 Agent 上下文标注 + 消息（文本块 + 工具块）', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 404, body: { detail: 'Not Found' } }, // status（旧 runtime 隐藏灯）
      { status: 200, body: DETAIL },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    const found = await findByText(/Agent 上下文视图/);
    expect(found.isConnected).toBe(true);
    expect(getByText('hello').isConnected).toBe(true);
    expect(getByText('🔧 execute_shell_command').isConnected).toBe(true);
  });

  it('⑤ status running → running 徽章', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 200, body: { status: 'running' } },
      { status: 200, body: DETAIL },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    const found = await findByText('running');
    expect(found.isConnected).toBe(true);
  });

  it('⑥ status idle → idle 徽章', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 200, body: { status: 'idle' } },
      { status: 200, body: DETAIL },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    const found = await findByText('idle');
    expect(found.isConnected).toBe(true);
  });

  it('⑦ 详情 404（chat 不存在 / L2 边界外）→ soft hidden 占位（不显示红 banner）', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 404, body: { detail: 'Not Found' } }, // status
      { status: 404, body: { detail: 'Chat not found: c1' } },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    const found = await findByText(/该会话不可见/);
    expect(found.isConnected).toBe(true);
    expect(queryByText(/详情加载失败/)).toBeNull();
  });

  it('⑦b 详情 403（无权限）→ 同 404 走 hidden 占位', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 404, body: { detail: 'Not Found' } }, // status
      { status: 403, body: { detail: 'forbidden' } },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    const found = await findByText(/该会话不可见/);
    expect(found.isConnected).toBe(true);
    expect(queryByText(/详情加载失败/)).toBeNull();
  });

  it('⑧ 返回列表按钮可用', async () => {
    mockFetch([
      { status: 200, body: CHATS },
      { status: 404, body: { detail: 'Not Found' } },
      { status: 200, body: DETAIL },
    ]);
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    userClick(getButton(/matrix:!room1/));
    await findByText(/Agent 上下文视图/);
    userClick(getButton(/返回列表/));
    const found = await findByText(LIST_HEADER);
    expect(found.isConnected).toBe(true);
  });
});

// ── 以下为原版测试未覆盖、源码里有的分支 ──

const KIND_CHATS: ChatSpec[] = [
  {
    id: 'c1',
    name: 'matrix:!room1:matrix.local',
    channel: 'matrix',
    updated_at: '2026-09-19T10:00:00Z',
  },
  { id: 'c2-archived-chat', pinned: true, archived: true },
  {
    id: 's-root',
    session_id: 'sub-root',
    name: '根子代理',
    source: 'subagent',
    status: 'running',
    channel: 'console',
    updated_at: '2026-09-19T09:00:00Z',
  },
  {
    id: 's-kid',
    session_id: 'sub-kid',
    name: '二层子代理',
    parent_session_id: 'sub-root',
    status: 'idle',
    pinned: true,
    archived: true,
  },
  {
    id: 's-grand',
    session_id: 'sub-grand',
    name: '三层子代理',
    parent_session_id: 'sub-kid',
  },
  {
    id: 's-great',
    session_id: 'sub-great',
    name: '四层子代理',
    parent_session_id: 'sub-grand',
  },
  {
    id: 's-deep',
    session_id: 'sub-deep',
    name: '五层子代理',
    parent_session_id: 'sub-great',
  },
  { id: 'spawn-old-0123456789', meta: { spawn: true } },
];

function spawnRow(sessionId: string): HTMLElement {
  return must(`[aria-label="查看会话 ${sessionId}"]`);
}

function spawnRowLabels(): string[] {
  return queryAll('[role="button"][aria-label^="查看会话 "]').map(
    (el) => el.getAttribute('aria-label') ?? '',
  );
}

function caretOf(row: HTMLElement): HTMLButtonElement {
  const caret = row.querySelector<HTMLButtonElement>(
    'button[aria-label="展开/收起子会话"]',
  );
  if (!caret) throw new Error('该行没有展开/收起按钮');
  return caret;
}

async function mountKindTabs(routes: Routes = {}) {
  const server = installServer({ list: () => json(KIND_CHATS), ...routes });
  const wrapper = mountBody(WorkerChatsPanel, {
    workerName: 'w1',
    showKindTabs: true,
  });
  await findByText(LIST_HEADER);
  return { server, wrapper };
}

describe('WorkerChatsPanel 只读（无写请求）', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function expectReadOnly(recorded: Recorded[]) {
    for (const call of recorded) {
      expect(call.method).toBe('GET');
      expect(call.init).toEqual({ cache: 'no-store' });
      expect(call.url).toMatch(
        /^\/api\/agentteams\/workers\/w1\/chats(?:\/[^/]+(?:\/status)?)?$/,
      );
    }
  }

  it('房间抽屉形态：列表 → 详情 → 刷新状态 → 返回 → 刷新，全部是 GET', async () => {
    const server = installServer({ status: () => json({ status: 'idle' }) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(CONTEXT_TEXT);
    await findByText('idle');
    userClick(getButton(/刷新状态/));
    await vi.waitFor(() => expect(server.count(`${BASE}/c1/status`)).toBe(2));
    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
    userClick(getButton(/^刷新$/));
    await vi.waitFor(() => expect(server.count(BASE)).toBe(2));
    await settle();

    expect(server.urls()).toEqual([
      BASE,
      `${BASE}/c1/status`,
      `${BASE}/c1`,
      `${BASE}/c1/status`,
      BASE,
    ]);
    expectReadOnly(server.calls);
  });

  it('Worker 详情形态（双 tab）：切 tab、展开/收起、进详情、刷新状态、返回、刷新，全部是 GET', async () => {
    const { server } = await mountKindTabs({
      status: () => json({ status: 'running' }),
    });

    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));
    userClick(caretOf(spawnRow('sub-root')));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(2));
    userClick(caretOf(spawnRow('sub-root')));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    userClick(spawnRow('sub-root'));
    await findByText(CONTEXT_TEXT);
    await findByText('running');
    userClick(getButton(/刷新状态/));
    await vi.waitFor(() =>
      expect(server.count(`${BASE}/s-root/status`)).toBe(2),
    );
    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
    userClick(getButton(/^刷新$/));
    await vi.waitFor(() => expect(server.count(BASE)).toBe(2));

    userClick(tab(/智能体会话/));
    await vi.waitFor(() =>
      expect(getButton(/matrix:!room1/).isConnected).toBe(true),
    );
    userClick(getButton(/matrix:!room1/));
    await findByText(CONTEXT_TEXT);
    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
    await settle();

    expect(server.urls()).toEqual([
      BASE,
      `${BASE}/s-root/status`,
      `${BASE}/s-root`,
      `${BASE}/s-root/status`,
      BASE,
      `${BASE}/c1/status`,
      `${BASE}/c1`,
    ]);
    expectReadOnly(server.calls);
  });
});

describe('WorkerChatsPanel 列表加载', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('请求发出前显示「会话加载中…」', async () => {
    const gate = deferred<Response>();
    installServer({ list: () => gate.promise });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    expect(norm(document.body.textContent)).toBe('会话加载中…');
    gate.resolve(json(CHATS));
    await findByText(LIST_HEADER);
    expect(queryByText('会话加载中…')).toBeNull();
  });

  it('列表行：名称 + id · channel · 本地时间；无 name 取 id 前 8 位；置顶/已归档徽章', async () => {
    const ts = new Date(2026, 8, 19, 18, 5).toISOString();
    installServer({
      list: () =>
        json([
          { id: 'c1', name: '有名字', channel: 'matrix', updated_at: ts },
          { id: 'c2-archived-chat', pinned: true, archived: true },
          { id: 'c3', updated_at: 'not-a-date' },
        ]),
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);

    const rows = queryAll('button.w-full');
    expect(rows).toHaveLength(3);
    expect(norm(rows[0]?.querySelector('span.truncate')?.textContent)).toBe(
      '有名字',
    );
    expect(norm(rows[0]?.querySelector('p')?.textContent)).toBe(
      'c1 · matrix · 2026-09-19 18:05',
    );
    expect(rows[0]?.querySelectorAll('[data-slot="badge"]')).toHaveLength(0);

    expect(norm(rows[1]?.querySelector('span.truncate')?.textContent)).toBe(
      'c2-archi',
    );
    expect(norm(rows[1]?.querySelector('p')?.textContent)).toBe(
      'c2-archived-chat',
    );
    expect(
      [...(rows[1]?.querySelectorAll('[data-slot="badge"]') ?? [])].map((el) =>
        norm(el.textContent),
      ),
    ).toEqual(['置顶', '已归档']);

    expect(norm(rows[2]?.querySelector('p')?.textContent)).toBe(
      'c3 · not-a-date',
    );
    for (const icon of queryAll('svg')) {
      expect(icon.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it.each([
    ['数组', CHATS, false],
    ['{ chats }', { chats: CHATS }, false],
    ['{ items }', { items: CHATS }, false],
    ['空数组', [], true],
    ['无法识别的对象', { data: CHATS }, true],
  ])('响应形态 %s', async (_label, body, empty) => {
    installServer({ list: () => json(body) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    expect(queryByText(EMPTY_LIST_TEXT) !== null).toBe(empty);
    expect(queryByText('matrix:!room1:matrix.local') === null).toBe(empty);
  });

  it('404 → 占位横幅全文，无列表、无红色错误、无重试', async () => {
    installServer({ list: () => json({ detail: 'Not Found' }, 404) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(HIDDEN_TEXT);
    expect(queryByText(LIST_HEADER)).toBeNull();
    expect(queryByText(/会话加载失败/)).toBeNull();
    expect(queryAll('button')).toHaveLength(0);
  });

  it('403 → 与 404 相同的占位横幅（不提示无权限）', async () => {
    installServer({ list: () => json({ detail: 'forbidden' }, 403) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(HIDDEN_TEXT);
    expect(queryByText(LIST_HEADER)).toBeNull();
    expect(queryByText(/会话加载失败/)).toBeNull();
    expect(queryByText(/forbidden/)).toBeNull();
    expect(queryAll('button')).toHaveLength(0);
  });

  it.each([
    [
      'detail 优先',
      () => json({ detail: 'D', message: 'M', error: 'E' }, 500),
      'D',
    ],
    ['其次 message', () => json({ message: 'M', error: 'E' }, 500), 'M'],
    ['再次 error', () => json({ error: 'E' }, 503), 'E'],
    ['JSON 无可用字段 → HTTP 状态码', () => json({}, 500), 'HTTP 500'],
    ['非 JSON → HTTP 状态码', () => html(502), 'HTTP 502'],
    ['401 也走错误横幅', () => json({ error: 'nope' }, 401), 'nope'],
  ])('5xx 等错误：%s', async (_label, list, expected) => {
    installServer({ list });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(`会话加载失败：${expected}`);
    expect(getButton(/重试/).isConnected).toBe(true);
    expect(queryByText(LIST_HEADER)).toBeNull();
    expect(queryByText(/当前无可见会话/)).toBeNull();
  });

  it.each([
    ['Error → 取 message', new Error('Failed to fetch'), 'Failed to fetch'],
    ['非 Error → 网络错误', 'offline', '网络错误'],
  ])('网络错误：%s', async (_label, reason, expected) => {
    installServer({ list: () => failWith(reason) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(`会话加载失败：${expected}`);
    expect(getButton(/重试/).isConnected).toBe(true);
  });

  it('重试：再发一次同样的 GET；进行中仍是错误横幅；成功后出列表', async () => {
    const gate = deferred<Response>();
    let attempt = 0;
    const server = installServer({
      list: () => {
        attempt += 1;
        return attempt === 1
          ? json({ error: 'worker unreachable' }, 502)
          : gate.promise;
      },
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText('会话加载失败：worker unreachable');

    userClick(getButton(/重试/));
    await vi.waitFor(() => expect(server.calls).toHaveLength(2));
    await settle();
    expect(getByText('会话加载失败：worker unreachable').isConnected).toBe(
      true,
    );
    expect(queryByText('会话加载中…')).toBeNull();

    gate.resolve(json(CHATS));
    await findByText(LIST_HEADER);
    expect(queryByText(/会话加载失败/)).toBeNull();
    expect(getByText('matrix:!room1:matrix.local').isConnected).toBe(true);
    expect(server.calls.map((call) => [call.method, call.url])).toEqual([
      ['GET', BASE],
      ['GET', BASE],
    ]);
    expect(server.calls[1]?.init).toEqual({ cache: 'no-store' });
  });

  it('重试再次失败 → 错误文案更新为新的原因', async () => {
    let attempt = 0;
    installServer({
      list: () => {
        attempt += 1;
        return attempt === 1
          ? json({ error: 'first' }, 500)
          : failWith(new Error('second'));
      },
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText('会话加载失败：first');
    userClick(getButton(/重试/));
    const found = await findByText('会话加载失败：second');
    expect(found.isConnected).toBe(true);
  });

  it('刷新：重新 GET 列表并显示新数据；刷新失败落到错误横幅', async () => {
    let attempt = 0;
    const server = installServer({
      list: () => {
        attempt += 1;
        if (attempt === 1) return json(CHATS);
        if (attempt === 2) return json([{ id: 'c9', name: '新会话' }]);
        return json({ message: 'boom' }, 500);
      },
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);

    userClick(getButton(/^刷新$/));
    await findByText('新会话');
    expect(queryByText('matrix:!room1:matrix.local')).toBeNull();
    expect(server.count(BASE)).toBe(2);

    userClick(getButton(/^刷新$/));
    await findByText('会话加载失败：boom');
    expect(server.count(BASE)).toBe(3);
  });

  it('workerName 与 chatId 都经 encodeURIComponent 进路径', async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        seen.push(url);
        if (url.endsWith('/chats')) {
          return json([{ id: 'a/b c', name: '怪 id' }]);
        }
        return url.endsWith('/status') ? json({ status: 'idle' }) : json({});
      }),
    );
    mountBody(WorkerChatsPanel, { workerName: 'w 1/甲' });
    await findByText(LIST_HEADER);
    userClick(getButton(/怪 id/));
    await findByText(CONTEXT_TEXT);
    const base = '/api/agentteams/workers/w%201%2F%E7%94%B2/chats';
    expect(seen).toEqual([
      base,
      `${base}/a%2Fb%20c/status`,
      `${base}/a%2Fb%20c`,
    ]);
    expect(norm(must('span.font-mono').textContent)).toBe('a/b c');
  });
});

describe('WorkerChatsPanel 详情与状态灯', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('详情请求进行中仍停在列表（原版无详情加载态）；到达后进入详情', async () => {
    const gate = deferred<Response>();
    installServer({ detail: () => gate.promise });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await settle();
    expect(getByText(LIST_HEADER).isConnected).toBe(true);
    expect(queryByText(CONTEXT_TEXT)).toBeNull();

    gate.resolve(json(DETAIL));
    await findByText(CONTEXT_TEXT);
    expect(queryByText(LIST_HEADER)).toBeNull();
    expect(norm(must('span.font-mono').textContent)).toBe('c1');
  });

  it.each([
    [
      'detail 优先',
      () => json({ detail: 'D', message: 'M', error: 'E' }, 500),
      'D',
    ],
    ['其次 message', () => json({ message: 'M', error: 'E' }, 500), 'M'],
    ['再次 error', () => json({ error: 'E' }, 502), 'E'],
    ['JSON 无可用字段 → HTTP 状态码', () => json({}, 500), 'HTTP 500'],
    ['非 JSON → HTTP 状态码', () => html(502), 'HTTP 502'],
  ])('详情 5xx：%s → 红色横幅，仍可返回', async (_label, detail, expected) => {
    installServer({ detail });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(`详情加载失败：${expected}`);
    expect(getByText(CONTEXT_TEXT).isConnected).toBe(true);
    expect(queryByText(DETAIL_HIDDEN_TEXT)).toBeNull();
    expect(queryByText('该会话暂无消息。')).toBeNull();
    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
  });

  it.each([
    ['Error → 取 message', new Error('Failed to fetch'), 'Failed to fetch'],
    ['非 Error → 网络错误', 'offline', '网络错误'],
  ])('详情网络错误：%s', async (_label, reason, expected) => {
    installServer({ detail: () => failWith(reason) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    const found = await findByText(`详情加载失败：${expected}`);
    expect(found.isConnected).toBe(true);
  });

  it.each([
    [404, { detail: 'Chat not found: c1' }],
    [403, { detail: 'forbidden' }],
  ])('详情 %i → 灰色占位全文，不回显服务端原因', async (status, body) => {
    installServer({ detail: () => json(body, status) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(DETAIL_HIDDEN_TEXT);
    expect(queryByText(/详情加载失败/)).toBeNull();
    expect(queryByText(new RegExp(body.detail))).toBeNull();
    expect(getByText(CONTEXT_TEXT).isConnected).toBe(true);
  });

  it.each([
    ['messages 为空数组', { messages: [] }],
    ['没有 messages 字段', {}],
  ])('%s → 「该会话暂无消息。」', async (_label, body) => {
    installServer({ detail: () => json(body) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    const found = await findByText('该会话暂无消息。');
    expect(found.isConnected).toBe(true);
  });

  it('消息渲染：角色回退、字符串内容、工具块、JSON 截断、空块过滤', async () => {
    const long = { kind: 'blob', data: 'x'.repeat(300) };
    installServer({
      detail: () =>
        json({
          messages: [
            { id: 'm1', role: 'user', type: 'ignored', content: 'plain text' },
            {
              id: 'm2',
              type: 'tool',
              content: [
                { tool_name: 'read_file' },
                { type: 'tool_result' },
                { type: 'text', text: '' },
                { type: 'image', url: 'u' },
                long,
              ],
            },
            { content: null },
          ],
        }),
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(CONTEXT_TEXT);

    const cards = queryAll(String.raw`.max-h-\[60vh\] > div`);
    expect(cards).toHaveLength(3);
    const labels = cards.map((card) =>
      norm(card.querySelector('span.uppercase')?.textContent),
    );
    expect(labels).toEqual(['user', 'tool', 'message']);
    const blocks = cards.map((card) =>
      [...card.querySelectorAll('p')].map((p) => p.textContent),
    );
    expect(blocks[0]).toEqual(['plain text']);
    expect(blocks[1]).toEqual([
      '🔧 read_file',
      '🔧 tool_result',
      '{"type":"image","url":"u"}',
      `${JSON.stringify(long).slice(0, 200)}…`,
    ]);
    expect(blocks[2]).toEqual([]);
    for (const p of queryAll(String.raw`.max-h-\[60vh\] > div > p`)) {
      expect(p.className.split(/\s+/).toSorted()).toEqual(
        ['break-all', 'font-mono', 'text-xs', 'whitespace-pre-wrap'].toSorted(),
      );
    }
  });

  it.each([
    ['running', { status: 'running' }, 'running'],
    ['idle', { status: 'idle' }, 'idle'],
    ['其他取值一律 idle', { status: 'paused' }, 'idle'],
    ['缺 status 字段一律 idle', {}, 'idle'],
  ])('状态灯 %s', async (_label, body, expected) => {
    installServer({ status: () => json(body) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(CONTEXT_TEXT);
    await vi.waitFor(() =>
      expect(
        queryAll('[data-slot="badge"]').map((el) => norm(el.textContent)),
      ).toEqual([expected]),
    );
  });

  it.each([
    ['404（旧 runtime）', () => json({ detail: 'Not Found' }, 404)],
    ['500', () => json({ error: 'boom' }, 500)],
    ['网络错误', () => failWith(new Error('offline'))],
  ])('状态端点 %s → 不显示状态灯，也不报错', async (_label, status) => {
    const server = installServer({ status });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(CONTEXT_TEXT);
    await vi.waitFor(() => expect(server.count(`${BASE}/c1/status`)).toBe(1));
    await settle();
    expect(queryAll('[data-slot="badge"]')).toHaveLength(0);
    expect(queryByText(/详情加载失败/)).toBeNull();
    expect(getByText('hello').isConnected).toBe(true);
  });

  it('刷新状态：只重取 status（不重取详情）；灯随新值变化；失败则熄灭', async () => {
    const replies: Array<() => Reply> = [
      () => json({ status: 'idle' }),
      () => json({ status: 'running' }),
      () => json({ error: 'boom' }, 500),
    ];
    let attempt = 0;
    const server = installServer({
      status: () => {
        const reply = replies[attempt];
        attempt += 1;
        return reply ? reply() : json({ status: 'idle' });
      },
    });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText('idle');

    userClick(getButton(/刷新状态/));
    await findByText('running');
    expect(queryByText('idle')).toBeNull();

    userClick(getButton(/刷新状态/));
    await vi.waitFor(() =>
      expect(queryAll('[data-slot="badge"]')).toHaveLength(0),
    );

    expect(server.urls()).toEqual([
      BASE,
      `${BASE}/c1/status`,
      `${BASE}/c1`,
      `${BASE}/c1/status`,
      `${BASE}/c1/status`,
    ]);
  });

  it('返回列表不重取列表；再次进入重新取 status 与详情', async () => {
    const server = installServer({ status: () => json({ status: 'idle' }) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await openFirstChat();
    await findByText(CONTEXT_TEXT);
    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
    await settle();
    expect(server.count(BASE)).toBe(1);

    userClick(getButton(/matrix:!room1/));
    await findByText(CONTEXT_TEXT);
    expect(server.urls()).toEqual([
      BASE,
      `${BASE}/c1/status`,
      `${BASE}/c1`,
      `${BASE}/c1/status`,
      `${BASE}/c1`,
    ]);
  });
});

describe('WorkerChatsPanel 双 tab（showKindTabs）', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('默认不带 tab：spawn 会话也按普通行全量展示', async () => {
    installServer({ list: () => json(KIND_CHATS) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await findByText(LIST_HEADER);
    expect(queryAll('[role="tab"]')).toHaveLength(0);
    expect(queryAll('[role="tablist"]')).toHaveLength(0);
    expect(queryAll('button.w-full')).toHaveLength(KIND_CHATS.length);
    expect(spawnRowLabels()).toHaveLength(0);
  });

  it('两个 tab 带计数；默认「智能体会话」只列非 spawn 会话', async () => {
    await mountKindTabs();
    expect(queryAll('[role="tab"]').map((el) => norm(el.textContent))).toEqual([
      '智能体会话 (2)',
      '子代理会话 (6)',
    ]);
    expect(tab(/智能体会话/).getAttribute('aria-selected')).toBe('true');
    expect(tab(/子代理会话/).getAttribute('aria-selected')).toBe('false');
    expect(
      queryAll('button.w-full').map((el) =>
        norm(el.querySelector('span.truncate')?.textContent),
      ),
    ).toEqual(['matrix:!room1:matrix.local', 'c2-archi']);
    expect(spawnRowLabels()).toHaveLength(0);
    expect(queryAll('[role="tabpanel"]')).toHaveLength(1);
  });

  it('「子代理会话」tab：树行顺序、缩进封顶、caret 只在有子节点的行', async () => {
    await mountKindTabs();
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    expect(tab(/子代理会话/).getAttribute('aria-selected')).toBe('true');
    expect(getByText(LIST_HEADER).isConnected).toBe(true);
    expect(queryAll('button.w-full')).toHaveLength(0);
    expect(spawnRowLabels()).toEqual([
      '查看会话 sub-root',
      '查看会话 sub-kid',
      '查看会话 sub-grand',
      '查看会话 sub-great',
      '查看会话 sub-deep',
      '查看会话 spawn-old-0123456789',
    ]);

    const pad = (sessionId: string) =>
      spawnRow(sessionId)
        .className.split(/\s+/)
        .filter((token) => token.startsWith('pl-'));
    expect(pad('sub-root')).toEqual(['pl-1.5']);
    expect(pad('sub-kid')).toEqual(['pl-6']);
    expect(pad('sub-grand')).toEqual(['pl-[42px]']);
    expect(pad('sub-great')).toEqual(['pl-[60px]']);
    expect(pad('sub-deep')).toEqual(['pl-[60px]']);
    expect(pad('spawn-old-0123456789')).toEqual(['pl-1.5']);

    for (const sessionId of ['sub-root', 'sub-kid', 'sub-grand', 'sub-great']) {
      expect(caretOf(spawnRow(sessionId)).getAttribute('aria-expanded')).toBe(
        'true',
      );
    }
    for (const sessionId of ['sub-deep', 'spawn-old-0123456789']) {
      const row = spawnRow(sessionId);
      expect(row.querySelector('button')).toBeNull();
      expect(
        row.querySelector('span.w-11.shrink-0')?.getAttribute('aria-hidden'),
      ).toBe('true');
    }
    for (const row of queryAll('[role="button"][aria-label^="查看会话 "]')) {
      expect(row.getAttribute('tabindex')).toBe('0');
    }
  });

  it('子代理行内容：名称/id 前 8 位、置顶/已归档/状态徽章、id · channel · 时间', async () => {
    await mountKindTabs();
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    const badges = (sessionId: string) =>
      [...spawnRow(sessionId).querySelectorAll('[data-slot="badge"]')].map(
        (el) => norm(el.textContent),
      );
    const title = (sessionId: string) =>
      norm(spawnRow(sessionId).querySelector('span.truncate')?.textContent);
    const meta = (sessionId: string) =>
      norm(spawnRow(sessionId).querySelector('p')?.textContent);

    expect(title('sub-root')).toBe('根子代理');
    expect(badges('sub-root')).toEqual(['running']);
    expect(meta('sub-root')).toBe(
      `s-root · console · ${formatTs('2026-09-19T09:00:00Z')}`,
    );
    const running = must(
      '[aria-label="查看会话 sub-root"] [data-slot="badge"]',
    );
    expect(running.className).toContain('bg-primary');
    expect(running.className).not.toContain('bg-secondary');

    expect(badges('sub-kid')).toEqual(['置顶', '已归档', 'idle']);
    const kidBadges = queryAll(
      '[aria-label="查看会话 sub-kid"] [data-slot="badge"]',
    );
    expect(kidBadges[2]?.className).toContain('bg-secondary');
    expect(meta('sub-kid')).toBe('s-kid');

    expect(title('spawn-old-0123456789')).toBe('spawn-ol');
    expect(badges('spawn-old-0123456789')).toEqual([]);
    expect(meta('spawn-old-0123456789')).toBe('spawn-old-0123456789');
  });

  it('caret 点击：收起/展开子树，aria-expanded 跟随，不触发进入详情', async () => {
    const { server } = await mountKindTabs();
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    userClick(caretOf(spawnRow('sub-kid')));
    await vi.waitFor(() =>
      expect(spawnRowLabels()).toEqual([
        '查看会话 sub-root',
        '查看会话 sub-kid',
        '查看会话 spawn-old-0123456789',
      ]),
    );
    expect(caretOf(spawnRow('sub-kid')).getAttribute('aria-expanded')).toBe(
      'false',
    );
    expect(caretOf(spawnRow('sub-root')).getAttribute('aria-expanded')).toBe(
      'true',
    );

    userClick(caretOf(spawnRow('sub-kid')));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));
    expect(caretOf(spawnRow('sub-kid')).getAttribute('aria-expanded')).toBe(
      'true',
    );

    await settle();
    expect(server.urls()).toEqual([BASE]);
    expect(queryByText(CONTEXT_TEXT)).toBeNull();
  });

  it('caret 上的键盘事件不冒泡到行（不进入详情）', async () => {
    const { server } = await mountKindTabs();
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    const enter = keydown(caretOf(spawnRow('sub-root')), 'Enter');
    const space = keydown(caretOf(spawnRow('sub-root')), ' ');
    await settle();
    expect(enter.defaultPrevented).toBe(false);
    expect(space.defaultPrevented).toBe(false);
    expect(server.urls()).toEqual([BASE]);
    expect(queryByText(CONTEXT_TEXT)).toBeNull();
  });

  it.each([
    ['Enter', 'Enter'],
    ['空格', ' '],
  ])(
    '行上按 %s：阻止默认并进入详情（按 chat.id 取数）',
    async (_label, key) => {
      const { server } = await mountKindTabs();
      userClick(tab(/子代理会话/));
      await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

      const event = keydown(spawnRow('sub-kid'), key);
      expect(event.defaultPrevented).toBe(true);
      await findByText(CONTEXT_TEXT);
      expect(norm(must('span.font-mono').textContent)).toBe('s-kid');
      expect(server.urls()).toEqual([
        BASE,
        `${BASE}/s-kid/status`,
        `${BASE}/s-kid`,
      ]);
    },
  );

  it('行上按其他键：不阻止默认、不进入详情', async () => {
    const { server } = await mountKindTabs();
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));

    const event = keydown(spawnRow('sub-kid'), 'a');
    const tabKey = keydown(spawnRow('sub-kid'), 'Tab');
    await settle();
    expect(event.defaultPrevented).toBe(false);
    expect(tabKey.defaultPrevented).toBe(false);
    expect(server.urls()).toEqual([BASE]);
  });

  it('点击行进入详情；返回后仍在「子代理会话」tab，收起状态保留', async () => {
    const { server } = await mountKindTabs({
      status: () => json({ status: 'running' }),
    });
    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));
    userClick(caretOf(spawnRow('sub-kid')));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(3));

    userClick(spawnRow('sub-root'));
    await findByText(CONTEXT_TEXT);
    await findByText('running');
    expect(queryAll('[role="tab"]')).toHaveLength(0);
    expect(norm(must('span.font-mono').textContent)).toBe('s-root');
    expect(server.urls()).toEqual([
      BASE,
      `${BASE}/s-root/status`,
      `${BASE}/s-root`,
    ]);

    userClick(getButton(/返回列表/));
    await findByText(LIST_HEADER);
    expect(tab(/子代理会话/).getAttribute('aria-selected')).toBe('true');
    expect(spawnRowLabels()).toHaveLength(3);
    expect(caretOf(spawnRow('sub-kid')).getAttribute('aria-expanded')).toBe(
      'false',
    );
  });

  it('两个 tab 的空态文案各自不同', async () => {
    installServer({ list: () => json([]) });
    mountBody(WorkerChatsPanel, { workerName: 'w1', showKindTabs: true });
    await findByText(LIST_HEADER);
    expect(queryAll('[role="tab"]').map((el) => norm(el.textContent))).toEqual([
      '智能体会话 (0)',
      '子代理会话 (0)',
    ]);
    expect(getByText(EMPTY_LIST_TEXT).isConnected).toBe(true);
    expect(queryByText(EMPTY_SPAWN_TEXT)).toBeNull();

    userClick(tab(/子代理会话/));
    await findByText(EMPTY_SPAWN_TEXT);
    expect(queryByText(EMPTY_LIST_TEXT)).toBeNull();
    expect(getByText(LIST_HEADER).isConnected).toBe(true);
  });

  it('详情请求进行中切 tab：丢弃这次打开，应答到达后仍停在列表', async () => {
    const gate = deferred<Response>();
    const { server } = await mountKindTabs({ detail: () => gate.promise });
    userClick(getButton(/matrix:!room1/));
    await vi.waitFor(() => expect(server.count(`${BASE}/c1`)).toBe(1));

    userClick(tab(/子代理会话/));
    await vi.waitFor(() => expect(spawnRowLabels()).toHaveLength(6));
    gate.resolve(json(DETAIL));
    await settle();

    expect(queryByText(CONTEXT_TEXT)).toBeNull();
    expect(tab(/子代理会话/).getAttribute('aria-selected')).toBe('true');
    expect(spawnRowLabels()).toHaveLength(6);
  });

  it('双 tab 下刷新：重新 GET 列表，计数随之更新', async () => {
    let attempt = 0;
    const { server } = await mountKindTabs({
      list: () => {
        attempt += 1;
        return attempt === 1
          ? json(KIND_CHATS)
          : json([{ id: 'sub-only', source: 'spawn' }]);
      },
    });
    userClick(getButton(/^刷新$/));
    await vi.waitFor(() =>
      expect(
        queryAll('[role="tab"]').map((el) => norm(el.textContent)),
      ).toEqual(['智能体会话 (0)', '子代理会话 (1)']),
    );
    expect(server.urls()).toEqual([BASE, BASE]);
    expect(getByText(EMPTY_LIST_TEXT).isConnected).toBe(true);
  });
});

describe('WorkerChatsPanel 定时器与轮询', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('首次加载延迟一拍：挂载时只排一个 0ms 定时器，触发后才 GET', async () => {
    const server = installServer();
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    expect(server.fetchMock).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(0);
    expect(server.fetchMock).toHaveBeenCalledTimes(1);
    expect(server.fetchMock).toHaveBeenCalledWith(BASE, { cache: 'no-store' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('定时器触发前卸载：定时器被清理，永不发请求', async () => {
    const server = installServer();
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(server.fetchMock).not.toHaveBeenCalled();
  });

  it('没有轮询：列表与详情视图停留 10 分钟都不再发请求、不留定时器', async () => {
    const server = installServer({ status: () => json({ status: 'running' }) });
    mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() =>
      expect(getByText(LIST_HEADER).isConnected).toBe(true),
    );
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(server.fetchMock).toHaveBeenCalledTimes(1);

    userClick(getButton(/matrix:!room1/));
    await vi.waitFor(() => expect(getByText('running').isConnected).toBe(true));
    expect(server.fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(server.fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('workerName 变化：再排一个 0ms 定时器按新路径重取；期间保留旧列表', async () => {
    const gate = deferred<Response>();
    const seen: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      seen.push(url);
      return url === BASE ? json(CHATS) : gate.promise;
    });
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await vi.advanceTimersByTimeAsync(0);
    await vi.waitFor(() =>
      expect(getByText(LIST_HEADER).isConnected).toBe(true),
    );

    await wrapper.setProps({ workerName: 'w2' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual([BASE, '/api/agentteams/workers/w2/chats']);
    expect(getByText('matrix:!room1:matrix.local').isConnected).toBe(true);
    expect(queryByText('会话加载中…')).toBeNull();

    gate.resolve(json([{ id: 'n1', name: 'w2 的会话' }]));
    await vi.waitFor(() =>
      expect(getByText('w2 的会话').isConnected).toBe(true),
    );
    expect(queryByText('matrix:!room1:matrix.local')).toBeNull();
  });

  it('workerName 连续变化：上一个未触发的定时器被清理，只取最后一个', async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        seen.push(String(input));
        return json(CHATS);
      }),
    );
    const wrapper = mountBody(WorkerChatsPanel, { workerName: 'w1' });
    await wrapper.setProps({ workerName: 'w2' });
    await wrapper.setProps({ workerName: 'w3' });
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(seen).toEqual(['/api/agentteams/workers/w3/chats']);
  });
});

describe('spawnChatKey / isSpawnChat', () => {
  it('会话树键：session_id 优先，缺省回退 id', () => {
    expect(spawnChatKey({ id: 'c1', session_id: 's1' })).toBe('s1');
    expect(spawnChatKey({ id: 'c1' })).toBe('c1');
    expect(spawnChatKey({ id: 'c1', session_id: '' })).toBe('c1');
    expect(spawnChatKey({ id: '' })).toBe('');
  });

  it.each<[string, ChatSpec, boolean]>([
    ['普通会话', { id: 'c1' }, false],
    ['meta.spawn === true', { id: 'c1', meta: { spawn: true } }, true],
    ["meta.spawn === 'true'", { id: 'c1', meta: { spawn: 'true' } }, true],
    ['meta.spawn 其他真值不算', { id: 'c1', meta: { spawn: 1 } }, false],
    ['meta 为 null', { id: 'c1', meta: null }, false],
    ['source = spawn', { id: 'c1', source: 'spawn' }, true],
    ['source = subagent', { id: 'c1', source: 'subagent' }, true],
    ['source = chat', { id: 'c1', source: 'chat' }, false],
    ['source = cron', { id: 'c1', source: 'cron' }, false],
    ['session_id 以 sub- 开头', { id: 'c1', session_id: 'sub-1' }, true],
    ['无 session_id 时看 id 前缀', { id: 'sub-1' }, true],
    ['有 session_id 时不看 id', { id: 'sub-1', session_id: 'main' }, false],
    ['有 parent_session_id', { id: 'c1', parent_session_id: 'p' }, true],
    ['有 root_session_id', { id: 'c1', root_session_id: 'r' }, true],
    ['parent_session_id 为空串', { id: 'c1', parent_session_id: '' }, false],
  ])('%s', (_label, chat, expected) => {
    expect(isSpawnChat(chat)).toBe(expected);
  });
});

describe('buildSpawnChatRows', () => {
  const shape = (rows: ReturnType<typeof buildSpawnChatRows>) =>
    rows.map((row) => [row.chat.id, row.depth, row.hasChildren]);

  it('无父子字段（旧 runtime）→ 扁平列表，按 updated_at 倒序，缺时间排最后', () => {
    const rows = buildSpawnChatRows([
      { id: 'a', updated_at: '2026-01-01T00:00:00Z' },
      { id: 'b' },
      { id: 'c', updated_at: '2026-03-01T00:00:00Z' },
    ]);
    expect(shape(rows)).toEqual([
      ['c', 0, false],
      ['a', 0, false],
      ['b', 0, false],
    ]);
  });

  it('父子链接 → 深度递增；兄弟按 updated_at 倒序；父子链接认 session_id', () => {
    const rows = buildSpawnChatRows([
      {
        id: 'k1',
        session_id: 's-k1',
        parent_session_id: 's-root',
        updated_at: '1',
      },
      { id: 'root', session_id: 's-root' },
      {
        id: 'k2',
        session_id: 's-k2',
        parent_session_id: 's-root',
        updated_at: '2',
      },
      { id: 'g1', session_id: 's-g1', parent_session_id: 's-k1' },
      { id: 'by-id', parent_session_id: 'root' },
    ]);
    expect(shape(rows)).toEqual([
      ['root', 0, true],
      ['k2', 1, false],
      ['k1', 1, true],
      ['g1', 2, false],
      ['by-id', 0, false],
    ]);
  });

  it('父 session 不在列表内 → 落根层', () => {
    const rows = buildSpawnChatRows([
      { id: 'orphan', parent_session_id: 'agent-main' },
    ]);
    expect(shape(rows)).toEqual([['orphan', 0, false]]);
  });

  it('自指父链 → 当作根', () => {
    const rows = buildSpawnChatRows([
      { id: 'self', session_id: 's', parent_session_id: 's' },
    ]);
    expect(shape(rows)).toEqual([['self', 0, false]]);
  });

  it('折叠：整棵子树隐藏且不被兜底补回，父行仍标 hasChildren', () => {
    const chats: ChatSpec[] = [
      { id: 'root', session_id: 's-root' },
      { id: 'k1', session_id: 's-k1', parent_session_id: 's-root' },
      { id: 'g1', session_id: 's-g1', parent_session_id: 's-k1' },
      { id: 'other', session_id: 's-other' },
    ];
    expect(shape(buildSpawnChatRows(chats, new Set(['s-root'])))).toEqual([
      ['root', 0, true],
      ['other', 0, false],
    ]);
    expect(shape(buildSpawnChatRows(chats, new Set(['s-k1'])))).toEqual([
      ['root', 0, true],
      ['k1', 1, true],
      ['other', 0, false],
    ]);
    expect(shape(buildSpawnChatRows(chats))).toEqual([
      ['root', 0, true],
      ['k1', 1, true],
      ['g1', 2, false],
      ['other', 0, false],
    ]);
  });

  it('父链成环 → 兜底以根层展示，不丢行', () => {
    const rows = buildSpawnChatRows([
      { id: 'a', session_id: 's-a', parent_session_id: 's-b' },
      { id: 'b', session_id: 's-b', parent_session_id: 's-a' },
      { id: 'c', session_id: 's-c' },
    ]);
    expect(shape(rows)).toEqual([
      ['c', 0, false],
      ['a', 0, false],
      ['b', 0, false],
    ]);
  });

  it('重复键 → 只保留先出现的一行（同原版）', () => {
    const rows = buildSpawnChatRows([
      { id: 'first', session_id: 'dup' },
      { id: 'second', session_id: 'dup' },
    ]);
    expect(shape(rows)).toEqual([['first', 0, false]]);
  });

  it('不改动入参数组', () => {
    const chats: ChatSpec[] = [
      { id: 'a', updated_at: '1' },
      { id: 'b', updated_at: '2' },
    ];
    buildSpawnChatRows(chats);
    expect(chats.map((chat) => chat.id)).toEqual(['a', 'b']);
  });
});

describe('renderContentBlock / formatTs', () => {
  it('内容块：文本直出、工具块单行标签、其余 JSON 截断', () => {
    expect(renderContentBlock('plain')).toBe('plain');
    expect(renderContentBlock({ type: 'text', text: 'hi' })).toBe('hi');
    expect(renderContentBlock({ text: '', name: 'x' })).toBe('');
    expect(renderContentBlock({ type: 'tool_call', name: 'run' })).toBe(
      '🔧 run',
    );
    expect(renderContentBlock({ tool_name: 'read' })).toBe('🔧 read');
    expect(renderContentBlock({ name: 'n', tool_name: 't' })).toBe('🔧 n');
    expect(renderContentBlock({ type: 'tool_result' })).toBe('🔧 tool_result');
    expect(renderContentBlock({ type: 'image' })).toBe('{"type":"image"}');
    const long = { data: 'y'.repeat(400) };
    const rendered = renderContentBlock(long);
    expect(rendered).toBe(`${JSON.stringify(long).slice(0, 200)}…`);
    expect(rendered).toHaveLength(201);
    const exact = { d: 'z'.repeat(192) };
    expect(JSON.stringify(exact)).toHaveLength(200);
    expect(renderContentBlock(exact)).toBe(JSON.stringify(exact));
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(renderContentBlock(cyclic)).toBe('[不可序列化的内容块]');
    expect(renderContentBlock(null)).toBe('');
    expect(renderContentBlock(undefined)).toBe('');
    expect(renderContentBlock(42)).toBe('42');
    expect(renderContentBlock(false)).toBe('false');
  });

  it('时间：本地时区 YYYY-MM-DD HH:mm；空值为空串；非法值原样返回', () => {
    expect(formatTs(new Date(2026, 0, 2, 3, 4).toISOString())).toBe(
      '2026-01-02 03:04',
    );
    expect(formatTs(new Date(2026, 10, 30, 23, 59).toISOString())).toBe(
      '2026-11-30 23:59',
    );
    expect(formatTs()).toBe('');
    expect(formatTs('')).toBe('');
    expect(formatTs('not-a-date')).toBe('not-a-date');
  });
});

describe('WorkerChatsPanel 根节点', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('各视图都是单根：调用方的 class 落在根元素上', async () => {
    installServer();
    mountBody(WorkerChatsPanel, { workerName: 'w1', class: 'host-probe' });
    expect(must('.host-probe').className).toContain('pt-2');
    await findByText(LIST_HEADER);
    expect(queryAll('.host-probe')).toHaveLength(1);
    expect(must('.host-probe').className.split(/\s+/).toSorted()).toEqual(
      ['host-probe', 'pt-2', 'space-y-2'].toSorted(),
    );
    userClick(getButton(/matrix:!room1/));
    await findByText(CONTEXT_TEXT);
    expect(queryAll('.host-probe')).toHaveLength(1);
    expect(query('.host-probe')?.contains(getByText('hello'))).toBe(true);
  });
});
