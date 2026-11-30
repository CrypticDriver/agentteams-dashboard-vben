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
import { formatQuotaValue } from '@/lib/quota-edit';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import HumansSection from './humans-section.vue';
import HumanDrawer from './humans/human-drawer.vue';
import HumanModelAccessDialog from './humans/human-model-access-dialog.vue';
import HumanWorkspaceAccessDialog from './humans/human-workspace-access-dialog.vue';

// 转写新增的两组用例（原版没有）：
// 1. 保存后实际生效：真实 hooks + 一个有状态的假服务端（只替换 fetch），断言
//    写请求发出 → 重新读取 → 页面显示新值、再次打开弹窗也是新值。
// 2. 只读 / 非管理员账号下的门控。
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

interface FakeServer {
  calls: Array<{ body?: unknown; method: string; path: string }>;
  humans: Json[];
  quota: Record<string, Json>;
  teams: Json[];
  workers: Json[];
}

function createServer(): FakeServer {
  return {
    calls: [],
    humans: [
      {
        name: 'admin',
        displayName: 'System Admin',
        phase: 'Active',
        permissionLevel: 1,
        matrixUserID: '@admin:test',
        initialPassword: '',
        rooms: [],
        message: '',
        systemAdmin: true,
      },
      {
        name: 'alice',
        displayName: 'Alice',
        phase: 'Active',
        permissionLevel: 2,
        matrixUserID: '@alice:owned.test',
        initialPassword: '',
        rooms: [],
        message: '',
        accessibleTeams: ['team-a'],
        accessibleWorkers: [],
        modelAccess: {
          scopes: [
            {
              role: '',
              main: { entries: [{ provider: 'higress', model: 'gpt-5' }] },
            },
          ],
        },
        workspaceAccess: {
          grants: [
            { team: 'team-b', paths: ['files/shared/**'], mode: 'read' },
          ],
        },
      },
    ],
    quota: { alice: { usedBytes: 12_000_000, quotaBytes: 1_000_000_000 } },
    teams: [{ name: 'team-a', humanMembers: ['alice'] }, { name: 'team-b' }],
    workers: [{ name: 'worker-a' }],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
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
  if (path === '/api/agentteams/teams') return json(server.teams);
  if (path === '/api/agentteams/workers') return json(server.workers);
  if (path === '/api/agentteams/model-access-tables') {
    return json({ tables: [] });
  }
  if (path === '/api/agentteams/humans') {
    if (method === 'GET') return json({ humans: server.humans });
    const created = {
      phase: 'Pending',
      matrixUserID: '',
      initialPassword: '',
      rooms: [],
      message: '',
      ...body,
    };
    server.humans.push(created);
    return json(created);
  }
  const quotaName = path.match(
    /^\/api\/agentteams\/humans\/([^/]+)\/quota$/,
  )?.[1];
  if (quotaName) {
    const name = decodeURIComponent(quotaName);
    if (method === 'GET') {
      return json(server.quota[name] ?? { usedBytes: 0, quotaBytes: null });
    }
    server.quota[name] = { ...server.quota[name], ...body };
    return json({ ok: true });
  }
  const humanName = path.match(/^\/api\/agentteams\/humans\/([^/]+)$/)?.[1];
  if (humanName) {
    const name = decodeURIComponent(humanName);
    const index = server.humans.findIndex((item) => item.name === name);
    if (index === -1) return json({ error: 'not found' }, 404);
    if (method === 'GET') return json(server.humans[index]);
    if (method === 'DELETE') {
      server.humans.splice(index, 1);
      return json({ ok: true });
    }
    // PUT = merge-patch：出现的字段整体替换，没出现的保持不变。
    server.humans[index] = { ...server.humans[index], ...body };
    return json(server.humans[index]);
  }
  return json({ error: `unexpected ${method} ${path}` }, 404);
}

const wrappers: Array<{ unmount: () => void }> = [];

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
  useAgentTeamsStore.setState({ userLevel, isConnected: true });
  stubFetch(server);
  await mountWithQuery(HumansSection);
}

/** 直接挂抽屉（页面在会话级别 < 3 时没有列表行，进不到抽屉）。 */
async function renderDrawer(server: FakeServer, userLevel: number) {
  stubFetch(server);
  await mountWithQuery({
    components: { HumanDrawer },
    setup: () => ({
      human: stored(server, 'alice'),
      teams: server.teams,
      userLevel,
      workers: server.workers,
    }),
    template: `
      <HumanDrawer
        :human="human"
        :teams="teams"
        :workers="workers"
        :user-level="userLevel"
      />
    `,
  });
  await vi.waitFor(() => {
    expect(cardSubtitle('模型授权')).not.toBe('读取中…');
    expect(cardSubtitle('工作区容量配额')).not.toBe('读取中…');
  });
}

