import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';

import type { InteractiveTeamTopologyProps } from './interactive-team-topology';

import { mount } from '@vue/test-utils';

import { keydown, userClick } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import InteractiveTeamTopology from './interactive-team-topology.vue';

function worker(
  name: string,
  patch: Partial<WorkerResponse> = {},
): WorkerResponse {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team: 'alpha',
    role: 'worker',
    ...patch,
  } as unknown as WorkerResponse;
}

const alpha = {
  name: 'alpha',
  teamName: 'Alpha 小队',
  phase: 'Active',
  description: '',
  admin: { name: 'boss' },
  humanMembers: [],
  leaderName: 'lead',
  leaderHeartbeat: null,
  workerIdleTimeout: '720m',
  teamRoomID: '!team:server',
  leaderDMRoomID: '!dm:server',
  leaderReady: true,
  readyWorkers: 1,
  totalWorkers: 3,
  message: '',
  workerNames: ['lead', 'w1', 'critic1'],
  workerExposedPorts: {},
} as unknown as TeamResponse;

const workers = [
  worker('lead'),
  worker('w1', { phase: 'Sleeping' }),
  worker('critic1', { role: 'critic', phase: 'Failed' }),
  // 与 leader/admin 同名的 Manager 只作为团队 Manager 展示，不能抢 leader 行。
  worker('boss', { role: 'manager' }),
];

const mounted: VueWrapper[] = [];

function mountTopology(
  props: Partial<InteractiveTeamTopologyProps>,
  onOpenWorker: (worker: WorkerResponse) => void,
  onOpenTeamSettings: (team: TeamResponse) => void,
  withQueryClient: boolean,
): VueWrapper {
  const wrapper = mount(InteractiveTeamTopology, {
    attachTo: document.body,
    props: {
      team: alpha,
      workers,
      onOpenWorker,
      onOpenTeamSettings,
      ...props,
    },
    global: {
      plugins: withQueryClient
        ? [
            [
              VueQueryPlugin,
              {
                queryClient: new QueryClient({
                  defaultOptions: { queries: { retry: false } },
                }),
              },
            ],
          ]
        : [],
    },
  });
  mounted.push(wrapper);
  return wrapper;
}

function renderTopology(patch: Partial<InteractiveTeamTopologyProps> = {}) {
  const onOpenWorker = vi.fn();
  const onOpenTeamSettings = vi.fn();
  mountTopology(patch, onOpenWorker, onOpenTeamSettings, true);
  return { onOpenWorker, onOpenTeamSettings };
}

// ── testing-library 等价查询（按元素自身文本匹配） ──

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryAllByText(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const text = ownText(el);
    if (!text) return false;
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

function getByText(root: ParentNode, matcher: RegExp | string): HTMLElement {
  const hits = queryAllByText(root, matcher);
  if (hits.length !== 1) {
    throw new Error(`期望唯一匹配 ${String(matcher)}，实际 ${hits.length} 个`);
  }
  return hits[0] as HTMLElement;
}

function queryByText(
  root: ParentNode,
  matcher: RegExp | string,
): HTMLElement | null {
  return queryAllByText(root, matcher)[0] ?? null;
}

function getByTestId(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`找不到 data-testid=${id}`);
  return el;
}

function queryByTestId(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

function getButtonByName(name: string): HTMLElement {
  const el = [...document.querySelectorAll<HTMLElement>('button')].find(
    (button) =>
      (button.getAttribute('aria-label') ?? button.textContent?.trim()) ===
      name,
  );
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

function rowOf(name: string): HTMLElement {
  const row = getByText(document.body, name).closest<HTMLElement>(
    '[data-worker-name]',
  );
  if (!row) throw new Error(`找不到成员行：${name}`);
  return row;
}

afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.unmount();
  document.body.innerHTML = '';
});

describe('InteractiveTeamTopology · 头部', () => {
  it('shows the leader from the Worker list and the Manager from team.admin', () => {
    renderTopology();
    const header = getByTestId('team-topology-header');
    expect(getByText(header, /Leader lead/)).toBeTruthy();
    expect(getByText(header, 'Manager · boss')).toBeTruthy();
    expect(queryByText(header, /Leader boss/)).toBeNull();
  });

  it('shows member counts, readiness, sleeping and abnormal totals', () => {
    renderTopology();
    const header = getByTestId('team-topology-header');
    expect(getByText(header, '3 名成员')).toBeTruthy();
    expect(getByText(header, '就绪 1/3')).toBeTruthy();
    expect(getByText(header, '休眠 1')).toBeTruthy();
    expect(getByText(header, '异常 1')).toBeTruthy();
    expect(getByText(header, '异常')).toBeTruthy(); // health badge
  });

  it('opens the existing team settings entry', () => {
    const { onOpenTeamSettings } = renderTopology();
    userClick(getButtonByName('团队设置'));
    expect(onOpenTeamSettings).toHaveBeenCalledWith(alpha);
  });
});

