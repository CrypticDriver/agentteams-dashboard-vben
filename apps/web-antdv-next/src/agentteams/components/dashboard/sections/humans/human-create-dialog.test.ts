import type { CreateHumanRequest } from '@/lib/agentteams-api';

import type { TeamCandidateSource } from './team-access-field';

import { ref } from 'vue';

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

import HumanCreateDialog from './human-create-dialog.vue';

// 原版把 Dialog / Select 替换成原生元素再断言；这里用真实封装：
// 候选项要先点开触发器（#human-create-teams）才渲染。

const candidateSource = (
  overrides: Partial<TeamCandidateSource> = {},
): TeamCandidateSource => ({
  names: ['biz-team', 'ops-team'],
  isLoading: false,
  isError: false,
  ...overrides,
});

function renderHarness(
  source: TeamCandidateSource,
  initial?: Partial<CreateHumanRequest>,
) {
  const value = ref<CreateHumanRequest>({
    name: 'alice',
    displayName: 'Alice',
    permissionLevel: 2,
    ...initial,
  });
  mountHost({
    components: { HumanCreateDialog },
    setup: () => ({ source, value }),
    template: `
      <HumanCreateDialog open v-model:value="value" :is-pending="false" :team-source="source" />
      <div data-testid="draft">{{ JSON.stringify({ accessibleTeams: value.accessibleTeams }) }}</div>
    `,
  });
}

function draftTeams(): unknown {
  return JSON.parse(must('[data-testid="draft"]').textContent ?? '{}')
    .accessibleTeams;
}

function teamTrigger(): HTMLElement | null {
  return query('#human-create-teams');
}

/** 点开「可访问团队」下拉读候选，再按 Esc 收起。 */
async function teamOptions(): Promise<string[]> {
  const trigger = teamTrigger();
  if (!trigger) return [];
  userClick(trigger);
  await settle();
  const options = queryAll('[role="option"]');
  const values = options.map((option) => option.dataset.value ?? '');
  if (options[0]) keydown(options[0], 'Escape');
  await settle();
  return values;
}

async function chooseTeam(value: string) {
  userClick(must('#human-create-teams'));
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

function button(name: string): HTMLButtonElement | null {
  return (
    query<HTMLButtonElement>(`button[aria-label="${name}"]`) ??
    queryAll<HTMLButtonElement>('button').find(
      (item) => item.textContent?.trim() === name,
    ) ??
    null
  );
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

describe('HumanCreateDialog 可访问团队候选选择器', () => {
  it('渲染候选团队，不再是逗号手输框', async () => {
    renderHarness(candidateSource());
    await settle(0);

    expect(await teamOptions()).toEqual(['biz-team', 'ops-team']);
    expect(query('[placeholder="team1, team2, team3"]')).toBeNull();
    expect(
      queryAll('label').some((el) =>
        el.textContent?.includes('可访问团队（逗号分隔）'),
      ),
    ).toBe(false);
    expect(hasText('可访问团队')).toBe(true);
  });

  it('选择 → chip + accessibleTeams；候选项排除已选（去重）', async () => {
    renderHarness(candidateSource());
    await settle(0);

    await chooseTeam('ops-team');

    expect(button('移除 ops-team')).not.toBeNull();
    expect(await teamOptions()).toEqual(['biz-team']);
    expect(draftTeams()).toEqual(['ops-team']);

    await chooseTeam('biz-team');
    expect(draftTeams()).toEqual(['ops-team', 'biz-team']);
    expect(queryAll('button[aria-label^="移除 "]')).toHaveLength(2);
    // 两项都已选完 → 不再有第三个同名候选，重复添加在输入层不可能。
    expect(hasText('已选全部可访问团队')).toBe(true);
  });

  it('移除 chip → 回到候选，值清空', async () => {
    renderHarness(candidateSource());
    await settle(0);

    await chooseTeam('ops-team');
    userClick(must('button[aria-label="移除 ops-team"]'));
    await settle();

    expect(button('移除 ops-team')).toBeNull();
    expect(await teamOptions()).toEqual(['biz-team', 'ops-team']);
    expect(draftTeams()).toBeUndefined();
  });

  it('团队加载失败 → 可见降级态 + 重试；已有值保留且不误判悬空', async () => {
    const onRetry = vi.fn();
    renderHarness(candidateSource({ names: [], isError: true, onRetry }), {
      accessibleTeams: ['legacy-team'],
    });
    await settle(0);

    expect(must('[role="alert"]').textContent).toMatch(/团队列表加载失败/);
    expect(button('移除 legacy-team')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/以下团队不存在/);
    expect(draftTeams()).toEqual(['legacy-team']);

    const retry = queryAll('button').find((item) =>
      item.textContent?.includes('重试加载团队'),
    );
    if (!retry) throw new Error('找不到重试按钮');
    userClick(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('团队为空（已加载）→ 明确空态，而不是逗号手输兜底', async () => {
    renderHarness(candidateSource({ names: [] }));
    await settle(0);
    expect(hasText('暂无可选团队（先在团队页创建）')).toBe(true);
  });

  it('团队加载中 → 可见加载态', async () => {
    renderHarness(candidateSource({ names: [], isLoading: true }));
    await settle(0);
    expect(hasText('加载中…')).toBe(true);
  });

  it('44px：chip 移除按钮与重试按钮保持触控命中区', async () => {
    renderHarness(
      candidateSource({ names: [], isError: true, onRetry: vi.fn() }),
      { accessibleTeams: ['legacy-team'] },
    );
    await settle(0);
    expect(
      must('button[aria-label="移除 legacy-team"]').classList.contains(
        'size-11',
      ),
    ).toBe(true);
    const retry = queryAll('button').find((item) =>
      item.textContent?.includes('重试加载团队'),
    );
    expect(retry?.classList.contains('min-h-11')).toBe(true);
  });
});