function writes(server: FakeServer) {
  return server.calls.filter((call) => call.method !== 'GET');
}

function stored(server: FakeServer, name: string): Json {
  const found = server.humans.find((item) => item.name === name);
  if (!found) throw new Error(`假服务端里没有 ${name}`);
  return found;
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function findButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
}

function button(name: string): HTMLButtonElement {
  const found = findButton(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function click(name: string) {
  userClick(button(name));
  await settle();
}

/** 抽屉里的卡片按钮：标题 + 副标题。 */
function card(title: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.querySelector('span.font-medium')?.textContent?.trim() === title,
  );
  if (!found) throw new Error(`找不到卡片：${title}`);
  return found;
}

function cardSubtitle(title: string): string {
  return card(title).querySelector('span.text-xs')?.textContent?.trim() ?? '';
}

function hasTitle(text: string): boolean {
  return queryAll('h2').some((el) => el.textContent?.trim() === text);
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function row(name: string): HTMLTableRowElement | undefined {
  return queryAll<HTMLTableRowElement>('tr').find((item) =>
    Boolean(item.querySelector(`button[aria-label="查看 ${name} 详情"]`)),
  );
}

async function menu(trigger: string, label: string) {
  await click(trigger);
  const item = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === label,
  );
  if (!item) throw new Error(`找不到菜单项：${label}`);
  userClick(item);
  await settle();
}

async function openDrawer(name: string) {
  await menu(`${name} 更多操作`, '编辑');
  await vi.waitFor(() => expect(hasText('编辑人员')).toBe(true));
  // 四张卡都依赖配置 / 配额回读，等读完再操作。
  await vi.waitFor(() => {
    expect(cardSubtitle('模型授权')).not.toBe('读取中…');
    expect(cardSubtitle('工作区容量配额')).not.toBe('读取中…');
  });
}

async function openCard(title: string, dialogTitle: string) {
  userClick(card(title));
  await vi.waitFor(() => expect(hasTitle(dialogTitle)).toBe(true));
  await settle();
}

async function choose(trigger: HTMLElement, value: string) {
  userClick(trigger);
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

async function type(el: HTMLInputElement, value: string) {
  typeInto(el, value);
  await settle(0);
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('HumansSection 保存后实际生效', { timeout: 20_000 }, () => {
  it('访问与权限：PUT 发出后配置与列表重新读取，卡片、表格和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    expect(row('alice')?.textContent).toContain('团队成员');
    await openDrawer('alice');
    expect(cardSubtitle('访问与权限')).toBe('L2 · 团队 1 · Worker 0');

    await openCard('访问与权限', '访问与权限 · alice');
    await choose(must('#human-access-level'), '1');
    await choose(must('#human-access-teams'), 'team-b');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: '/api/agentteams/humans/alice',
          body: {
            permissionLevel: 1,
            accessibleTeams: ['team-a', 'team-b'],
            accessibleWorkers: [],
          },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(hasTitle('访问与权限 · alice')).toBe(false);
      expect(cardSubtitle('访问与权限')).toBe('L1 · 团队 2 · Worker 0');
      expect(row('alice')?.textContent).toContain('管理员');
    });
    // 没改的字段原样保留。
    expect(stored(server, 'alice').modelAccess).toBeTruthy();

    await openCard('访问与权限', '访问与权限 · alice');
    expect(
      must('#human-access-level [data-slot="select-value"]').textContent,
    ).toContain('1 - 管理员');
    expect(query('button[aria-label="移除 team-b"]')).not.toBeNull();
    expect(button('保存').disabled).toBe(true);
  });

  it('配额：PUT 发出后配额重新读取，卡片副标题和再次打开的表单都是新值；清除配额 → 无限制', async () => {
    const server = createServer();
    await render(server);
    await openDrawer('alice');
    const used = formatQuotaValue(12_000_000);
    expect(cardSubtitle('工作区容量配额')).toBe(
      `已用 ${used} / 上限 ${formatQuotaValue(1_000_000_000)}`,
    );

    await openCard('工作区容量配额', '编辑配额 · alice');
    expect(must<HTMLInputElement>('#human-quota-value').value).toBe('1');
    await type(must<HTMLInputElement>('#human-quota-value'), '5');
    await type(must<HTMLInputElement>('#human-quota-files'), '200');
    await click('保存');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'PUT',
          path: '/api/agentteams/humans/alice/quota',
          body: { quotaBytes: 5_000_000_000, quotaFiles: 200 },
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(hasTitle('编辑配额 · alice')).toBe(false);
      expect(cardSubtitle('工作区容量配额')).toBe(
        `已用 ${used} / 上限 ${formatQuotaValue(5_000_000_000)}`,
      );
    });

    await openCard('工作区容量配额', '编辑配额 · alice');
    expect(must<HTMLInputElement>('#human-quota-value').value).toBe('5');
    expect(must<HTMLInputElement>('#human-quota-files').value).toBe('200');
    await click('清除配额');

    await vi.waitFor(() =>
      expect(writes(server).at(-1)).toEqual({
        method: 'PUT',
        path: '/api/agentteams/humans/alice/quota',
        body: { quotaBytes: null, quotaFiles: null },
      }),
    );
    await vi.waitFor(() =>
      expect(cardSubtitle('工作区容量配额')).toBe(`无限制 · 已用 ${used}`),
    );
    await openCard('工作区容量配额', '编辑配额 · alice');
    expect(must<HTMLInputElement>('#human-quota-value').value).toBe('');
  });

  it('配额：非法输入只给行内提示，不发请求', async () => {
    const server = createServer();
    await render(server);
    await openDrawer('alice');
    await openCard('工作区容量配额', '编辑配额 · alice');
    await type(must<HTMLInputElement>('#human-quota-value'), '-1');
    await click('保存');

    expect(must('[role="alert"]').textContent?.trim()).toBe(
      '请输入有效配额（容量与文件数须 ≥ 0，文件数为整数）',
    );
    expect(writes(server)).toEqual([]);
    expect(hasTitle('编辑配额 · alice')).toBe(true);
  });

  it('模型授权：读-改-写只替换 modelAccess，保存后卡片和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer('alice');
    expect(cardSubtitle('模型授权')).toBe('1 个作用域');

    await openCard('模型授权', '模型授权 · alice');
    expect(button('保存').disabled).toBe(true);
    await type(must<HTMLInputElement>('input[aria-label="model 1"]'), 'gpt-6');
    const addPair = () =>
      queryAll<HTMLButtonElement>('button').filter(
        (el) => el.textContent?.trim() === '添加 (provider, model)',
      );
    const before = addPair().length;
    await click('添加作用域');
    // 新作用域的第一个「添加」按钮属于它的主模型区。
    userClick(addPair()[before] as HTMLButtonElement);
    await settle();
    const providers = queryAll<HTMLInputElement>(
      'input[aria-label="provider 1"]',
    );
    const models = queryAll<HTMLInputElement>('input[aria-label="model 1"]');
    expect(providers).toHaveLength(2);
    await type(providers[1] as HTMLInputElement, 'openai');
    await type(models[1] as HTMLInputElement, 'gpt-4.1');
    await click('保存');

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    const [write] = writes(server);
    expect(write?.method).toBe('PUT');
    expect(write?.path).toBe('/api/agentteams/humans/alice');
    const sent = write?.body as Json;
    expect(sent.modelAccess).toEqual({
      scopes: [
        { main: { entries: [{ provider: 'higress', model: 'gpt-6' }] } },
        { main: { entries: [{ provider: 'openai', model: 'gpt-4.1' }] } },
      ],
    });
    // 读-改-写：其余字段按回读原样带回。
    expect(sent.accessibleTeams).toEqual(['team-a']);
    expect(sent.workspaceAccess).toEqual(
      stored(server, 'alice').workspaceAccess,
    );
    await vi.waitFor(() => {
      expect(hasTitle('模型授权 · alice')).toBe(false);
      expect(cardSubtitle('模型授权')).toBe('2 个作用域');
    });

    await openCard('模型授权', '模型授权 · alice');
    expect(
      queryAll<HTMLInputElement>('input[aria-label="model 1"]').map(
        (el) => el.value,
      ),
    ).toEqual(['gpt-6', 'gpt-4.1']);
    expect(
      queryAll<HTMLInputElement>('input[aria-label="provider 1"]').map(
        (el) => el.value,
      ),
    ).toEqual(['higress', 'openai']);
    expect(button('保存').disabled).toBe(true);
  });

  it('工作区访问：保存后回读验证通过 → 关闭，卡片和再次打开的弹窗都是新值', async () => {
    const server = createServer();
    await render(server);
    await openDrawer('alice');
    expect(cardSubtitle('工作区访问')).toBe('授予 1 条 · 限制 0 条');

    await openCard('工作区访问', '工作区访问 · alice');
    await click('添加限制规则');
    const teamTriggers = queryAll('[role="combobox"][aria-label="团队"]');
    expect(teamTriggers).toHaveLength(2);
    await choose(teamTriggers[1] as HTMLElement, 'team-a');
    const pathInputs = queryAll<HTMLInputElement>(
      'input[aria-label="添加路径"]',
    );
    await type(pathInputs[1] as HTMLInputElement, 'files/private/**');
    const addButtons = queryAll<HTMLButtonElement>('button').filter(
      (el) => el.textContent?.trim() === '添加',
    );
    userClick(addButtons[1] as HTMLButtonElement);
    await settle();
    await click('保存');

    await vi.waitFor(() => expect(writes(server)).toHaveLength(1));
    const [write] = writes(server);
    expect(write?.method).toBe('PUT');
    expect(write?.path).toBe('/api/agentteams/humans/alice');
    expect((write?.body as Json | undefined)?.workspaceAccess).toEqual({
      grants: [{ team: 'team-b', paths: ['files/shared/**'], mode: 'read' }],
      restrictions: [
        { team: 'team-a', paths: ['files/private/**'], mode: 'none' },
      ],
    });
    expect((write?.body as Json | undefined)?.modelAccess).toEqual(
      stored(server, 'alice').modelAccess,
    );
    await vi.waitFor(() => {
      expect(hasTitle('工作区访问 · alice')).toBe(false);
      expect(cardSubtitle('工作区访问')).toBe('授予 1 条 · 限制 1 条');
    });

    await openCard('工作区访问', '工作区访问 · alice');
    expect(hasText('files/private/**')).toBe(true);
    expect(button('保存').disabled).toBe(true);
  });

  it('创建用户：POST 发出后列表重新读取，新行出现，表单复位', async () => {
    const server = createServer();
    await render(server);
    expect(row('bob')).toBeUndefined();

    await click('创建用户');
    await type(must<HTMLInputElement>('#human-create-name'), 'bob');
    await type(must<HTMLInputElement>('#human-create-display-name'), 'Bob');
    await click('创建');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'POST',
          path: '/api/agentteams/humans',
          body: expect.objectContaining({
            name: 'bob',
            displayName: 'Bob',
            permissionLevel: 2,
          }),
        },
      ]),
    );
    await vi.waitFor(() => expect(row('bob')).toBeTruthy());
    expect(must('h1').textContent?.trim()).toBe('用户 · 2');

    await click('创建用户');
    expect(must<HTMLInputElement>('#human-create-name').value).toBe('');
    expect(must<HTMLInputElement>('#human-create-display-name').value).toBe('');
  });

  it('列表删除：确认后 DELETE 发出，列表重新读取，行消失', async () => {
    const server = createServer();
    await render(server);
    await menu('alice 更多操作', '删除');
    expect(writes(server)).toEqual([]);
    await click('删除');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'DELETE',
          path: '/api/agentteams/humans/alice',
          body: undefined,
        },
      ]),
    );
    await vi.waitFor(() => expect(row('alice')).toBeUndefined());
    expect(hasText('暂无用户')).toBe(true);
  });

  it('抽屉删除：输入名称确认后 DELETE 发出，抽屉关闭，行消失', async () => {
    const server = createServer();
    await render(server);
    await openDrawer('alice');
    await click('删除人员');
    expect(button('删除').disabled).toBe(true);
    await type(must<HTMLInputElement>('#human-delete-confirm'), 'alice');
    await click('删除');

    await vi.waitFor(() =>
      expect(writes(server)).toEqual([
        {
          method: 'DELETE',
          path: '/api/agentteams/humans/alice',
          body: undefined,
        },
      ]),
    );
    await vi.waitFor(() => {
      expect(hasText('编辑人员')).toBe(false);
      expect(row('alice')).toBeUndefined();
    });
  });
});

