import type { Component } from 'vue';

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
import { afterEach, describe, expect, it, vi } from 'vitest';

import TeamsSection from './teams-section.vue';

// 转写新增的用例（原版没有）：
// 1. 保存后实际生效：真实 hooks / 真实 API 层 + 一个有状态的假服务端（只替换
//    fetch），断言写请求（方法 / 路径 / 请求体）发出 → 重新读取 → 列表、抽屉和
//    再次打开的弹窗都是新值。
// 2. L1 / L2 / L3 下的表现：原版只有危险区「删除团队」按 userLevel >= 3 门控，
//    其余创建 / 编辑 / 保存 / 添加入口都不门控（只读账号点了由后端拒绝）。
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
  /** true = DELETE 返回成功但团队没删掉（controller 异步拒绝 / 仍在收敛）。 */
  deleteNoop: boolean;
  /** true = 所有写请求 403（只读账号被后端拒绝）。 */
  forbidWrites: boolean;
  /** true = 模拟 controller v1.2.x：团队 PUT 不接收 workerIdleTimeout。 */
  ignoreIdleTimeout: boolean;
  teams: Json[];
  /** 假服务端不认识的请求（每条用例结束时必须为空）。 */
  unexpected: string[];
  workers: Json[];
}

const TEAMS = '/api/agentteams/teams';
const TEAM_ALPHA = `${TEAMS}/alpha`;
const WORKERS = '/api/agentteams/workers';
const WORKER_W1 = `${WORKERS}/w1`;

const LEADER = { name: 'lead-a', role: 'team_leader' };
const W1 = { name: 'w1', role: 'worker' };
const FREE_1 = { name: 'free-1', role: 'worker' };

