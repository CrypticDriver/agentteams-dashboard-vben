import type { HumanConfigRecord, HumanResponse } from '@/lib/agentteams-api';

import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import {
  cleanup,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HumanDetailDialog from './human-detail-dialog.vue';
import HumanDrawer from './human-drawer.vue';
import HumanTable from './human-table.vue';

// 模型授权弹窗的候选目录走 use-model-selection（会发请求）；这里只验证
// 抽屉的入口与门禁，候选给空即可。
vi.mock('@/hooks/use-model-selection', async () => {
  const { ref: vueRef } = await import('vue');
  return {
    useModelSelection: () => ({
      options: vueRef([]),
      providers: vueRef([]),
      aiRoutes: vueRef([]),
      isLoading: vueRef(false),
      sessionIssue: vueRef(null),
    }),
  };
});

const summary: HumanResponse = {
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
};

const config: HumanConfigRecord = {
  ...summary,
  modelAccess: {
    scopes: [
      {
        role: '',
        main: { entries: [{ provider: 'higress', model: 'gpt-5' }] },
      },
    ],
  },
  workspaceAccess: {
    grants: [{ team: 'team-b', paths: ['files/shared/**'], mode: 'read' }],
  },
};

const wrappers: Array<{ unmount: () => void }> = [];

function renderUi(host: Component) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
}

function unmountAll() {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
}

function renderHarness(options?: {
  preset?: HumanResponse | null;
  userLevel?: number;
}) {
  renderUi({
    components: { HumanDetailDialog, HumanDrawer, HumanTable },
    setup: () => {
      const detail = ref<HumanResponse | null>(null);
      const editing = ref<HumanResponse | null>(options?.preset ?? null);
      return {
        detail,
        editing,
        humans: [summary],
        teams: [
          { name: 'team-a', humanMembers: ['alice'] },
          { name: 'team-b' },
        ],
        userLevel: options?.userLevel ?? 3,
        workers: [{ name: 'worker-a' }],
      };
    },
    template: `
      <HumanTable
        :humans="humans"
        @view="(human) => (detail = human)"
        @edit="(human) => (editing = human)"
      />
      <HumanDetailDialog
        :human="detail"
        @update:open="(open) => !open && (detail = null)"
      />
      <HumanDrawer
        :human="editing"
        :teams="teams"
        :workers="workers"
        :user-level="userLevel"
        @update:open="(open) => !open && (editing = null)"
      />
    `,
  });
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function hasTextMatching(pattern: RegExp): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && pattern.test(el.textContent ?? ''),
  );
}

/** 标题由图标 + 文字组成，按整段文字匹配。 */
function hasTitle(text: string): boolean {
  return queryAll('h2').some((el) => el.textContent?.trim() === text);
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function findButton(name: RegExp | string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find((el) => {
    const label = el.getAttribute('aria-label') ?? el.textContent?.trim() ?? '';
    return typeof name === 'string' ? label === name : name.test(label);
  });
}

function button(name: RegExp | string): HTMLButtonElement {
  const found = findButton(name);
  if (!found) throw new Error(`找不到按钮：${String(name)}`);
  return found;
}

async function openMenuItem(trigger: string, label: string) {
  userClick(button(trigger));
  await settle();
  const item = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === label,
  );
  if (!item) throw new Error(`找不到菜单项：${label}`);
  return item;
}

beforeEach(() => {
  vi.spyOn(agentteamsApi, 'getHumanConfig').mockResolvedValue(config);
  vi.spyOn(agentteamsApi, 'getHumanQuota').mockResolvedValue({
    usedBytes: 12_000_000,
    quotaBytes: 1_000_000_000,
  });
  vi.spyOn(agentteamsApi, 'listModelAccessTables').mockResolvedValue({
    supported: true,
    tables: ['shared-grants'],
  });
});

afterEach(() => {
  unmountAll();
  vi.restoreAllMocks();
});

describe('HumanDrawer', () => {
  it('keeps details visible and editing in the menu and drops the edit action from the detail dialog', async () => {
    renderUi({
      components: { HumanTable },
      setup: () => ({ humans: [summary] }),
      template: `<HumanTable :humans="humans" />`,
    });
    await settle(0);
    expect(findButton('查看 alice 详情')).toBeTruthy();
    expect(await openMenuItem('alice 更多操作', '编辑')).toBeTruthy();
    unmountAll();

    vi.spyOn(agentteamsApi, 'getHuman').mockResolvedValue(summary);
    renderUi({
      components: { HumanDetailDialog },
      setup: () => ({ human: summary }),
      template: `<HumanDetailDialog :human="human" />`,
    });
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(true));
    await vi.waitFor(() => expect(findButton('编辑')).toBeUndefined());
  });

  it('opens the read-only detail dialog from the detail action and the drawer from edit', async () => {
    vi.spyOn(agentteamsApi, 'getHuman').mockResolvedValue(summary);
    renderHarness();
    await settle(0);

    userClick(button('查看 alice 详情'));
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(true));
    expect(hasText('访问与权限')).toBe(false);
    expect(findButton('编辑')).toBeUndefined();

    userClick(button('Close'));
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(false));

    userClick(await openMenuItem('alice 更多操作', '编辑'));
    await vi.waitFor(() => expect(hasText('编辑人员')).toBe(true));
    expect(hasText('访问与权限')).toBe(true);
    expect(hasText('工作区容量配额')).toBe(true);
    expect(hasText('模型授权')).toBe(true);
    expect(hasText('工作区访问')).toBe(true);
    // 详情弹窗不再同时出现。
    expect(hasTitle('Human 详情 - alice')).toBe(false);
  });

  it('opens one dialog per card', async () => {
    renderHarness({ preset: summary });
    await vi.waitFor(() => expect(hasText('访问与权限')).toBe(true));

    userClick(button(/访问与权限/));
    await vi.waitFor(() => expect(hasTitle('访问与权限 · alice')).toBe(true));
    userClick(button('取消'));
    await vi.waitFor(() => expect(hasTitle('访问与权限 · alice')).toBe(false));

    userClick(button(/工作区容量配额/));
    await vi.waitFor(() => expect(hasTitle('编辑配额 · alice')).toBe(true));
    userClick(button('取消'));
    await vi.waitFor(() => expect(hasTitle('编辑配额 · alice')).toBe(false));

    userClick(button(/模型授权/));
    await vi.waitFor(() => expect(hasTitle('模型授权 · alice')).toBe(true));
    userClick(button('取消'));
    await vi.waitFor(() => expect(hasTitle('模型授权 · alice')).toBe(false));

    userClick(button(/工作区访问/));
    await vi.waitFor(() => expect(hasTitle('工作区访问 · alice')).toBe(true));
  });

  it('shows the 403 read-only hint and requires the exact name before deleting', async () => {
    renderHarness({ userLevel: 2, preset: summary });
    await settle(0);
    expect(hasTextMatching(/只读（403）/)).toBe(true);
    expect(button('删除人员').disabled).toBe(true);
    unmountAll();

    renderHarness({ userLevel: 3, preset: summary });
    await settle(0);
    userClick(button('删除人员'));
    const confirm = await vi.waitFor(() => button('删除'));
    expect(confirm.disabled).toBe(true);

    const label = queryAll('label').find(
      (el) => el.textContent?.trim() === '输入 alice 以确认删除',
    );
    expect(label).toBeTruthy();
    const field = must<HTMLInputElement>(`#${label?.getAttribute('for')}`);
    typeInto(field, 'alice');
    await settle(0);
    expect(button('删除').disabled).toBe(false);
  });
});
