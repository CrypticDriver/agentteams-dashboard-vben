import type { HumanConfigRecord, HumanResponse } from '@/lib/agentteams-api';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HumansSection from './humans-section.vue';

const human: HumanResponse = {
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
  ...human,
  workspaceAccess: {
    grants: [{ team: 'team-b', paths: ['files/shared/**'], mode: 'read' }],
  },
};

vi.mock('@/hooks/use-agentteams-humans', async () => {
  const { ref } = await import('vue');
  return {
    useHumans: () => ({
      data: ref([
        {
          name: 'admin',
          displayName: 'System Admin',
          phase: 'Active',
          permissionLevel: 1,
          matrixUserID: '@admin:test',
          rooms: [],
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
        },
      ]),
      isLoading: ref(false),
      isError: ref(false),
      refetch: () => {},
      isRefetching: ref(false),
    }),
  };
});

vi.mock('@/hooks/use-agentteams-teams', async () => {
  const { ref } = await import('vue');
  return {
    useTeams: () => ({
      data: ref([]),
      isLoading: ref(false),
      isError: ref(false),
      error: ref(null),
      refetch: () => {},
    }),
  };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref([]) }) };
});

const wrappers: Array<{ unmount: () => void }> = [];

function renderSection() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  wrappers.push(
    mount(HumansSection, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

/** 标题由图标 + 文字组成，按整段文字匹配。 */
function hasTitle(text: string): boolean {
  return queryAll('h2').some((el) => el.textContent?.trim() === text);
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

function row(name: string): HTMLElement {
  const cell = queryAll('tr *').find(
    (el) => el.children.length === 0 && el.textContent?.trim() === name,
  );
  const found = cell?.closest('tr');
  if (!found) throw new Error(`找不到行：${name}`);
  return found;
}

async function openEditFromMenu() {
  userClick(button('alice 更多操作'));
  await settle();
  const item = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === '编辑',
  );
  if (!item) throw new Error('找不到菜单项：编辑');
  userClick(item);
  await settle();
}

beforeEach(() => {
  useAgentTeamsStore.setState({ userLevel: 3, isConnected: true });
  vi.spyOn(agentteamsApi, 'getHuman').mockResolvedValue(human);
  vi.spyOn(agentteamsApi, 'getHumanConfig').mockResolvedValue(config);
  vi.spyOn(agentteamsApi, 'getHumanQuota').mockResolvedValue({
    usedBytes: 1000,
    quotaBytes: 10_000,
  });
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
});

it('hides the built-in admin from the managed user list', async () => {
  renderSection();
  await settle(0);
  expect(hasText('System Admin')).toBe(false);
  expect(hasText('Alice')).toBe(true);
});

describe('HumansSection 详情 / 编辑入口', () => {
  it('列表点行 → 只读详情弹窗，且弹窗内没有编辑按钮', async () => {
    renderSection();
    await settle(0);
    expect(query('table')).not.toBeNull();
    expect(
      queryAll('[role="tab"]').some((el) => el.textContent?.trim() === '卡片'),
    ).toBe(false);
    userClick(row('alice'));

    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(true));
    // 编辑抽屉没被一起打开。
    expect(hasText('访问与权限')).toBe(false);
    expect(findButton('编辑')).toBeUndefined();
  });

  it('列表「详情」按钮 → 只读详情弹窗', async () => {
    renderSection();
    await settle(0);
    userClick(button('查看 alice 详情'));
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(true));
  });

  it('列表「更多 → 编辑」 → 右侧编辑抽屉（标题 编辑人员 + 四卡）', async () => {
    renderSection();
    await settle(0);
    await openEditFromMenu();

    await vi.waitFor(() => expect(hasText('编辑人员')).toBe(true));
    expect(hasText('访问与权限')).toBe(true);
    expect(hasText('工作区容量配额')).toBe(true);
    expect(hasText('模型授权')).toBe(true);
    expect(hasText('工作区访问')).toBe(true);
    expect(hasTitle('Human 详情 - alice')).toBe(false);
  });

  it('表格行点击 → 只读详情弹窗；表格编辑按钮 → 编辑抽屉', async () => {
    renderSection();
    await settle(0);
    expect(must('table')).toBeTruthy();

    userClick(row('alice'));
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(true));
    expect(hasText('访问与权限')).toBe(false);

    userClick(button('Close'));
    await vi.waitFor(() => expect(hasTitle('Human 详情 - alice')).toBe(false));

    await openEditFromMenu();
    await vi.waitFor(() => expect(hasText('编辑人员')).toBe(true));
    expect(hasText('访问与权限')).toBe(true);
  });
});