function seedTeam(overrides: Json = {}): Json {
  return {
    name: 'alpha',
    teamName: 'Alpha',
    phase: 'Active',
    description: 'old desc',
    admin: null,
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

function createServer(): FakeServer {
  return {
    calls: [],
    deleteNoop: false,
    forbidWrites: false,
    ignoreIdleTimeout: false,
    teams: [seedTeam()],
    unexpected: [],
    workers: [
      seedWorker('lead-a', {
        team: 'alpha',
        role: 'team_leader',
        modelProvider: 'prov-a',
      }),
      seedWorker('w1', { team: 'alpha', skills: ['s1'] }),
      seedWorker('free-1'),
      seedWorker('free-2'),
    ],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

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
  if (method === 'DELETE') {
    if (!server.deleteNoop) {
      server.teams.splice(index, 1);
      applyMembers(server, team, []);
    }
    return json({ ok: true });
  }
  // PUT = merge-patch：出现的字段整体替换（null = 清空），没出现的保持不变。
  const { workerMembers, ...patch } = body ?? {};
  if (server.ignoreIdleTimeout) delete patch.workerIdleTimeout;
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) Reflect.deleteProperty(team, key);
    else team[key] = value;
  }
  if (Array.isArray(workerMembers)) {
    applyMembers(server, team, workerMembers as Member[]);
  }
  return json(team);
}

function handle(
  server: FakeServer,
  method: string,
  path: string,
  body: Json | undefined,
): Response {
  if (path === '/api/auth/session') {
    return json({ authenticated: true, level: 3 });
  }
  if (method !== 'GET' && server.forbidWrites) {
    return json({ error: 'forbidden' }, 403);
  }
  if (path === '/api/agentteams/skills' && method === 'GET') {
    return json({
      skills: [
        { name: 's1', source: 'custom', description: 'custom skill' },
        { name: 's2', source: 'builtin', description: 'builtin skill' },
      ],
      total: 2,
    });
  }
  if (path === '/api/agentteams/mcps' && method === 'GET') {
    return json({
      servers: [
        { name: 'ctx7', url: 'http://mcp/ctx7', transport: 'streaminghttp' },
      ],
    });
  }
  if (path === TEAMS) {
    if (method === 'GET') return json(server.teams);
    const { workerMembers, ...rest } = body ?? {};
    const created = seedTeam({
      phase: 'Pending',
      teamName: '',
      description: '',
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
    const created = seedWorker(String(body?.name), {
      phase: 'Pending',
      model: '',
      ...body,
    });
    server.workers.push(created);
    return json(created);
  }
  const teamName = path.match(/^\/api\/agentteams\/teams\/([^/]+)$/)?.[1];
  if (teamName) {
    return handleTeam(server, method, decodeURIComponent(teamName), body);
  }
  const workerName = path.match(/^\/api\/agentteams\/workers\/([^/]+)$/)?.[1];
  if (workerName && method === 'PUT') {
    const name = decodeURIComponent(workerName);
    const index = server.workers.findIndex((item) => item.name === name);
    if (index === -1) return json({ error: 'not found' }, 404);
    // PUT = merge-patch：skills / mcpServers 整字段替换。
    server.workers[index] = { ...server.workers[index], ...body };
    return json(server.workers[index]);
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

async function mountWithQuery(component: Component) {
  wrappers.push(
    mount(component, {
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
}

async function render(server: FakeServer, userLevel = 3) {
  servers.push(server);
  useAgentTeamsStore.setState({ userLevel, isConnected: true });
  stubFetch(server);
  await mountWithQuery(TeamsSection);
  await vi.waitFor(() => expect(findCard('alpha')).not.toBeNull());
  // 等 Worker 列表也读完（添加 Worker / 成员行都依赖它）。
  await vi.waitFor(() =>
    expect(reads(server, WORKERS)).toBeGreaterThanOrEqual(2),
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

function hasTitle(text: string): boolean {
  return queryAll('h2').some((el) => el.textContent?.trim() === text);
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

/** 按标题取弹窗（抽屉自身也是 role=dialog，标题是团队名，不会撞）。 */
function dialog(title: string): HTMLElement {
  const found = queryAll('[role="dialog"]').find(
    (el) => el.querySelector('h2')?.textContent?.trim() === title,
  );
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

/** 列表里的一张团队卡片（卡片视图）。 */
function findCard(name: string): HTMLElement | null {
  return (
    query(`button[aria-label="为 ${name} 添加 Worker"]`)?.closest<HTMLElement>(
      '.team-card-enter',
    ) ?? null
  );
}

function card(name = 'alpha'): HTMLElement {
  const found = findCard(name);
  if (!found) throw new Error(`找不到团队卡片：${name}`);
  return found;
}

/** 打开卡片 / 表格行的「更多」菜单并选一项。 */
async function menu(teamName: string, item: string) {
  await click(`${teamName} 更多操作`);
  const found = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === item,
  );
  if (!found) throw new Error(`菜单里找不到：${item}`);
  userClick(found);
  await settle();
}

/** 「添加 Worker」弹层里的候选按钮。 */
function addWorkerCandidate(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>(
    '[data-slot="popover-content"] button',
  ).find((el) => el.textContent?.trim() === name);
}

function drawer(): HTMLElement {
  return byTestId('team-drawer');
}

async function openDrawer(name = 'alpha') {
  await click('详情', card(name));
  await vi.waitFor(() => expect(queryTestId('team-drawer')).toBeTruthy());
  await settle();
}

/** 展开抽屉里的一个分区（已展开则不动）。 */
async function expand(title: string) {
  const toggle = [
    ...drawer().querySelectorAll<HTMLButtonElement>('button[aria-expanded]'),
  ].find((el) => el.textContent?.trim() === title);
  if (!toggle) throw new Error(`找不到分区：${title}`);
  if (toggle.getAttribute('aria-expanded') !== 'true') {
    userClick(toggle);
    await settle();
  }
}

function memberRow(name: string): HTMLElement {
  return byTestId(`member-${name}`);
}

/** 「加入未归属 Worker」分区里某个 Worker 的「加入本团队」按钮。 */
function joinButton(name: string): HTMLButtonElement | undefined {
  return [...drawer().querySelectorAll<HTMLButtonElement>('button')].find(
    (el) =>
      el.textContent?.trim() === '加入本团队' &&
      el.parentElement?.querySelector('span.font-mono')?.textContent?.trim() ===
        name,
  );
}

/** 页面内的删除提示条（role=alert；排除 toast 自己的节点）。 */
function deleteAlert(): HTMLElement | undefined {
  return queryAll('[role="alert"]').find((el) =>
    el.textContent?.includes('团队 "alpha" 删除'),
  );
}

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

describe(
  'teamsSection 保存后实际生效 · 创建与编辑',
  { timeout: 20_000 },
  () => {
    it('创建团队：POST /teams 带 workerMembers → 列表重读，新卡片出现，弹窗关闭并重置', async () => {
      const server = createServer();
      await render(server);
      expect(must('h1').textContent?.trim()).toBe('团队 · 1');
      expect(findCard('beta')).toBeNull();

      await click('创建团队');
      expect(hasTitle('创建团队')).toBe(true);
      const form = dialog('创建团队');
      expect(button('创建', form).disabled).toBe(true);
      await type(within(form, 'input[placeholder="team-name"]'), 'beta');
      // DOM 顺序：Leader / Worker 名单。
      await choose(within(form, 'button[role="combobox"]'), 'free-1');
      await type(within(form, 'input[placeholder="显示名称（可选）"]'), 'Beta');
      await type(
        within(form, 'textarea[placeholder="团队描述（可选）"]'),
        'beta desc',
      );
      const pickers = form.querySelectorAll<HTMLElement>(
        'button[role="combobox"]',
      );
      await choose(pickers[1] as HTMLElement, 'free-2');
      expect(findButton('移除 free-2', form)).toBeTruthy();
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
              teamName: 'Beta',
              description: 'beta desc',
              workerMembers: [
                { name: 'free-1', role: 'team_leader' },
                { name: 'free-2', role: 'worker' },
              ],
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(reads(server, TEAMS)).toBeGreaterThan(listReads);
        expect(findCard('beta')).not.toBeNull();
        expect(hasTitle('创建团队')).toBe(false);
      });
      expect(must('h1').textContent?.trim()).toBe('团队 · 2');
      expect(card('beta').textContent).toContain('beta desc');
      expect(card('beta').textContent).toContain('free-1');
      expect(storedTeam(server, 'beta')).toMatchObject({
        leaderName: 'free-1',
        workerNames: ['free-2'],
      });

      // 再次打开是空表单（创建成功后重置）。
      await click('创建团队');
      const again = dialog('创建团队');
      expect(
        within<HTMLInputElement>(again, 'input[placeholder="team-name"]').value,
      ).toBe('');
      expect(findButton('移除 free-2', again)).toBeUndefined();
      expect(button('创建', again).disabled).toBe(true);
    });

    it('创建弹窗内联新建 Worker：POST /workers → Worker 列表重读并入队，随后 POST /teams 引用它', async () => {
      const server = createServer();
      await render(server);

      await click('创建团队');
      const form = dialog('创建团队');
      await click('＋ 新建 Worker（Worker CRD）', form);
      await type(within(form, 'input[placeholder="worker-name"]'), 'new-w');
      const workerReads = reads(server, WORKERS);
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
        expect(findButton('移除 new-w', form)).toBeTruthy();
        // 成功后折叠区收起。
        expect(
          form.querySelector('input[placeholder="worker-name"]'),
        ).toBeNull();
      });

      await type(within(form, 'input[placeholder="team-name"]'), 'gamma');
      await choose(within(form, 'button[role="combobox"]'), 'free-1');
      await click('创建', form);

      await vi.waitFor(() =>
        expect(writes(server)[1]).toEqual({
          method: 'POST',
          path: TEAMS,
          body: {
            name: 'gamma',
            workerMembers: [
              { name: 'free-1', role: 'team_leader' },
              { name: 'new-w', role: 'worker' },
            ],
          },
        }),
      );
      // new-w 已存在，建队前的存在性检查不会再补建一次。
      expect(writes(server)).toHaveLength(2);
      await vi.waitFor(() => {
        expect(findCard('gamma')).not.toBeNull();
        expect(hasTitle('创建团队')).toBe(false);
      });
    });

    it('编辑团队：PUT /teams/{name} 整表单 → 列表重读，卡片和再次打开的弹窗都是新值', async () => {
      const server = createServer();
      await render(server);
      expect(card().textContent).toContain('old desc');

      await menu('alpha', '编辑');
      expect(hasTitle('编辑团队 - alpha')).toBe(true);
      const form = dialog('编辑团队 - alpha');
      const teamName = within<HTMLInputElement>(
        form,
        'input[placeholder="显示名称"]',
      );
      expect(teamName.value).toBe('Alpha');
      await type(teamName, 'Alpha 2');
      await type(within(form, 'textarea[placeholder="团队描述"]'), 'new desc');
      await type(byId('team-llm-alpha-llmMaxRetries'), '5');
      await choose(within(form, 'button[role="combobox"]'), 'free-1');
      expect(findButton('移除 free-1', form)).toBeTruthy();

      const listReads = reads(server, TEAMS);
      await click('更新', form);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: {
              teamName: 'Alpha 2',
              description: 'new desc',
              llmMaxRetries: '5',
              workerMembers: [LEADER, W1, FREE_1],
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(reads(server, TEAMS)).toBeGreaterThan(listReads);
        expect(hasTitle('编辑团队 - alpha')).toBe(false);
        expect(card().textContent).toContain('new desc');
      });
      expect(card().textContent).not.toContain('old desc');
      expect(card().textContent).toContain('2/2');

      await menu('alpha', '编辑');
      const again = dialog('编辑团队 - alpha');
      expect(
        within<HTMLInputElement>(again, 'input[placeholder="显示名称"]').value,
      ).toBe('Alpha 2');
      expect(
        within<HTMLTextAreaElement>(again, 'textarea[placeholder="团队描述"]')
          .value,
      ).toBe('new desc');
      expect(byId('team-llm-alpha-llmMaxRetries').value).toBe('5');
      expect(findButton('移除 w1', again)).toBeTruthy();
      expect(findButton('移除 free-1', again)).toBeTruthy();
    });

    it('编辑团队移除成员：PUT 的 workerMembers 只剩 Leader → 重读后卡片成员数归零', async () => {
      const server = createServer();
      await render(server);
      expect(card().textContent).toContain('1/1');

      await menu('alpha', '编辑');
      const form = dialog('编辑团队 - alpha');
      await click('移除 w1', form);
      expect(findButton('移除 w1', form)).toBeUndefined();
      await click('更新', form);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: {
              teamName: 'Alpha',
              description: 'old desc',
              workerMembers: [LEADER],
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).teams).toBe(true);
        expect(card().textContent).toContain('0/0');
      });
      expect(storedTeam(server).workerNames).toEqual([]);
      expect(storedWorker(server, 'w1').team).toBe('');
    });

    it('卡片添加 Worker：PUT /teams/{name} 追加成员 → 列表重读，候选里不再有它', async () => {
      const server = createServer();
      await render(server);

      await click('为 alpha 添加 Worker');
      await vi.waitFor(() => expect(addWorkerCandidate('free-1')).toBeTruthy());
      expect(addWorkerCandidate('free-2')).toBeTruthy();
      // 已归属的 Worker 不在候选里。
      expect(addWorkerCandidate('w1')).toBeUndefined();
      expect(addWorkerCandidate('lead-a')).toBeUndefined();

      userClick(addWorkerCandidate('free-1') as HTMLElement);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { workerMembers: [LEADER, W1, FREE_1] },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).teams).toBe(true);
        expect(card().textContent).toContain('2/2');
        expect(addWorkerCandidate('free-1')).toBeUndefined();
      });
      expect(storedTeam(server).workerNames).toEqual(['w1', 'free-1']);
    });

    it('表格视图：整行点击开抽屉，行内添加 Worker 走同一条 PUT', async () => {
      const server = createServer();
      await render(server);

      const tab = queryAll('[role="tab"]').find(
        (el) => el.textContent?.trim() === '表格',
      );
      userClick(tab as HTMLElement);
      await settle();
      const row = byTestId('team-row-alpha');
      expect(findCard('alpha')).toBeNull();
      expect(row.textContent).toContain('lead-a');
      expect(row.textContent).toContain('1/1');

      await click('为 alpha 添加 Worker');
      await vi.waitFor(() => expect(addWorkerCandidate('free-2')).toBeTruthy());
      userClick(addWorkerCandidate('free-2') as HTMLElement);
      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: {
              workerMembers: [LEADER, W1, { name: 'free-2', role: 'worker' }],
            },
          },
        ]),
      );
      await vi.waitFor(() =>
        expect(byTestId('team-row-alpha').textContent).toContain('2/2'),
      );
      // 操作列的点击不冒泡到行（没有顺带打开抽屉）。
      expect(queryTestId('team-drawer')).toBeNull();

      userClick(within(byTestId('team-row-alpha'), 'td'));
      await vi.waitFor(() => expect(queryTestId('team-drawer')).toBeTruthy());
      expect(drawer().textContent).toContain('Leader lead-a');
    });
  },
);

