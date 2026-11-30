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
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import TeamAgentsSection from './team-agents-section.vue';

// 转写新增的用例（原版没有）：
// 1. 保存后实际生效：真实 hooks / 真实 API 层 / 真实详情面板 + 一个有状态的
//    假服务端（只替换 fetch），断言本页自己发起或转发的写操作（创建团队、
//    创建 Worker、内联团队设置 / Worker 详情 / Manager 配置、拓扑行内
//    「拉起就绪」）发出 → 列表重新读取 → 列表、拓扑、详情都是新值。
// 2. L2 / L1 下的表现：本页自己只有两处按等级门控（千锻入口禁用、行内
//    「拉起就绪」不渲染）+ Manager 行随 useManagers 的 enabled 不出现；
//    创建入口不门控，只读账号点了由后端拒绝。
// 模型候选目录（use-model-selection）与保存链路无关，用假 hook 给空候选。

vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  return {
    useModelSelection: () => ({
      options: ref([]),
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});

type Json = Record<string, unknown>;

interface Member {
  name: string;
  role: string;
}

interface FakeServer {
  calls: Array<{ body?: unknown; method: string; path: string }>;
  /** 会话等级：1 只读；2 另可唤醒 / 休眠 / 就绪；3 全部。 */
  level: number;
  managers: Json[];
  teams: Json[];
  /** 假服务端不认识的请求（每条用例结束时必须为空）。 */
  unexpected: string[];
  workers: Json[];
}

const TEAMS = '/api/agentteams/teams';
const TEAM_ALPHA = `${TEAMS}/alpha`;
const WORKERS = '/api/agentteams/workers';
const MANAGERS = '/api/agentteams/managers';
const MANAGER_BOSS = `${MANAGERS}/boss`;

function seedTeam(overrides: Json = {}): Json {
  return {
    name: 'alpha',
    teamName: 'Alpha',
    phase: 'Active',
    description: 'old desc',
    admin: { name: 'boss' },
    humanMembers: [],
    leaderName: 'lead-a',
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '!team-alpha:hs',
    leaderDMRoomID: '!dm-alpha:hs',
    leaderReady: true,
    readyWorkers: 1,
    totalWorkers: 1,
    message: '',
    peerMentions: true,
    workerNames: ['w1'],
    workerExposedPorts: {},
    heartbeatEvery: '10m',
    ...overrides,
  };
}

function seedWorker(name: string, overrides: Json = {}): Json {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:hs`,
    roomID: `!${name}:hs`,
    message: '',
    team: '',
    role: 'worker',
    skills: [],
    mcpServers: [],
    ...overrides,
  };
}

function createServer(level = 3): FakeServer {
  return {
    calls: [],
    level,
    managers: [
      {
        name: 'boss',
        phase: 'Running',
        state: 'Running',
        model: 'boss-model',
        runtime: 'qwenpaw',
        image: 'img:latest',
        matrixUserID: '@boss:hs',
        roomID: '!boss:hs',
        message: '',
        skills: [],
        mcpServers: [],
        env: {},
        config: { heartbeatInterval: '15m' },
      },
    ],
    teams: [seedTeam()],
    unexpected: [],
    workers: [
      seedWorker('lead-a', { team: 'alpha', role: 'team_leader' }),
      seedWorker('w1', { team: 'alpha', phase: 'Sleeping', state: 'Sleeping' }),
      seedWorker('free-1'),
      seedWorker('free-2'),
    ],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

const forbidden = () => json({ error: 'forbidden' }, 403);

/** workerMembers → 团队的 leaderName / workerNames 投影 + Worker 的归属。 */
function applyMembers(server: FakeServer, team: Json, members: Member[]) {
  const workerNames = members
    .filter((member) => member.role === 'worker')
    .map((member) => member.name);
  team.leaderName =
    members.find((member) => member.role === 'team_leader')?.name ?? '';
  team.workerNames = workerNames;
  team.totalWorkers = workerNames.length;
  team.readyWorkers = workerNames.length;
  for (const worker of server.workers) {
    const member = members.find((item) => item.name === worker.name);
    if (member) {
      worker.team = team.name;
      worker.role = member.role;
    } else if (worker.team === team.name) {
      worker.team = '';
      worker.role = 'worker';
    }
  }
}

function handleTeam(
  server: FakeServer,
  method: string,
  name: string,
  body: Json | undefined,
): Response {
  const index = server.teams.findIndex((item) => item.name === name);
  const team = server.teams[index];
  if (!team) return json({ error: 'not found' }, 404);
  if (method === 'GET') return json(team);
  if (server.level < 3) return forbidden();
  if (method === 'DELETE') {
    server.teams.splice(index, 1);
    applyMembers(server, team, []);
    return json({ ok: true });
  }
  // PUT = merge-patch：出现的字段整体替换（null = 清空），没出现的保持不变。
  const { workerMembers, ...patch } = body ?? {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) Reflect.deleteProperty(team, key);
    else team[key] = value;
  }
  if (Array.isArray(workerMembers)) {
    applyMembers(server, team, workerMembers as Member[]);
  }
  return json(team);
}

function handleWorker(
  server: FakeServer,
  method: string,
  name: string,
  body: Json | undefined,
): Response {
  const index = server.workers.findIndex((item) => item.name === name);
  const current = server.workers[index];
  if (!current) return json({ error: 'not found' }, 404);
  if (method === 'GET') return json(current);
  if (server.level < 3) return forbidden();
  if (method === 'DELETE') {
    server.workers.splice(index, 1);
    return json({ ok: true });
  }
  server.workers[index] = { ...current, ...body };
  return json(server.workers[index]);
}

function handleManager(
  server: FakeServer,
  method: string,
  name: string,
  body: Json | undefined,
): Response {
  if (server.level < 3) return forbidden();
  const index = server.managers.findIndex((item) => item.name === name);
  if (index === -1) return json({ error: 'not found' }, 404);
  if (method === 'GET') return json(server.managers[index]);
  server.managers[index] = { ...server.managers[index], ...body };
  return json(server.managers[index]);
}

function handle(
  server: FakeServer,
  method: string,
  path: string,
  body: Json | undefined,
): Response {
  if (path === '/api/auth/session') {
    return json({ authenticated: true, level: server.level });
  }
  if (path === '/api/agentteams/agentspecs/nacos/list') {
    return json({ items: [] });
  }
  if (path === '/api/agentteams/skills' && method === 'GET') {
    return json({ skills: [], total: 0 });
  }
  if (path === '/api/agentteams/mcps' && method === 'GET') {
    return json({ servers: [] });
  }
  if (path === TEAMS) {
    if (method === 'GET') return json(server.teams);
    if (server.level < 3) return forbidden();
    const { workerMembers, ...rest } = body ?? {};
    const created = seedTeam({
      phase: 'Pending',
      teamName: '',
      description: '',
      admin: null,
      teamRoomID: '',
      leaderDMRoomID: '',
      leaderReady: false,
      heartbeatEvery: undefined,
      peerMentions: undefined,
      ...rest,
    });
    server.teams.push(created);
    applyMembers(server, created, (workerMembers ?? []) as Member[]);
    return json(created);
  }
  if (path === WORKERS) {
    if (method === 'GET') return json(server.workers);
    if (server.level < 3) return forbidden();
    const created = seedWorker(String(body?.name), {
      phase: 'Pending',
      state: 'Pending',
      model: '',
      ...body,
    });
    server.workers.push(created);
    return json(created);
  }
  if (path === MANAGERS && method === 'GET') {
    return server.level >= 3 ? json(server.managers) : forbidden();
  }
  // 旧控制器没有的可选端点（404 = 无数据，对应入口诚实降级）：团队「待决策」
  // 聚合、MCP 目录、可观测性、Worker 循环状态。
  if (
    /^\/api\/agentteams\/teams\/[^/]+\/attention$/.test(path) ||
    /^\/api\/agentteams\/workers\/[^/]+\/loops\/status$/.test(path) ||
    path === '/api/agentteams/mcp-catalog' ||
    path === '/api/agentteams/observability'
  ) {
    return json({ error: 'not found' }, 404);
  }
  const action = path.match(
    /^\/api\/agentteams\/workers\/([^/]+)\/(wake|sleep|ensure-ready|skills)$/,
  );
  if (action) {
    const name = decodeURIComponent(action[1] ?? '');
    const worker = server.workers.find((item) => item.name === name);
    if (!worker) return json({ error: 'not found' }, 404);
    if (action[2] === 'skills') return json({ skills: worker.skills ?? [] });
    if (server.level < 2) return forbidden();
    const phase = action[2] === 'sleep' ? 'Sleeping' : 'Running';
    worker.phase = phase;
    worker.state = phase;
    return json({ name, phase });
  }
  const teamName = path.match(/^\/api\/agentteams\/teams\/([^/]+)$/)?.[1];
  if (teamName) {
    return handleTeam(server, method, decodeURIComponent(teamName), body);
  }
  const workerName = path.match(/^\/api\/agentteams\/workers\/([^/]+)$/)?.[1];
  if (workerName) {
    return handleWorker(server, method, decodeURIComponent(workerName), body);
  }
  const managerName = path.match(/^\/api\/agentteams\/managers\/([^/]+)$/)?.[1];
  if (managerName) {
    return handleManager(server, method, decodeURIComponent(managerName), body);
  }
  server.unexpected.push(`${method} ${path}`);
  return json({ error: `unexpected ${method} ${path}` }, 404);
}

const wrappers: Array<{ unmount: () => void }> = [];
const servers: FakeServer[] = [];

function stubFetch(server: FakeServer) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = input instanceof Request ? input : null;
      const url = new URL(
        request ? request.url : String(input),
        'http://localhost',
      );
      const method = (init?.method ?? request?.method ?? 'GET').toUpperCase();
      const path = url.pathname.replace(/\/+$/, '');
      const raw = init?.body ?? (request ? await request.text() : undefined);
      const body: Json | undefined =
        typeof raw === 'string' && raw ? JSON.parse(raw) : undefined;
      server.calls.push({ body, method, path });
      return handle(server, method, path, body);
    }),
  );
}

async function render(server: FakeServer) {
  servers.push(server);
  useAgentTeamsStore.setState({ userLevel: server.level, isConnected: true });
  stubFetch(server);
  wrappers.push(
    mount(TeamAgentsSection, {
      attachTo: document.body,
      global: {
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: {
                  queries: { retry: false },
                  mutations: { retry: false },
                },
              }),
            },
          ],
        ],
      },
    }),
  );
  await settle(50);
  await vi.waitFor(() => expect(findTeamRow('alpha')).toBeTruthy());
  await vi.waitFor(() =>
    expect(reads(server, WORKERS)).toBeGreaterThanOrEqual(1),
  );
  // 默认选中首个团队：拓扑与内联团队设置都就位。
  await vi.waitFor(() =>
    expect(queryTestId('team-topology-header')).toBeTruthy(),
  );
  await settle();
}

function writes(server: FakeServer) {
  return server.calls.filter((call) => call.method !== 'GET');
}

function reads(server: FakeServer, path: string): number {
  return server.calls.filter(
    (call) => call.method === 'GET' && call.path === path,
  ).length;
}

/** 最后一次写请求之后，团队列表 / Worker 列表是否重新读过。 */
function rereadAfterLastWrite(server: FakeServer) {
  const last = server.calls.findLastIndex((call) => call.method !== 'GET');
  const after = server.calls.slice(last + 1).filter((c) => c.method === 'GET');
  return {
    teams: after.some((call) => call.path === TEAMS),
    workers: after.some((call) => call.path === WORKERS),
  };
}

function storedTeam(server: FakeServer, name = 'alpha'): Json {
  const found = server.teams.find((item) => item.name === name);
  if (!found) throw new Error(`假服务端里没有团队 ${name}`);
  return found;
}

function storedWorker(server: FakeServer, name: string): Json {
  const found = server.workers.find((item) => item.name === name);
  if (!found) throw new Error(`假服务端里没有 Worker ${name}`);
  return found;
}

function accName(el: Element): string {
  return el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function findButton(
  name: string,
  root: ParentNode = document,
): HTMLButtonElement | undefined {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => accName(el) === name,
  );
}

function button(name: string, root: ParentNode = document): HTMLButtonElement {
  const found = findButton(name, root);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function click(name: string, root: ParentNode = document) {
  userClick(button(name, root));
  await settle();
}

function byTestId<T extends HTMLElement = HTMLElement>(id: string): T {
  return must<T>(`[data-testid="${id}"]`);
}

function queryTestId(id: string): HTMLElement | null {
  return query(`[data-testid="${id}"]`);
}

function findDialog(title: string): HTMLElement | undefined {
  return queryAll('[role="dialog"], [role="alertdialog"]').find(
    (el) => el.querySelector('h2')?.textContent?.trim() === title,
  );
}

function dialog(title: string): HTMLElement {
  const found = findDialog(title);
  if (!found) throw new Error(`找不到弹窗：${title}`);
  return found;
}

function within<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`找不到元素：${selector}`);
  return found;
}

function byId<T extends HTMLElement = HTMLInputElement>(id: string): T {
  const found = document.querySelector<T>(`[id="${id}"]`);
  if (!found) throw new Error(`找不到元素：#${id}`);
  return found;
}

async function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  typeInto(el, value);
  await settle(0);
}