describe('HumansSection 只读 / 非管理员门控', { timeout: 20_000 }, () => {
  it('会话级别 < 3：不请求人员列表（useHumans 不启用），页面显示空态', async () => {
    const server = createServer();
    await render(server, 2);

    expect(
      server.calls.some((call) => call.path === '/api/agentteams/humans'),
    ).toBe(false);
    expect(query('table')).toBeNull();
    expect(hasText('暂无用户')).toBe(true);
    expect(must('h1').textContent?.trim()).toBe('用户');
    // 原版没有按级别隐藏创建入口，保持不改。
    expect(findButton('创建用户')).toBeTruthy();
    expect(writes(server)).toEqual([]);
  });
  it('抽屉 userLevel < 3：只读提示，访问 / 模型 / 工作区三卡与删除禁用，点了不开弹窗', async () => {
    const server = createServer();
    await renderDrawer(server, 2);

    expect(
      queryAll('[role="status"]').some((el) =>
        el.textContent?.includes(
          '只读（403）：配置人员需要 L1 管理员（Controller 管理员 token）。',
        ),
      ),
    ).toBe(true);
    for (const title of ['访问与权限', '模型授权', '工作区访问']) {
      expect(card(title).disabled).toBe(true);
      card(title).click();
    }
    expect(button('删除人员').disabled).toBe(true);
    button('删除人员').click();
    await settle();
    expect(query('[role="dialog"] h2:not(:has(span))')).toBeNull();
    expect(hasTitle('访问与权限 · alice')).toBe(false);
    expect(hasTitle('模型授权 · alice')).toBe(false);
    expect(hasTitle('工作区访问 · alice')).toBe(false);
    expect(writes(server)).toEqual([]);
  });

  it('抽屉 userLevel < 3：配额卡仍可点开（原版如此），弹窗只读——输入与保存 / 清除都禁用，不发请求', async () => {
    const server = createServer();
    await renderDrawer(server, 2);

    expect(card('工作区容量配额').disabled).toBe(false);
    await openCard('工作区容量配额', '编辑配额 · alice');
    expect(
      queryAll('[role="status"]').some((el) =>
        el.textContent?.includes(
          '只读（403）：需要 L1 管理员权限才能修改配额。',
        ),
      ),
    ).toBe(true);
    expect(must<HTMLInputElement>('#human-quota-value').disabled).toBe(true);
    expect(must<HTMLInputElement>('#human-quota-files').disabled).toBe(true);
    expect(
      must<HTMLButtonElement>('[role="combobox"][aria-label="配额单位"]')
        .disabled,
    ).toBe(true);
    expect(button('保存').disabled).toBe(true);
    expect(button('清除配额').disabled).toBe(true);
    button('保存').click();
    button('清除配额').click();
    await settle();
    expect(writes(server)).toEqual([]);
    expect(button('取消').disabled).toBe(false);
  });

  it('模型授权弹窗 canManage=false：只读提示，输入 / 添加 / 保存禁用，不发请求', async () => {
    const server = createServer();
    stubFetch(server);
    await mountWithQuery({
      components: { HumanModelAccessDialog },
      setup: () => ({ record: stored(server, 'alice') }),
      template: `
        <HumanModelAccessDialog
          open
          human-name="alice"
          :record="record"
          :can-manage="false"
        />
      `,
    });

    expect(
      queryAll('[role="status"]').some((el) =>
        el.textContent?.includes(
          '只读（403）：需要 L1 管理员权限才能修改模型授权。',
        ),
      ),
    ).toBe(true);
    expect(
      must<HTMLInputElement>('input[aria-label="provider 1"]').disabled,
    ).toBe(true);
    expect(must<HTMLInputElement>('input[aria-label="model 1"]').disabled).toBe(
      true,
    );
    expect(button('添加作用域').disabled).toBe(true);
    expect(button('保存').disabled).toBe(true);
    button('保存').click();
    await settle();
    expect(writes(server)).toEqual([]);
  });

  it('工作区访问弹窗 canManage=false：只读提示，规则控件 / 添加 / 保存禁用，不发请求', async () => {
    const server = createServer();
    stubFetch(server);
    await mountWithQuery({
      components: { HumanWorkspaceAccessDialog },
      setup: () => ({ record: stored(server, 'alice') }),
      template: `
        <HumanWorkspaceAccessDialog
          open
          human-name="alice"
          :record="record"
          :team-names="['team-a', 'team-b']"
          :default-teams="['team-a']"
          :can-manage="false"
        />
      `,
    });

    expect(
      queryAll('[role="status"]').some((el) =>
        el.textContent?.includes(
          '只读（403）：需要 L1 管理员权限才能修改工作区访问。',
        ),
      ),
    ).toBe(true);
    expect(
      must<HTMLInputElement>('input[aria-label="添加路径"]').disabled,
    ).toBe(true);
    expect(button('浏览目录').disabled).toBe(true);
    expect(button('删除规则').disabled).toBe(true);
    expect(button('移除路径 files/shared/**').disabled).toBe(true);
    expect(button('添加授予规则').disabled).toBe(true);
    expect(button('添加限制规则').disabled).toBe(true);
    expect(button('保存').disabled).toBe(true);
    button('保存').click();
    await settle();
    expect(writes(server)).toEqual([]);
  });
});