describe(
  'teamsSection 保存后实际生效 · 抽屉设置面板',
  { timeout: 20_000 },
  () => {
    it('基本信息：字段级 diff 的 PUT（清空心跳 = null）→ 团队与 Worker 列表重读，抽屉头和卡片是新值；再点保存不再发请求', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      expect(drawer().textContent).toContain('Alpha');

      await type(byId('team-drawer-team-name'), 'Alpha 2');
      await type(byId('team-drawer-description'), 'new desc');
      await type(byId('team-drawer-heartbeat'), '');
      await type(byId('team-drawer-subagent-model'), 'sub-model');
      const peer = byId<HTMLButtonElement>('team-drawer-peer-mentions');
      expect(peer.getAttribute('aria-checked')).toBe('true');
      userClick(peer);
      await settle();

      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: {
              teamName: 'Alpha 2',
              description: 'new desc',
              heartbeatEvery: null,
              subagentModel: 'sub-model',
              peerMentions: false,
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server)).toEqual({
          teams: true,
          workers: true,
        });
        // 抽屉头的显示名跟随列表刷新。
        expect(
          within(drawer(), '[data-slot="sheet-description"]').textContent,
        ).toContain('Alpha 2');
        expect(card().textContent).toContain('new desc');
      });
      expect(storedTeam(server)).toMatchObject({
        teamName: 'Alpha 2',
        description: 'new desc',
        subagentModel: 'sub-model',
        peerMentions: false,
        // 没改的字段不在 PUT 里，服务端保持原值。
        workerIdleTimeout: '720m',
        workerNames: ['w1'],
      });
      expect(storedTeam(server).heartbeatEvery).toBeUndefined();
      // 回读与发出的一致：没有「未生效」提示。
      expect(drawer().querySelector('[role="status"]')).toBeNull();
      expect(byId('team-drawer-team-name').value).toBe('Alpha 2');
      expect(peer.getAttribute('aria-checked')).toBe('false');

      // 草稿已与回读一致：再点保存不发请求。
      userClick(byTestId('basic-save'));
      await settle(100);
      expect(writes(server)).toHaveLength(1);
    });

    it('基本信息无改动点保存：不发任何写请求', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();

      userClick(byTestId('basic-save'));
      await settle(100);

      expect(writes(server)).toEqual([]);
    });

    it('空闲超时：PUT 发出但后端不回显 → 如实提示「未确认」', async () => {
      const server = createServer();
      server.ignoreIdleTimeout = true;
      await render(server);
      await openDrawer();

      await type(byId('team-drawer-idle-timeout'), '30m');
      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { workerIdleTimeout: '30m' },
          },
        ]),
      );
      await vi.waitFor(() =>
        expect(
          drawer().querySelector('[role="status"]')?.textContent,
        ).toContain('空闲超时未确认：后端未回显该字段'),
      );
      expect(storedTeam(server).workerIdleTimeout).toBe('720m');
    });

    it('空闲超时：后端接收并回显 → 无提示', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();

      await type(byId('team-drawer-idle-timeout'), '30m');
      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(storedTeam(server).workerIdleTimeout).toBe('30m'),
      );
      await vi.waitFor(() =>
        expect(rereadAfterLastWrite(server).teams).toBe(true),
      );
      await settle();
      expect(drawer().querySelector('[role="status"]')).toBeNull();
    });

    it('lLM 调优：非法值不发请求；合法值随团队 PUT 只带改动键 → 重读后回填', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      await expand('LLM 调优');

      const retries = byId('team-drawer-llm-llmMaxRetries');
      expect(retries.value).toBe('');
      await type(retries, '-1');
      userClick(byTestId('basic-save'));
      await settle(100);
      expect(writes(server)).toEqual([]);
      expect(
        drawer().querySelector('[role="alert"]')?.textContent?.trim(),
      ).toBe('最大重试次数：须为非负数字（整数或小数）');

      await type(retries, '5');
      await type(byId('team-drawer-llm-llmStreamIdleTimeout'), '90');
      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { llmMaxRetries: '5', llmStreamIdleTimeout: '90' },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).teams).toBe(true);
        expect(drawer().querySelector('[role="alert"]')).toBeNull();
      });
      expect(storedTeam(server)).toMatchObject({
        llmMaxRetries: '5',
        llmStreamIdleTimeout: '90',
      });
      expect(byId('team-drawer-llm-llmMaxRetries').value).toBe('5');

      // 草稿已与回读一致：再点保存不发请求。
      userClick(byTestId('basic-save'));
      await settle(100);
      expect(writes(server)).toHaveLength(1);
    });

    it('添加成员：PUT /teams/{name} 全量 workerMembers → 团队与 Worker 列表重读，保存按钮回到禁用', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      const save = byTestId<HTMLButtonElement>('members-save');
      expect(save.disabled).toBe(true);

      await choose(
        within(drawer(), 'button[role="combobox"][aria-label="添加成员"]'),
        'free-1',
      );
      expect(memberRow('free-1').textContent).toContain('free-1-model');
      expect(save.disabled).toBe(false);
      userClick(save);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { workerMembers: [LEADER, W1, FREE_1] },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server)).toEqual({
          teams: true,
          workers: true,
        });
        expect(byTestId<HTMLButtonElement>('members-save').disabled).toBe(true);
      });
      expect(storedTeam(server).workerNames).toEqual(['w1', 'free-1']);
      expect(storedWorker(server, 'free-1').team).toBe('alpha');
      expect(card().textContent).toContain('2/2');
      expect(
        within(drawer(), '[data-slot="sheet-description"]').textContent,
      ).toContain('2/2 Workers');
    });

    it('移除成员：PUT 的 workerMembers 不再含它 → 重读后它出现在「未归属 Worker」里', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      await expand('加入未归属 Worker');
      expect(joinButton('w1')).toBeUndefined();

      await click('移除 w1', drawer());
      expect(queryTestId('member-w1')).toBeNull();
      userClick(byTestId('members-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { workerMembers: [LEADER] },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).teams).toBe(true);
        expect(joinButton('w1')).toBeTruthy();
      });
      expect(storedTeam(server).workerNames).toEqual([]);
      expect(card().textContent).toContain('0/0');
    });

    it('批量改模型：弹窗只刷本地草稿；保存成员只 PUT 改动行的 Worker（model + provider），不 PUT 团队', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();

      await click('设置模型', byTestId('batch-workers'));
      const batch = dialog('批量设置模型 - Workers 批');
      await type(within(batch, 'input[aria-label="Provider"]'), 'prov-b');
      await type(within(batch, 'input[aria-label="请求模型别名"]'), 'batch-m');
      await click('保存', batch);
      await vi.waitFor(() =>
        expect(memberRow('w1').textContent).toContain('batch-m'),
      );
      expect(memberRow('w1').textContent).toContain('待保存');
      // Leader 行不受 Workers 批影响。
      expect(memberRow('lead-a').textContent).toContain('lead-a-model');
      expect(writes(server)).toEqual([]);

      userClick(byTestId('members-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: WORKER_W1,
            body: { model: 'batch-m', modelProvider: 'prov-b' },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(memberRow('w1').textContent).not.toContain('待保存');
      });
      expect(memberRow('w1').textContent).toContain('batch-m');
      expect(storedWorker(server, 'w1')).toMatchObject({
        model: 'batch-m',
        modelProvider: 'prov-b',
      });
      expect(storedWorker(server, 'lead-a').model).toBe('lead-a-model');
    });

    it('行内改模型：直写 PUT /workers/{name}（provider 未改只带 model）→ Worker 列表重读，行内是新值', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();

      await click('改模型', memberRow('lead-a'));
      const editor = dialog('编辑模型 - lead-a');
      expect(
        within<HTMLInputElement>(editor, 'input[aria-label="Provider"]').value,
      ).toBe('prov-a');
      expect(button('保存', editor).disabled).toBe(true);
      await type(
        within(editor, 'input[aria-label="请求模型别名"]'),
        'lead-model-v2',
      );
      await click('保存', editor);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: `${WORKERS}/lead-a`,
            body: { model: 'lead-model-v2' },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(hasTitle('编辑模型 - lead-a')).toBe(false);
        expect(memberRow('lead-a').textContent).toContain('lead-model-v2');
      });
      expect(memberRow('lead-a').textContent).not.toContain('待保存');
      // 行内已直写：成员保存按钮不因此变脏。
      expect(byTestId<HTMLButtonElement>('members-save').disabled).toBe(true);
      expect(storedWorker(server, 'lead-a')).toMatchObject({
        model: 'lead-model-v2',
        modelProvider: 'prov-a',
      });
    });

    it('加入未归属 Worker：PUT 合并进现有成员 → 重读后它从未归属区消失', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      await expand('加入未归属 Worker');
      expect(joinButton('free-1')).toBeTruthy();
      expect(joinButton('free-2')).toBeTruthy();

      userClick(joinButton('free-1') as HTMLElement);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: TEAM_ALPHA,
            body: { workerMembers: [LEADER, W1, FREE_1] },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server)).toEqual({
          teams: true,
          workers: true,
        });
        expect(joinButton('free-1')).toBeUndefined();
      });
      expect(joinButton('free-2')).toBeTruthy();
      expect(card().textContent).toContain('2/2');
    });

    it('技能分配：PUT /workers/{name} {skills} 整字段替换 → Worker 列表重读，勾选保持、保存回到禁用', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      await expand('团队技能');
      await vi.waitFor(() => expect(queryTestId('skill-matrix')).toBeTruthy());

      const box = (skill: string) =>
        within<HTMLInputElement>(drawer(), `input[aria-label="w1 ${skill}"]`);
      expect(box('s1').checked).toBe(true);
      expect(box('s2').checked).toBe(false);
      // 矩阵只列 workerNames 里的成员（Leader 不在矩阵里，原版如此）。
      expect(
        drawer().querySelector('input[aria-label="lead-a s1"]'),
      ).toBeNull();
      const save = byTestId<HTMLButtonElement>('skills-save');
      expect(save.disabled).toBe(true);

      box('s2').click();
      box('s1').click();
      await settle();
      expect(save.disabled).toBe(false);
      userClick(save);

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'PUT', path: WORKER_W1, body: { skills: ['s2'] } },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(byTestId<HTMLButtonElement>('skills-save').disabled).toBe(true);
      });
      expect(box('s1').checked).toBe(false);
      expect(box('s2').checked).toBe(true);
      expect(storedWorker(server, 'w1').skills).toEqual(['s2']);
    });

    it('mCP 分配：选择器确认后 PUT /workers/{name} {mcpServers} → Worker 列表重读，成员行出现徽标', async () => {
      const server = createServer();
      await render(server);
      await openDrawer();
      await expand('团队技能');
      expect(drawer().textContent).toContain('未分配 MCP');

      await click('编辑 w1 MCP', drawer());
      const editor = dialog('编辑 MCP - w1');
      expect(editor.textContent).toContain('暂未选择 MCP 服务器');
      await click('选择 MCP 服务器...', editor);
      const picker = dialog('选择 MCP 服务器');
      const candidate = [...picker.querySelectorAll('button')].find((el) =>
        el.textContent?.includes('ctx7'),
      );
      userClick(candidate as HTMLElement);
      await settle();
      await click('确定 (1 个)', picker);
      // 选择器确认只改弹窗草稿，不发请求。
      expect(writes(server)).toEqual([]);
      expect(editor.textContent).toContain('ctx7');

      userClick(byTestId('mcp-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          {
            method: 'PUT',
            path: WORKER_W1,
            body: {
              mcpServers: [
                { name: 'ctx7', url: 'http://mcp/ctx7', transport: 'http' },
              ],
            },
          },
        ]),
      );
      await vi.waitFor(() => {
        expect(rereadAfterLastWrite(server).workers).toBe(true);
        expect(hasTitle('编辑 MCP - w1')).toBe(false);
        expect(drawer().textContent).not.toContain('未分配 MCP');
      });
      expect(
        button('编辑 w1 MCP', drawer()).parentElement?.textContent,
      ).toContain('ctx7');
    });
  },
);