describe('InteractiveTeamTopology · 千锻入口', () => {
  it('渲染千锻入口卡与 logo（header 下、成员列表上）', () => {
    renderTopology({ onOpenMillforge: vi.fn() });
    const card = getByTestId('millforge-card');
    expect(card.textContent).toContain('千锻');
    expect(getByTestId('millforge-logo')).toBeTruthy();
    // 位置：拓扑 header 之后、成员列表之前。
    const header = getByTestId('team-topology-header');
    const list = document.querySelector<HTMLElement>(
      `ul[aria-label="${alpha.name} 成员"]`,
    );
    expect(list).not.toBeNull();
    expect(
      header.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      card.compareDocumentPosition(list as HTMLElement) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('点击 → onOpenMillforge(team)', () => {
    const onOpenMillforge = vi.fn();
    renderTopology({ onOpenMillforge, userLevel: 3 });
    userClick(getByTestId('millforge-card'));
    expect(onOpenMillforge).toHaveBeenCalledWith(alpha);
  });

  it('非 L1（<3）禁用并 title 给原因；L1 可用', () => {
    const onOpenMillforge = vi.fn();
    // 非 L1 不挂「拉起就绪」按钮，无需 QueryClient（与原版一致）。
    const wrapper = mountTopology(
      { onOpenMillforge, userLevel: 2 },
      vi.fn(),
      vi.fn(),
      false,
    );
    const card = getByTestId('millforge-card') as HTMLButtonElement;
    expect(card.disabled).toBe(true);
    expect(card.getAttribute('title')).toBe('千锻注入需管理员（L1）权限');
    wrapper.unmount();
    mounted.length = 0;

    // L1：卡片可用；此渲染会挂出成员行「拉起就绪」按钮（需要 QueryClient）。
    mountTopology({ onOpenMillforge, userLevel: 3 }, vi.fn(), vi.fn(), true);
    expect((getByTestId('millforge-card') as HTMLButtonElement).disabled).toBe(
      false,
    );
  });

  it('未传 onOpenMillforge 时不渲染千锻入口（老调用方布局不变）', () => {
    renderTopology();
    expect(queryByTestId('millforge-card')).toBeNull();
  });
});

describe('InteractiveTeamTopology · 成员行', () => {
  it('renders role badges and per-member status', () => {
    renderTopology();
    const lead = rowOf('lead');
    expect(lead.dataset.role).toBe('leader');
    expect(getByText(lead, '负责人')).toBeTruthy();
    expect(lead.querySelector('[role="img"][aria-label="Running"]')).not.toBe(
      null,
    );

    const critic = rowOf('critic1');
    expect(critic.dataset.role).toBe('critic');
    expect(getByText(critic, '评审')).toBeTruthy();
    expect(getByText(critic, '异常')).toBeTruthy();
  });

  it('shows an optional session count when the projection provides one', () => {
    renderTopology({
      workers: [
        { ...worker('lead'), sessionCount: 2 } as WorkerResponse,
        worker('w1'),
      ],
      team: { ...alpha, workerNames: ['lead', 'w1'] } as TeamResponse,
    });
    expect(getByText(document.body, '2 会话')).toBeTruthy();
  });

  it('opens the matching worker on click', () => {
    const { onOpenWorker } = renderTopology();
    userClick(rowOf('w1'));
    expect(onOpenWorker).toHaveBeenCalledTimes(1);
    expect(onOpenWorker).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'w1' }),
    );
  });

  it('opens the matching worker with Enter and Space', () => {
    const { onOpenWorker } = renderTopology();
    const row = rowOf('critic1');
    keydown(row, 'Enter');
    expect(onOpenWorker).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'critic1' }),
    );
    keydown(row, ' ');
    expect(onOpenWorker).toHaveBeenCalledTimes(2);
    expect(onOpenWorker).toHaveBeenLastCalledWith(
      expect.objectContaining({ name: 'critic1' }),
    );
  });
});

describe('InteractiveTeamTopology · 搜索', () => {
  it('keeps only matched members and reports the match count', async () => {
    renderTopology({ searchQuery: 'w1' });
    const status = document.querySelector('[role="status"]');
    expect(status?.textContent?.replaceAll(/\s+/g, ' ').trim()).toBe(
      '匹配 1 / 3 名成员',
    );
    expect(queryByText(document.body, 'lead')).toBeNull();
    expect(getByText(document.body, 'w1')).toBeTruthy();
  });

  it('keeps the whole team when the team name matches', () => {
    renderTopology({ searchQuery: 'alpha' });
    expect(document.querySelector('[role="status"]')).toBeNull();
    expect(getByText(document.body, 'lead')).toBeTruthy();
    expect(getByText(document.body, 'critic1')).toBeTruthy();
  });

  it('shows an empty result message when no member matches', () => {
    renderTopology({ searchQuery: 'nobody' });
    expect(getByText(document.body, '没有匹配的成员')).toBeTruthy();
  });
});