async function choose(trigger: HTMLElement, value: string) {
  userClick(trigger);
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

function listRegion(): HTMLElement {
  return must('section[aria-label="团队列表"]');
}

function detailRegion(): HTMLElement {
  return must('section[aria-label="详情"]');
}

/** 列表里的团队行（按钮里第一段文字是团队名）。 */
function findTeamRow(name: string): HTMLButtonElement | undefined {
  return [
    ...listRegion().querySelectorAll<HTMLButtonElement>('li > button'),
  ].find(
    (el) => el.querySelector('span.truncate')?.textContent?.trim() === name,
  );
}

function teamRow(name: string): HTMLButtonElement {
  const found = findTeamRow(name);
  if (!found) throw new Error(`找不到团队行：${name}`);
  return found;
}

function standaloneToggle(): HTMLButtonElement | undefined {
  return [
    ...listRegion().querySelectorAll<HTMLButtonElement>(
      'button[aria-expanded]',
    ),
  ].find((el) => el.textContent?.includes('未归属团队的 Worker'));
}

function standaloneLabel(): string {
  return standaloneToggle()?.textContent?.trim() ?? '';
}

/** 展开后的独立 Worker 行。 */
function findStandaloneRow(name: string): HTMLButtonElement | undefined {
  const box = standaloneToggle()?.parentElement;
  if (!box) return undefined;
  return [...box.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) =>
      !el.hasAttribute('aria-expanded') && el.textContent?.trim() === name,
  );
}

