import type { HumanResponse } from '@/lib/agentteams-api';

import type { HumanEditDraft } from './human-edit-dialog';
import type { TeamCandidateSource } from './team-access-field';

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

import { buildHumanUpdatePayload } from './human-edit-dialog';
import HumanEditDialog from './human-edit-dialog.vue';

// 原版把 Dialog / Select 替换成原生元素再断言；这里用真实封装：
// 候选项要先点开触发器才渲染。下拉的 DOM 顺序：权限等级 / 可访问团队 /
// 可访问 Workers（后两个没有候选时不渲染触发器）。

const baseHuman: HumanResponse = {
  name: 'alice',
  phase: 'Active',
  displayName: 'Alice',
  matrixUserID: '@alice:node1',
  initialPassword: '',
  rooms: [],
  message: '',
  permissionLevel: 2,
  accessibleTeams: ['biz-team'],
  accessibleWorkers: ['w1'],
};

const draft = (overrides: Partial<HumanEditDraft> = {}): HumanEditDraft => ({
  displayName: baseHuman.displayName,
  email: '',
  permissionLevel: 2,
  accessibleTeams: 'biz-team',
  accessibleWorkers: 'w1',
  note: '',
  ...overrides,
});

function renderDialog(props?: {
  human?: HumanResponse | null;
  isPending?: boolean;
  teams?: string[];
  teamSource?: TeamCandidateSource;
  workers?: string[];
}) {
  const onSubmit = vi.fn((_payload?: unknown) => {});
  mountHost({
    components: { HumanEditDialog },
    setup: () => ({
      human: props?.human ?? baseHuman,
      isPending: props?.isPending ?? false,
      onSubmit,
      teams: props?.teams ?? ['biz-team'],
      teamSource: props?.teamSource,
      workers: props?.workers ?? ['w1'],
    }),
    template: `
      <HumanEditDialog
        :human="human"
        :teams="teams"
        :workers="workers"
        :team-source="teamSource"
        :is-pending="isPending"
        @submit="onSubmit"
      />
    `,
  });
  return { onSubmit };
}

function triggers(): HTMLElement[] {
  return queryAll('[role="dialog"] [role="combobox"]');
}

function levelTrigger(): HTMLElement {
  const found = triggers()[0];
  if (!found) throw new Error('找不到权限等级下拉');
  return found;
}

async function open(trigger: HTMLElement): Promise<HTMLElement[]> {
  userClick(trigger);
  await settle();
  return queryAll('[role="option"]');
}

async function close(options: HTMLElement[]) {
  if (options[0]) keydown(options[0], 'Escape');
  await settle();
}