describe('teamsSection 保存后实际生效 · 删除', { timeout: 20_000 }, () => {
  it('危险区删除：输入团队名确认 → DELETE /teams/{name} → 抽屉关闭、卡片消失；撤销 = 按快照 POST /teams 重建', async () => {
    const server = createServer();
    await render(server);
    await openDrawer();
    await expand('危险区');

    userClick(byTestId('danger-delete'));
    await settle();
    const confirm = byTestId<HTMLButtonElement>('danger-delete-confirm');
    expect(hasTitle('删除团队 alpha')).toBe(true);
    expect(confirm.disabled).toBe(true);
    await type(byId('team-delete-confirm'), 'alph');
    expect(confirm.disabled).toBe(true);
    await type(byId('team-delete-confirm'), 'alpha');
    expect(confirm.disabled).toBe(false);
    userClick(confirm);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([{ method: 'DELETE', path: TEAM_ALPHA }]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server).teams).toBe(true);
      expect(queryTestId('team-drawer')).toBeNull();
      expect(findCard('alpha')).toBeNull();
      expect(hasText('暂无团队')).toBe(true);
    });
    expect(server.teams).toEqual([]);

    // 6 秒内可撤销：按删除前的快照重建。
    await vi.waitFor(() =>
      expect(findButton('撤销（按快照重建）')).toBeTruthy(),
    );
    userClick(button('撤销（按快照重建）'));

    await vi.waitFor(() =>
      expect(writes(server)[1]).toEqual({
        method: 'POST',
        path: TEAMS,
        body: {
          name: 'alpha',
          teamName: 'Alpha',
          description: 'old desc',
          workerMembers: [LEADER, W1],
          heartbeatEvery: '10m',
          peerMentions: true,
        },
      }),
    );
    await vi.waitFor(() => expect(findCard('alpha')).not.toBeNull());
    expect(storedTeam(server)).toMatchObject({
      leaderName: 'lead-a',
      workerNames: ['w1'],
      heartbeatEvery: '10m',
    });
  });

  it('列表菜单删除：确认弹窗 → DELETE → 卡片消失，约 2 秒后再读一次核实，无警示', async () => {
    const server = createServer();
    await render(server);

    await menu('alpha', '删除');
    const confirm = must('[role="alertdialog"]');
    expect(confirm.textContent).toContain('确定要删除团队 "alpha" 吗？');
    expect(writes(server)).toEqual([]);
    await click('删除', confirm);

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([{ method: 'DELETE', path: TEAM_ALPHA }]),
    );
    await vi.waitFor(() => {
      expect(rereadAfterLastWrite(server).teams).toBe(true);
      expect(findCard('alpha')).toBeNull();
      expect(hasText('暂无团队')).toBe(true);
    });
    await settle(300);
    const settled = reads(server, TEAMS);
    await vi.waitFor(
      () => expect(reads(server, TEAMS)).toBeGreaterThan(settled),
      { timeout: 5000 },
    );
    await settle(100);
    expect(deleteAlert()).toBeUndefined();
    expect(findCard('alpha')).toBeNull();
  });

  it('删除接口返回成功但团队仍在：核实重读后出现「可能未完成」警示，团队卡片回来', async () => {
    const server = createServer();
    server.deleteNoop = true;
    await render(server);

    await menu('alpha', '删除');
    await click('删除', must('[role="alertdialog"]'));

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([{ method: 'DELETE', path: TEAM_ALPHA }]),
    );
    await vi.waitFor(() => expect(deleteAlert()).toBeTruthy(), {
      timeout: 5000,
    });
    const text = deleteAlert()?.textContent?.replaceAll(/\s+/g, ' ') ?? '';
    expect(text).toContain('团队 "alpha" 删除可能未完成：');
    expect(text).toContain('接口返回成功但团队仍存在，可能未完全删除');
    expect(findCard('alpha')).not.toBeNull();

    await click('关闭错误提示');
    expect(deleteAlert()).toBeUndefined();
  });

  it('删除被后端拒绝：DELETE 已发出 → 错误条，团队仍在列表里', async () => {
    const server = createServer();
    await render(server);
    server.forbidWrites = true;

    await menu('alpha', '删除');
    await click('删除', must('[role="alertdialog"]'));

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([{ method: 'DELETE', path: TEAM_ALPHA }]),
    );
    await vi.waitFor(() => expect(deleteAlert()).toBeTruthy());
    const text = deleteAlert()?.textContent?.replaceAll(/\s+/g, ' ') ?? '';
    // 客户端错误（4xx）只显示后端给的原因文本（formatErrorMessage 的口径）。
    expect(text.trim()).toBe('团队 "alpha" 删除失败： forbidden');
    expect(findCard('alpha')).not.toBeNull();
    expect(card().querySelector('[role="status"]')).toBeNull();
    expect(server.teams).toHaveLength(1);
  });
});