async function selectStandalone(name: string) {
  const toggle = standaloneToggle();
  if (!toggle) throw new Error('列表里没有「未归属团队的 Worker」折叠行');
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    userClick(toggle);
    await settle();
  }
  const row = findStandaloneRow(name);
  if (!row) throw new Error(`找不到独立 Worker 行：${name}`);
  userClick(row);
  await settle();
}

function topologyHeader(): HTMLElement {
  return byTestId('team-topology-header');
}

function topologyRow(name: string): HTMLElement | null {
  return query(`[data-worker-name="${name}"]`);
}

/** 展开内联团队设置里的一个分区（已展开则不动）。 */
async function expand(title: string) {
  const toggle = [
    ...detailRegion().querySelectorAll<HTMLButtonElement>(
      'button[aria-expanded]',
    ),
  ].find((el) => el.textContent?.trim() === title);
  if (!toggle) throw new Error(`找不到分区：${title}`);
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    userClick(toggle);
    await settle();
  }
}

function hasText(text: string, root: ParentNode = document): boolean {
  return [...root.querySelectorAll('*')].some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: 1500,
  });
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  // 假服务端不认识的请求 = 用例漏了某条链路，直接判失败。
  const unexpected = servers.flatMap((server) => server.unexpected);
  servers.length = 0;
  if (unexpected.length > 0) {
    throw new Error(`假服务端收到未预期的请求：${unexpected.join('、')}`);
  }
});