async function choose(trigger: HTMLElement, value: string) {
  await open(trigger);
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

describe('buildHumanUpdatePayload (merge-patch diff, #1209 semantics)', () => {
  it('unchanged draft → empty payload (nothing sent, nothing clobbered)', () => {
    expect(buildHumanUpdatePayload(baseHuman, draft())).toEqual({});
  });

  it('changed level → only the level key', () => {
    expect(
      buildHumanUpdatePayload(baseHuman, draft({ permissionLevel: 3 })),
    ).toEqual({
      permissionLevel: 3,
    });
  });

  it('cleared teams → explicit empty list (present = clear, not unchanged)', () => {
    expect(
      buildHumanUpdatePayload(baseHuman, draft({ accessibleTeams: '' })),
    ).toEqual({
      accessibleTeams: [],
    });
  });

  it('whitespace/separator differences are not changes (parsed comparison)', () => {
    expect(
      buildHumanUpdatePayload(
        baseHuman,
        draft({ accessibleTeams: ' biz-team ,  ' }),
      ),
    ).toEqual({});
  });

  it('missing level defaults to 2 (团队成员) — draft 2 → no diff', () => {
    const { permissionLevel: _drop, ...rest } = baseHuman;
    const noLevel = rest as HumanResponse;
    expect(
      buildHumanUpdatePayload(noLevel, draft({ permissionLevel: 2 })),
    ).toEqual({});
  });

  it('missing level defaults to 2 — draft 1 (管理员) → explicit change', () => {
    const { permissionLevel: _drop, ...rest } = baseHuman;
    const noLevel = rest as HumanResponse;
    expect(
      buildHumanUpdatePayload(noLevel, draft({ permissionLevel: 1 })),
    ).toEqual({
      permissionLevel: 1,
    });
  });
});

describe('HumanEditDialog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('missing team → red warning and save blocked (pre-flight for the server 400)', async () => {
    renderDialog({
      human: { ...baseHuman, accessibleTeams: ['ghost-team'] },
      teams: ['biz-team'],
    });
    await settle(0);
    const warning = queryAll('p').find((el) =>
      el.textContent?.includes('以下团队不存在'),
    );
    expect(warning?.textContent).toContain('ghost-team');
    expect(button('保存').disabled).toBe(true);
  });

  it('missing worker → red warning and save blocked', async () => {
    renderDialog({
      human: { ...baseHuman, accessibleWorkers: ['ghost-w'] },
      workers: ['w1'],
    });
    await settle(0);
    const warning = queryAll('p').find((el) =>
      el.textContent?.includes('以下 Workers 不存在'),
    );
    expect(warning?.textContent).toContain('ghost-w');
    expect(button('保存').disabled).toBe(true);
  });

  it('no changes → save disabled', async () => {
    renderDialog();
    await settle(0);
    expect(button('保存').disabled).toBe(true);
    expect(query('[aria-label="权限等级说明"]')).not.toBeNull();
  });

  it('level select offers the controller-correct labels (1=管理员 2=团队成员 3=Worker)', async () => {
    renderDialog();
    await settle(0);
    const options = await open(levelTrigger());
    expect(options.map((option) => option.textContent?.trim())).toEqual([
      '1 - 管理员',
      '2 - 团队成员',
      '3 - Worker',
    ]);
    await close(options);
  });

  it('level change → save enabled, onSubmit receives the minimal diff', async () => {
    const { onSubmit } = renderDialog();
    await settle(0);
    await choose(levelTrigger(), '3');
    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    expect(onSubmit).toHaveBeenCalledWith({ permissionLevel: 3 });
  });

  it('team picker: select → chip appears, payload is the changed list only', async () => {
    const { onSubmit } = renderDialog({
      human: { ...baseHuman, accessibleTeams: [], accessibleWorkers: [] },
      teams: ['biz-team', 'ops-team'],
      workers: ['w1', 'w2'],
    });
    await settle(0);
    const teamPicker = must('#human-edit-teams');
    const options = await open(teamPicker);
    expect(options.map((option) => option.dataset.value)).toEqual([
      'biz-team',
      'ops-team',
    ]);
    await close(options);

    await choose(must('#human-edit-teams'), 'ops-team');
    // chip 出现 = 有"移除 ops-team"按钮
    expect(query('button[aria-label="移除 ops-team"]')).not.toBeNull();

    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    expect(onSubmit).toHaveBeenCalledWith({ accessibleTeams: ['ops-team'] });
  });

  it('team picker: chip × removes the member', async () => {
    renderDialog({
      human: { ...baseHuman, accessibleTeams: [], accessibleWorkers: [] },
      teams: ['biz-team', 'ops-team'],
      workers: ['w1', 'w2'],
    });
    await settle(0);
    await choose(must('#human-edit-teams'), 'ops-team');
    expect(query('button[aria-label="移除 ops-team"]')).not.toBeNull();

    userClick(button('移除 ops-team'));
    await settle();
    expect(query('button[aria-label="移除 ops-team"]')).toBeNull();
  });

  it('picker offers only existing names — ghost can never be selected', async () => {
    renderDialog({
      human: { ...baseHuman, accessibleTeams: [], accessibleWorkers: [] },
      teams: ['biz-team'],
      workers: ['w1'],
    });
    await settle(0);
    const count = triggers().length;
    expect(count).toBe(3);
    for (let i = 0; i < count; i += 1) {
      const trigger = triggers()[i];
      if (!trigger) throw new Error('下拉数量变化');
      const options = await open(trigger);
      expect(options.length).toBeGreaterThan(0);
      for (const option of options) {
        expect(option.dataset.value).not.toBe('ghost');
      }
      await close(options);
    }
  });

  it('消除悬空团队：移除不可用团队 → chip 清除，保存发空列表（显式清空）', async () => {
    const { onSubmit } = renderDialog({
      human: {
        ...baseHuman,
        accessibleTeams: ['ghost-team'],
        accessibleWorkers: [],
      },
      teams: ['biz-team'],
    });
    await settle(0);

    expect(must('[role="alert"]').textContent).toContain('ghost-team');
    expect(button('保存').disabled).toBe(true);

    userClick(button('移除不可用团队'));
    await settle();
    expect(query('button[aria-label="移除 ghost-team"]')).toBeNull();
    expect(document.body.textContent).not.toMatch(/以下团队不存在/);

    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    expect(onSubmit).toHaveBeenCalledWith({ accessibleTeams: [] });
  });

  it('团队列表加载失败 → 保留已有 chip、不误判悬空、可重试', async () => {
    const onRetry = vi.fn();
    const { onSubmit } = renderDialog({
      human: {
        ...baseHuman,
        accessibleTeams: ['ghost-team'],
        accessibleWorkers: [],
      },
      teams: [],
      teamSource: { names: [], isError: true, onRetry },
    });
    await settle(0);

    expect(must('[role="alert"]').textContent).toMatch(/团队列表加载失败/);
    expect(query('button[aria-label="移除 ghost-team"]')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/以下团队不存在/);

    const retry = queryAll('button').find((item) =>
      item.textContent?.includes('重试加载团队'),
    );
    if (!retry) throw new Error('找不到重试按钮');
    userClick(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);

    // 列表不可读期间不做悬空拦截：改档位即可保存，团队字段原样不动。
    await choose(levelTrigger(), '3');
    const save = button('保存');
    expect(save.disabled).toBe(false);
    userClick(save);
    expect(onSubmit).toHaveBeenCalledWith({ permissionLevel: 3 });
  });
});
