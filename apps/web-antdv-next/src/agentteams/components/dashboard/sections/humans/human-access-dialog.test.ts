import type { HumanResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import HumanAccessDialog from './human-access-dialog.vue';

const mocks = vi.hoisted(() => ({ mutateAsync: vi.fn() }));

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  return {
    useUpdateHuman: () => ({
      mutateAsync: mocks.mutateAsync,
      isPending: ref(false),
    }),
  };
});

// 原版把 Dialog / Select 替换成原生元素再断言；这里用真实封装：
// 候选项要先点开触发器才渲染。

const baseHuman: HumanResponse = {
  name: 'alice',
  phase: 'Active',
  displayName: 'Alice',
  matrixUserID: '@alice:node1',
  initialPassword: '',
  rooms: [],
  message: '',
  permissionLevel: 2,
  accessibleTeams: ['team-a'],
  accessibleWorkers: [],
};

function renderDialog(props?: {
  canManage?: boolean;
  human?: HumanResponse;
  onRetryTeams?: () => void;
  teamNames?: string[];
  teamsError?: boolean;
  teamsLoading?: boolean;
  workerNames?: string[];
}) {
  const onSaved = vi.fn();
  const onOpenChange = vi.fn();
  mountHost({
    components: { HumanAccessDialog },
    setup: () => ({
      canManage: props?.canManage ?? true,
      human: props?.human ?? baseHuman,
      onOpenChange,
      onRetryTeams: props?.onRetryTeams,
      onSaved,
      teamNames: props?.teamNames ?? ['team-a', 'team-b'],
      teamsError: props?.teamsError,
      teamsLoading: props?.teamsLoading,
      workerNames: props?.workerNames ?? ['w-a'],
    }),
    template: `
      <HumanAccessDialog
        open
        :human="human"
        :record="null"
        :team-names="teamNames"
        :worker-names="workerNames"
        :teams-loading="teamsLoading"
        :teams-error="teamsError"
        :on-retry-teams="onRetryTeams"
        :can-manage="canManage"
        @update:open="onOpenChange"
        @saved="onSaved"
      />
    `,
  });
  return { onSaved, onOpenChange };
}

const TEAMS = '#human-access-teams';
const LEVEL = '#human-access-level';

/** 点开下拉读候选，再按 Esc 收起。 */
async function optionsOf(trigger: string): Promise<string[]> {
  userClick(must(trigger));
  await settle();
  const options = queryAll('[role="option"]');
  const values = options.map((option) => option.dataset.value ?? '');
  if (options[0]) keydown(options[0], 'Escape');
  await settle();
  return values;
}

async function choose(trigger: string, value: string) {
  userClick(must(trigger));
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

function button(name: string): HTMLButtonElement {
  const found =
    query<HTMLButtonElement>(`button[aria-label="${name}"]`) ??
    queryAll<HTMLButtonElement>('button').find(
      (item) => item.textContent?.trim() === name,
    );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('HumanAccessDialog 可访问团队候选选择器', () => {
  it('候选来自团队列表；无逗号手输入口', async () => {
    renderDialog();
    await settle(0);
    expect(await optionsOf(TEAMS)).toEqual(['team-b']);
    expect(query('button[aria-label="移除 team-a"]')).not.toBeNull();
    expect(
      queryAll('label').some((el) => el.textContent?.includes('逗号分隔')),
    ).toBe(false);
  });

  it('选择 → chip；保存请求体仍是 accessibleTeams', async () => {
    mocks.mutateAsync.mockResolvedValue(undefined);
    const { onSaved } = renderDialog();
    await settle(0);

    await choose(TEAMS, 'team-b');
    expect(query('button[aria-label="移除 team-b"]')).not.toBeNull();

    userClick(button('保存'));

    await vi.waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        name: 'alice',
        data: {
          permissionLevel: 2,
          accessibleTeams: ['team-a', 'team-b'],
          accessibleWorkers: [],
        },
      }),
    );
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  });

  it('去重：已选项不再进候选，chip 不会重复', async () => {
    renderDialog();
    await settle(0);
    // team-a 已选 → 候选中只有 team-b。
    expect(await optionsOf(TEAMS)).toEqual(['team-b']);
    await choose(TEAMS, 'team-b');
    expect(queryAll('button[aria-label="移除 team-a"]')).toHaveLength(1);
    expect(queryAll('button[aria-label="移除 team-b"]')).toHaveLength(1);
    expect(hasText('已选全部可访问团队')).toBe(true);
  });

  it('悬空团队保留可见警告，移除后才可保存（请求发 []）', async () => {
    mocks.mutateAsync.mockResolvedValue(undefined);
    renderDialog({
      human: { ...baseHuman, accessibleTeams: ['ghost-team'] },
      teamNames: ['team-a'],
    });
    await settle(0);

    expect(must('[role="alert"]').textContent).toMatch(
      /以下团队不存在或不可用/,
    );
    expect(must('[role="alert"]').textContent).toContain('ghost-team');
    expect(button('保存').disabled).toBe(true);

    userClick(button('移除不可用团队'));
    await settle();
    expect(document.body.textContent).not.toMatch(/以下团队不存在或不可用/);

    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    await vi.waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        name: 'alice',
        data: {
          permissionLevel: 2,
          accessibleTeams: [],
          accessibleWorkers: [],
        },
      }),
    );
  });

  it('团队加载失败 → 降级提示 + 重试；已有值不清空、不误判悬空', async () => {
    mocks.mutateAsync.mockResolvedValue(undefined);
    const onRetryTeams = vi.fn();
    renderDialog({ teamNames: [], teamsError: true, onRetryTeams });
    await settle(0);

    expect(must('[role="alert"]').textContent).toMatch(/团队列表加载失败/);
    expect(query('button[aria-label="移除 team-a"]')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/以下团队不存在或不可用/);

    const retry = queryAll('button').find((item) =>
      item.textContent?.includes('重试加载团队'),
    );
    if (!retry) throw new Error('找不到重试按钮');
    userClick(retry);
    expect(onRetryTeams).toHaveBeenCalledTimes(1);

    // 加载失败不阻断保存：改权限档位即可保存，accessibleTeams 原样保留。
    await choose(LEVEL, '3');
    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    await vi.waitFor(() =>
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        name: 'alice',
        data: {
          permissionLevel: 3,
          accessibleTeams: ['team-a'],
          accessibleWorkers: [],
        },
      }),
    );
  });

  it('403 只读：保存禁用且给出提示', async () => {
    renderDialog({ canManage: false });
    await settle(0);
    expect(must('[role="status"]').textContent).toMatch(/只读（403）/);
    expect(button('保存').disabled).toBe(true);
  });
});