describe('TeamAgentsSection 保存后实际生效 · 创建', { timeout: 20_000 }, () => {
  it('创建团队：POST /teams 带 workerMembers → 列表重读，新团队行出现并被选中，拓扑与内联设置切到新团队，弹窗关闭并重置', async () => {
    const server = createServer();
    await render(server);
    expect(findTeamRow('beta')).toBeUndefined();
    expect(standaloneLabel()).toBe('未归属团队的 Worker（2）');

    await click('创建团队');
    const form = dialog('创建团队');
    expect(button('创建', form).disabled).toBe(true);
    await type(within(form, 'input[placeholder="team-name"]'), 'beta');
    await choose(within(form, 'button[role="combobox"]'), 'free-1');
    expect(button('创建', form).disabled).toBe(false);

    const listReads = reads(server, TEAMS);
    await click('创建', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: TEAMS,
          body: {
            name: 'beta',
            workerMembers: [{ name: 'free-1', role: 'team_leader' }],
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(reads(server, TEAMS)).toBeGreaterThan(listReads);
      expect(findTeamRow('beta')).toBeTruthy();
      expect(findDialog('创建团队')).toBeUndefined();
    });
    // 创建成功即选中：列表行高亮、拓扑头与内联团队设置都是新团队。
    await vi.waitFor(() => {
      expect(teamRow('beta').getAttribute('aria-current')).toBe('true');
      expect(topologyHeader().querySelector('h2')?.textContent).toBe('beta');
      expect(topologyRow('free-1')?.dataset.role).toBe('leader');
    });
    expect(teamRow('alpha').getAttribute('aria-current')).toBeNull();
    expect(detailRegion().textContent).toContain('beta');
    expect(hasText('基本信息', detailRegion())).toBe(true);
    // free-1 入队后不再是独立 Worker。
    expect(standaloneLabel()).toBe('未归属团队的 Worker（1）');
    expect(storedTeam(server, 'beta')).toMatchObject({ leaderName: 'free-1' });

    // 再次打开是空表单（创建成功后重置）。
    await click('创建团队');
    const again = dialog('创建团队');
    expect(
      within<HTMLInputElement>(again, 'input[placeholder="team-name"]').value,
    ).toBe('');
    expect(button('创建', again).disabled).toBe(true);
  });

  it('创建 Agent：POST /workers → Worker 列表重读，未归属计数 +1，新 Worker 被选中并内联显示详情，弹窗关闭并重置', async () => {
    const server = createServer();
    await render(server);
    expect(standaloneLabel()).toBe('未归属团队的 Worker（2）');

    await click('创建 Agent');
    const form = dialog('创建 Worker');
    await type(within(form, 'input[placeholder="worker-name"]'), 'worker-new');
    const workerReads = reads(server, WORKERS);
    await click('创建', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: WORKERS,
          body: { name: 'worker-new', runtime: 'openclaw' },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(reads(server, WORKERS)).toBeGreaterThan(workerReads);
      expect(findDialog('创建 Worker')).toBeUndefined();
      expect(standaloneLabel()).toBe('未归属团队的 Worker（3）');
    });
    // 创建成功即选中：中栏是独立 Worker 上下文卡，详情是它的 WorkerDetailPanel。
    await vi.waitFor(() => {
      expect(hasText('未归属团队')).toBe(true);
      expect(detailRegion().textContent).toContain('worker-new');
    });
    expect(queryTestId('team-topology-header')).toBeNull();
    expect(findButton('休眠', detailRegion())).toBeTruthy();
    expect(storedWorker(server, 'worker-new')).toMatchObject({
      runtime: 'openclaw',
    });
    // 原版：创建后不自动展开折叠行；展开后新 Worker 行是选中态。
    expect(standaloneToggle()?.getAttribute('aria-expanded')).toBe('false');
    userClick(standaloneToggle() as HTMLElement);
    await settle();
    expect(findStandaloneRow('worker-new')?.getAttribute('aria-current')).toBe(
      'true',
    );

    await click('创建 Agent');
    const reopened = dialog('创建 Worker');
    expect(
      within<HTMLInputElement>(reopened, 'input[placeholder="worker-name"]')
        .value,
    ).toBe('');
  });

  it('创建团队弹窗内联新建 Worker：POST /workers → 本页 Worker 列表重读（@worker-created → refresh）', async () => {
    const server = createServer();
    await render(server);

    await click('创建团队');
    const form = dialog('创建团队');
    await click('＋ 新建 Worker（Worker CRD）', form);
    await type(within(form, 'input[placeholder="worker-name"]'), 'new-w');
    const workerReads = reads(server, WORKERS);
    const teamReads = reads(server, TEAMS);
    await click('创建并加入团队', form);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: WORKERS,
          body: { name: 'new-w', runtime: 'openclaw' },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(reads(server, WORKERS)).toBeGreaterThan(workerReads);
      expect(reads(server, TEAMS)).toBeGreaterThan(teamReads);
      expect(standaloneLabel()).toBe('未归属团队的 Worker（3）');
    });
  });
});