describe(
  'teamsSection L1 / L2 / L3 表现（照原版）',
  { timeout: 20_000 },
  () => {
    it.each([
      [2, 'operator'],
      [1, 'viewer'],
    ])(
      '会话级别 %i（%s）：只有危险区的删除团队被收起并给出文案；创建 / 编辑 / 删除菜单 / 保存 / 成员 / 技能入口原版都不门控',
      async (userLevel) => {
        const server = createServer();
        await render(server, userLevel);

        // 列表页：创建、添加 Worker、菜单里的编辑 / 删除都在且可点。
        expect(button('创建团队').disabled).toBe(false);
        expect(button('为 alpha 添加 Worker').disabled).toBe(false);
        await click('alpha 更多操作');
        const items = queryAll('[role="menuitem"]');
        expect(items.map((el) => el.textContent?.trim())).toEqual([
          '查看拓扑',
          '编辑',
          '删除',
        ]);
        for (const item of items) {
          expect(item.getAttribute('aria-disabled')).not.toBe('true');
        }
        userClick(items[1] as HTMLElement);
        await settle();
        const form = dialog('编辑团队 - alpha');
        expect(button('更新', form).disabled).toBe(false);
        await click('取消', form);

        // 抽屉：保存、成员、技能、加入未归属都可操作。
        await openDrawer();
        expect(byTestId<HTMLButtonElement>('basic-save').disabled).toBe(false);
        expect(byId('team-drawer-team-name').disabled).toBe(false);
        expect(queryTestId('members-save')).toBeTruthy();
        expect(button('改模型', memberRow('w1')).disabled).toBe(false);
        expect(button('移除 w1', drawer()).disabled).toBe(false);
        expect(
          drawer().querySelector(
            'button[role="combobox"][aria-label="添加成员"]',
          ),
        ).toBeTruthy();
        await expand('团队技能');
        await vi.waitFor(() =>
          expect(queryTestId('skill-matrix')).toBeTruthy(),
        );
        expect(
          within<HTMLInputElement>(drawer(), 'input[aria-label="w1 s2"]')
            .disabled,
        ).toBe(false);
        expect(button('编辑 w1 MCP', drawer()).disabled).toBe(false);
        await expand('加入未归属 Worker');
        expect(joinButton('free-1')?.disabled).toBe(false);

        // 危险区：没有删除按钮，只有文案（文案写 L1、判断用 >= 3，原版口径如此）。
        await expand('危险区');
        expect(queryTestId('danger-delete')).toBeNull();
        expect(hasText('删除团队需要管理员（L1）权限。')).toBe(true);

        expect(writes(server)).toEqual([]);
      },
    );

    it('会话级别 3：危险区有「删除团队」，没有权限文案', async () => {
      const server = createServer();
      await render(server, 3);
      await openDrawer();
      await expand('危险区');

      expect(byTestId<HTMLButtonElement>('danger-delete').disabled).toBe(false);
      expect(hasText('删除团队需要管理员（L1）权限。')).toBe(false);
      expect(writes(server)).toEqual([]);
    });

    it('只读账号点保存：PUT 照发（前端不拦），后端 403 → 抽屉内报错，数据和界面不变', async () => {
      const server = createServer();
      server.forbidWrites = true;
      await render(server, 1);
      await openDrawer();

      await type(byId('team-drawer-team-name'), 'Hacked');
      userClick(byTestId('basic-save'));

      await vi.waitFor(() =>
        expect(writes(server)).toEqual([
          { method: 'PUT', path: TEAM_ALPHA, body: { teamName: 'Hacked' } },
        ]),
      );
      await vi.waitFor(() =>
        expect(
          drawer().querySelector('[role="alert"]')?.textContent?.trim(),
        ).toBe('forbidden'),
      );
      expect(storedTeam(server).teamName).toBe('Alpha');
      expect(
        within(drawer(), '[data-slot="sheet-description"]').textContent,
      ).toContain('Alpha');
      expect(
        within(drawer(), '[data-slot="sheet-description"]').textContent,
      ).not.toContain('Hacked');
      expect(byTestId<HTMLButtonElement>('basic-save').disabled).toBe(false);
    });
  },
);