describe(
  'TeamAgentsSection 保存后实际生效 · 内联详情',
  { timeout: 20_000 },
  () => {
    it('团队设置基本信息：PUT /teams/{name} → 团队与 Worker 列表重读（@changed → refresh），拓扑头显示名是新值', async () => {
      const server = createServer();
      await render(server);
      expect(topologyHeader().textContent).toContain('Alpha');

      await type(byId('team-drawer-team-name'), 'Alpha 2');
      await type(byId('team-drawer-description'), 'new desc');
      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { teamName: 'Alpha 2', description: 'new desc' },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server)).toEqual({
          teams: true,
          workers: true,
        });
        expect(topologyHeader().textContent).toContain('Alpha 2');
      });
      expect(storedTeam(server)).toMatchObject({
        teamName: 'Alpha 2',
        description: 'new desc',
      });
      expect(byId('team-drawer-team-name').value).toBe('Alpha 2');
      expect(byId<HTMLTextAreaElement>('team-drawer-description').value).toBe(
        'new desc',
      );
    });

    it('团队设置加入未归属 Worker：PUT 合并成员 → 重读后拓扑多一行、未归属计数 -1', async () => {
      const server = createServer();
      await render(server);
      expect(topologyRow('free-1')).toBeNull();

      await expand('加入未归属 Worker');
      const join = [
        ...detailRegion().querySelectorAll<HTMLButtonElement>('button'),
      ].find(
        (el) =>
          el.textContent?.trim() === '加入本团队' &&
          el.parentElement
            ?.querySelector('span.font-mono')
            ?.textContent?.trim() === 'free-1',
      );
      expect(join).toBeTruthy();
      userClick(join as HTMLElement);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: {
              workerMembers: [
                { name: 'lead-a', role: 'team_leader' },
                { name: 'w1', role: 'worker' },
                { name: 'free-1', role: 'worker' },
              ],
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(topologyRow('free-1')).not.toBeNull();
        expect(standaloneLabel()).toBe('未归属团队的 Worker（1）');
      });
      expect(topologyHeader().textContent).toContain('3 名成员');
    });

    it('团队设置危险区删除：DELETE /teams/{name} → 选择清空（@deleted → clearSelection），列表回到空态', async () => {
      const server = createServer();
      await render(server);
      await expand('危险区');

      userClick(byTestId('danger-delete'));
      await settle();
      await type(byId('team-delete-confirm'), 'alpha');
      userClick(byTestId('danger-delete-confirm'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'DELETE', path: TEAM_ALPHA },
        ]),
      );
      await vi.waitFor(() => {
        expect(findTeamRow('alpha')).toBeUndefined();
        expect(hasText('暂无团队', listRegion())).toBe(true);
        expect(hasText('选择团队 / Manager / Worker', detailRegion())).toBe(
          true,
        );
        expect(hasText('选择团队')).toBe(true);
      });
      expect(queryTestId('team-topology-header')).toBeNull();
      expect(server.teams).toEqual([]);
      // 成员回到未归属：2 → 4。
      await vi.waitFor(() =>
        expect(standaloneLabel()).toBe('未归属团队的 Worker（4）'),
      );
    });

    it('拓扑成员 → Worker 详情休眠：POST /workers/{name}/sleep → Worker 列表重读，拓扑行与头部计数是新值', async () => {
      const server = createServer();
      await render(server);
      expect(topologyHeader().textContent).toContain('休眠 1');

      userClick(topologyRow('lead-a') as HTMLElement);
      await settle();
      // 成员 Worker：拓扑留在所属团队并高亮该行，详情切到 WorkerDetailPanel。
      expect(topologyRow('lead-a')?.dataset.highlighted).toBe('true');
      await vi.waitFor(() =>
        expect(findButton('休眠', detailRegion())).toBeTruthy(),
      );
      await click('休眠', detailRegion());

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'POST', path: `${WORKERS}/lead-a/sleep` },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(topologyHeader().textContent).toContain('休眠 2');
      });
      expect(storedWorker(server, 'lead-a').phase).toBe('Sleeping');
      // 原版照留：详情面板的按钮文案取自它自己的详情快照（挂载时 GET 一次），
      // 休眠 / 唤醒后不重取，所以这里仍是「休眠」；拓扑与列表用的是重读后的列表。
      expect(findButton('休眠', detailRegion())).toBeTruthy();
    });

    it('独立 Worker 详情删除：DELETE /workers/{name} → 选择清空，未归属计数 -1', async () => {
      const server = createServer();
      await render(server);
      await selectStandalone('free-2');
      await vi.waitFor(() =>
        expect(findButton('删除', detailRegion())).toBeTruthy(),
      );
      await click('删除', detailRegion());
      const confirm = dialog('删除 Worker free-2');
      await click('确认删除', confirm);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'DELETE', path: `${WORKERS}/free-2` },
        ]),
      );
      await vi.waitFor(() => {
        expect(standaloneLabel()).toBe('未归属团队的 Worker（1）');
        expect(hasText('选择团队 / Manager / Worker', detailRegion())).toBe(
          true,
        );
      });
      expect(findStandaloneRow('free-2')).toBeUndefined();
    });

    it('拓扑行内「拉起就绪」（L3）：POST /workers/{name}/ensure-ready → Worker 列表重读，行内按钮随阶段恢复消失', async () => {
      const server = createServer();
      await render(server);
      const row = topologyRow('w1') as HTMLElement;
      expect(findButton('拉起就绪', row)).toBeTruthy();
      // Running 的成员没有该按钮。
      expect(
        findButton('拉起就绪', topologyRow('lead-a') as HTMLElement),
      ).toBeUndefined();

      userClick(button('拉起就绪', row));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'POST', path: `${WORKERS}/w1/ensure-ready` },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(
          findButton('拉起就绪', topologyRow('w1') as HTMLElement),
        ).toBeUndefined();
        expect(topologyHeader().textContent).not.toContain('休眠');
      });
      // 行内按钮不冒泡成「打开 Worker 详情」：详情仍是团队设置。
      expect(hasText('基本信息', detailRegion())).toBe(true);
    });

    it('manager 行 → Manager 配置：PUT /managers/{name} 整对象替换 → 回读后输入框是新值、保存回到禁用', async () => {
      const server = createServer();
      await render(server);
      const managerRow = must<HTMLButtonElement>('[data-manager-name="boss"]');
      userClick(managerRow);
      await settle();
      expect(managerRow.getAttribute('aria-current')).toBe('true');
      // Manager 选中：中栏回到引导，详情是 ManagerDetailPanel。
      expect(queryTestId('team-topology-header')).toBeNull();
      const heartbeat = () =>
        must<HTMLInputElement>('#manager-config-heartbeat');
      await vi.waitFor(() => expect(heartbeat().value).toBe('15m'));
      expect(button('保存配置', detailRegion()).disabled).toBe(true);

      await type(heartbeat(), '30m');
      await click('保存配置', detailRegion());

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: MANAGER_BOSS,
            body: {
              config: {
                heartbeatInterval: '30m',
                workerIdleTimeout: '',
                notifyChannel: '',
              },
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        const last = server.calls.findLastIndex((c) => c.method !== 'GET');
        expect(
          server.calls
            .slice(last + 1)
            .some((c) => c.method === 'GET' && c.path === MANAGER_BOSS),
        ).toBe(true);
        expect(button('保存配置', detailRegion()).disabled).toBe(true);
      });
      expect(heartbeat().value).toBe('30m');
      expect(server.managers[0]?.config).toEqual({
        heartbeatInterval: '30m',
        workerIdleTimeout: '',
        notifyChannel: '',
      });
    });
  },
);

describe(
  'TeamAgentsSection L3 / L2 / L1 表现（照原版）',
  { timeout: 20_000 },
  () => {
    it.each([
      [2, 'operator'],
      [1, 'viewer'],
    ])(
      '会话级别 %i（%s）：不读 Manager 列表、无 Manager 行；千锻入口禁用并给原因；行内「拉起就绪」不渲染；创建入口与团队设置保存不门控；危险区只有文案',
      async (level) => {
        const server = createServer(level);
        await render(server);

        // useManagers 只在 L3 启用：不发请求，也没有 Managers 分组。
        expect(reads(server, MANAGERS)).toBe(0);
        expect(query('[data-manager-name]')).toBeNull();
        expect(hasText('Managers', listRegion())).toBe(false);

        // 拓扑：千锻卡禁用 + title 原因；休眠成员没有「拉起就绪」。
        const card = byTestId<HTMLButtonElement>('millforge-card');
        expect(card.disabled).toBe(true);
        expect(card.getAttribute('title')).toBe('千锻注入需管理员（L1）权限');
        // 浏览器不会给 disabled 按钮派发点击；jsdom 里用原生 click() 等价。
        card.click();
        await settle();
        expect(query('[role="dialog"]')).toBeNull();
        expect(
          findButton('拉起就绪', topologyRow('w1') as HTMLElement),
        ).toBeUndefined();

        // 页头创建入口、团队设置入口、内联保存：原版都不门控。
        expect(button('创建 Agent').disabled).toBe(false);
        expect(button('创建团队').disabled).toBe(false);
        expect(button('团队设置').disabled).toBe(false);
        expect(byTestId<HTMLButtonElement>('basic-save').disabled).toBe(false);
        expect(byId('team-drawer-team-name').disabled).toBe(false);

        // 危险区：没有删除按钮，只有文案。
        await expand('危险区');
        expect(queryTestId('danger-delete')).toBeNull();
        expect(hasText('删除团队需要管理员（L1）权限。')).toBe(true);

        // Worker 详情：没有「删除」。
        await selectStandalone('free-1');
        await vi.waitFor(() =>
          expect(findButton('休眠', detailRegion())).toBeTruthy(),
        );
        expect(findButton('删除', detailRegion())).toBeUndefined();

        expect(writes(server)).toEqual([]);
      },
    );

    it('会话级别 3：有 Manager 行；千锻入口可用并打开弹窗；危险区有「删除团队」', async () => {
      const server = createServer(3);
      await render(server);

      await vi.waitFor(() =>
        expect(query('[data-manager-name="boss"]')).toBeTruthy(),
      );
      expect(reads(server, MANAGERS)).toBeGreaterThanOrEqual(1);
      const card = byTestId<HTMLButtonElement>('millforge-card');
      expect(card.disabled).toBe(false);
      expect(card.getAttribute('title')).toBeNull();
      await expand('危险区');
      expect(byTestId<HTMLButtonElement>('danger-delete').disabled).toBe(false);
      expect(hasText('删除团队需要管理员（L1）权限。')).toBe(false);
      expect(writes(server)).toEqual([]);
    });

    it('只读账号创建团队：POST 照发（前端不拦），后端 403 → 弹窗保持打开、输入保留，列表不变', async () => {
      const server = createServer(1);
      await render(server);

      await click('创建团队');
      const form = dialog('创建团队');
      await type(within(form, 'input[placeholder="team-name"]'), 'beta');
      await choose(within(form, 'button[role="combobox"]'), 'free-1');
      await click('创建', form);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'POST',
            path: TEAMS,
            body: {
              name: 'beta',
              workerMembers: [{ name: 'free-1', role: 'team_leader' }],
            },
          },
        ]),
      );
      await settle(100);
      expect(findDialog('创建团队')).toBeTruthy();
      expect(
        within<HTMLInputElement>(form, 'input[placeholder="team-name"]').value,
      ).toBe('beta');
      expect(findTeamRow('beta')).toBeUndefined();
      expect(server.teams).toHaveLength(1);
      expect(teamRow('alpha').getAttribute('aria-current')).toBe('true');
    });

    it('只读账号创建 Agent：POST 被 403 拒绝，弹窗保持打开、输入保留，未归属计数不变', async () => {
      const server = createServer(1);
      await render(server);

      await click('创建 Agent');
      const form = dialog('创建 Worker');
      await type(within(form, 'input[placeholder="worker-name"]'), 'nope');
      await click('创建', form);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'POST',
            path: WORKERS,
            body: { name: 'nope', runtime: 'openclaw' },
          },
        ]),
      );
      await settle(100);
      expect(findDialog('创建 Worker')).toBeTruthy();
      expect(
        within<HTMLInputElement>(form, 'input[placeholder="worker-name"]')
          .value,
      ).toBe('nope');
      expect(standaloneLabel()).toBe('未归属团队的 Worker（2）');
      expect(server.workers).toHaveLength(4);
    });

    it('2 级：Worker 详情休眠被接受并生效；内联团队设置保存被 403 拒绝、数据不变', async () => {
      const server = createServer(2);
      await render(server);

      await type(byId('team-drawer-team-name'), 'Hacked');
      userClick(byTestId('basic-save'));
      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'PUT', path: TEAM_ALPHA, body: { teamName: 'Hacked' } },
        ]),
      );
      await vi.waitFor(() =>
        expect(
          detailRegion().querySelector('[role="alert"]')?.textContent?.trim(),
        ).toBe('forbidden'),
      );
      expect(storedTeam(server).teamName).toBe('Alpha');
      expect(topologyHeader().textContent).not.toContain('Hacked');

      userClick(topologyRow('lead-a') as HTMLElement);
      await settle();
      await vi.waitFor(() =>
        expect(findButton('休眠', detailRegion())).toBeTruthy(),
      );
      await click('休眠', detailRegion());
      await vi.waitFor(() =>
        expect(writes(server)[1]).toEqual({
          method: 'POST',
          path: `${WORKERS}/lead-a/sleep`,
        }),
      );
      await vi.waitFor(() =>
        expect(topologyHeader().textContent).toContain('休眠 2'),
      );
      expect(storedWorker(server, 'lead-a').phase).toBe('Sleeping');
    });
  },
);
