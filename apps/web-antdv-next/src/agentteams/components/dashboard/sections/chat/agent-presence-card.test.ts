/**
 * C-5「Agent 此刻在做什么」悬浮卡单测。
 *
 * 钉的全是诚实性那几条：有数据才出一行、任务归属不上就带「房间级」徽标、
 * 四项全缺只剩一句「这个服务端没有回报该 Agent 的运行状态」、直达链接写的
 * 是 tasksHash(...)；另外钉住「人类发送者不挂卡、头像本来不可点没被改坏」。
 */

import type { WorkflowResponse } from '@/lib/agentteams-projects-api';
import type { WorkerAgentStatusInfo } from '@/lib/worker-session-state';

import type { VueWrapper } from '@vue/test-utils';

import type { AgentPresenceCardProps } from './agent-presence-card';

import { mount } from '@vue/test-utils';
import { h } from 'vue';

import { cleanup, queryAll } from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  __resetRouterBridgeForTests,
  getHash,
  hashHref,
  setHash,
} from '@/core/router-bridge';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { roomHash, tasksHash } from '@/lib/nav-hash';
import { useTaskStore } from '@/lib/task-store';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildPresenceRows, pickAgentNode } from './agent-presence-card';
import AgentPresenceCard from './agent-presence-card.vue';
import MessageBubble from './views/MessageBubble.vue';

// 卡片自己开 timer（延后关闭的余量），假定时器由 vitest 配置决定，这里不用；
// 但时长行完全依赖 useSessionTick 的 now，必须钉死，否则「运行了 X」随钟走。
const ROOM = '!room:example.org';
const SENDER = '@designer:example.org';
const NOW = Date.UTC(2026, 9, 28, 12, 0, 0);

/** 被 mock 的两个 hook 的可变输入（hoisted：工厂在 import 阶段就会被调用）。 */
const mocks = vi.hoisted(() => ({
  statusMap: {} as Record<string, WorkerAgentStatusInfo & { phase?: string }>,
  now: 0,
  activeRoomId: null as null | string,
}));

vi.mock('@/hooks/use-worker-session-state', async () => {
  const { computed } = await import('vue');
  return {
    useWorkerAgentStatusMap: () => computed(() => mocks.statusMap),
    useSessionTick: () => computed(() => mocks.now),
  };
});

// 只换掉「当前房间」这一个订阅：MessageBubble 还要用同模块的
// isMessageReadByOthers / DisplayMessage，整体替换会把它一起弄坏。
vi.mock('@/hooks/use-matrix', async (importOriginal) => {
  const { computed } = await import('vue');
  return {
    ...(await importOriginal<typeof import('@/hooks/use-matrix')>()),
    useRoomMetaStore: (
      selector: (_s: { activeRoomId: null | string }) => unknown,
    ) => computed(() => selector({ activeRoomId: mocks.activeRoomId })),
  };
});

const mockGetProjectWorkflow = vi.fn();
vi.mock('@/lib/agentteams-projects-api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/agentteams-projects-api')>()),
  getProjectWorkflow: (...args: unknown[]) => mockGetProjectWorkflow(...args),
}));

// 种 HITL 待办会 fire-and-forget 上报审计（真请求）；测试里掐掉。
const mockRecordHitlAudit = vi.fn();
vi.mock('@/lib/hitl-audit', () => ({
  recordHitlAudit: (...args: unknown[]) => mockRecordHitlAudit(...args),
}));

/**
 * 项目 overlay 夹具：assignee 写的是 designer，节点名与快照里的不同，
 *  正好用来证明「当前节点」取的是正源 overlay 而不是消息快照。
 */
function projectFixture(): WorkflowResponse {
  return {
    project_id: 'proj-1',
    title: '产品介绍页生产线',
    status: 'running',
    nodes: [
      { id: 'info', name: '信息架构', status: 'completed' },
      {
        id: 'design',
        name: '页面设计',
        status: 'in_progress',
        assignee: 'designer',
      },
    ],
    edges: [{ source: 'info', target: 'design' }],
    next: [],
    interrupts: [],
    tasks_detail: [],
  } as unknown as WorkflowResponse;
}

/**
 * 空 DAG 的项目（planning 类项目就是纯状态）：让默认实现不返回 undefined，
 *  否则查询库会对 undefined data 报错，把日志搞脏。
 */
function emptyProjectFixture(): WorkflowResponse {
  return {
    project_id: 'proj-empty',
    title: '空项目',
    status: 'planning',
    nodes: [],
    edges: [],
    next: [],
    interrupts: [],
  } as unknown as WorkflowResponse;
}

function seedHeartbeat(
  overrides: Partial<WorkerAgentStatusInfo & { phase?: string }> = {},
) {
  mocks.statusMap[SENDER] = { ...overrides };
}

function seedRoomTask(overrides: Record<string, unknown> = {}) {
  useTaskStore.getState().upsertTask({
    runId: 'proj-1',
    title: '产品介绍页生产线',
    status: 'running',
    roomId: ROOM,
    senderMatrixUserId: '@manager:example.org',
    subagents: [],
    steps: [{ id: 'info', name: '信息架构', status: 'completed' }],
    ...overrides,
  });
}

function seedPendingConfirmation(overrides: Record<string, unknown> = {}) {
  useHitlInboxStore.getState().upsertConfirmation({
    id: 'c1',
    roomId: ROOM,
    eventId: '$e1',
    sender: SENDER,
    toolName: 'Bash',
    approveReply: '/approve',
    rejectReply: '拒绝',
    timestamp: NOW,
    ...overrides,
  });
}

/** hover 打开卡片：卡包的正是头像外面那一层 div（不挂卡时它是普通容器）。 */
function openCardByHover(triggerEl: HTMLElement) {
  (triggerEl.parentElement as HTMLElement).dispatchEvent(
    new MouseEvent('mouseenter'),
  );
}

const wrappers: VueWrapper[] = [];

function renderPresenceCard(overrides: Partial<AgentPresenceCardProps> = {}) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(AgentPresenceCard, {
    attachTo: document.body,
    props: {
      sender: SENDER,
      workerName: 'designer',
      senderLabel: '设计 Agent',
      senderStatus: 'running',
      ...overrides,
    },
    slots: { default: () => h('button', { type: 'button' }, '头像') },
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  });
  wrappers.push(wrapper);
  const found = queryAll<HTMLButtonElement>('button').filter(
    (el) => el.textContent === '头像',
  );
  expect(found).toHaveLength(1);
  return { avatar: found[0]!, client, wrapper };
}

function card(): Element | null {
  return document.querySelector('[data-presence-card]');
}

/** 等价于 testing-library 的 getAllByText：按元素自身的文字节点匹配。 */
function byText(match: RegExp | string): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (!own) return false;
    return typeof match === 'string' ? own === match : match.test(own);
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 等价于 findByText：等到恰好出现一个。 */
async function findByText(match: RegExp | string): Promise<HTMLElement> {
  await vi.waitFor(() => expect(byText(match)).toHaveLength(1));
  return byText(match)[0]!;
}

/** 等价于 getByRole('link', { name })：必须恰好命中一个。 */
function linkByName(name: RegExp): HTMLAnchorElement {
  const found = queryAll<HTMLAnchorElement>('a[href]').filter((el) =>
    name.test(el.textContent ?? ''),
  );
  expect(found).toHaveLength(1);
  return found[0]!;
}

describe('AgentPresenceCard（C-5 此刻在做什么）', () => {
  beforeEach(async () => {
    mocks.statusMap = {};
    mocks.now = NOW;
    mocks.activeRoomId = ROOM;
    // 原版 `window.location.hash = '#workbench/space/<ROOM>'`。
    await setupTestRouter('/');
    setHash(roomHash(ROOM));
    await flushRouter();
    mockGetProjectWorkflow.mockReset();
    mockGetProjectWorkflow.mockResolvedValue(emptyProjectFixture());
  });

  afterEach(() => {
    while (wrappers.length > 0) wrappers.pop()?.unmount();
    cleanup();
    useTaskStore.getState().clearTasks();
    useHitlInboxStore.getState().clearConfirmations();
    __resetRouterBridgeForTests();
  });

  it('四项齐全：逐行渲染，直达链接写的是 tasksHash(project)', async () => {
    seedHeartbeat({
      agentStatus: 'running',
      runningTaskCount: 2,
      lastRunAt: new Date(NOW - 12 * 60_000).toISOString(),
      lastFinishAt: new Date(NOW - 3 * 60_000).toISOString(),
      phase: 'Running',
    });
    seedRoomTask();
    seedPendingConfirmation();
    mockGetProjectWorkflow.mockResolvedValue(projectFixture());
    expect(getHash()).not.toBe(tasksHash('proj-1'));

    const { avatar } = renderPresenceCard();
    openCardByHover(avatar);

    // 节点行来自项目正源（overlay 里叫「页面设计」，消息快照里只有一条「信息架构」）。
    await findByText('当前节点');
    expect(byText('页面设计')).toHaveLength(1);
    expect(byText('等待确认')).toHaveLength(1);
    expect(byText('Bash')).toHaveLength(1);
    expect(byText('运行了 12 分钟')).toHaveLength(1);
    expect(byText('3 分钟前完成')).toHaveLength(1);
    // 归属成功：不该出现房间级徽标。
    expect(byText('房间级')).toHaveLength(0);
    // 「当前工具」这一位有 HITL 工具名时不再退成运行时描述。
    expect(byText('运行时')).toHaveLength(0);
    await vi.waitFor(() =>
      expect(mockGetProjectWorkflow).toHaveBeenCalledWith('proj-1', {
        includeTasks: true,
      }),
    );

    const link = linkByName(/在任务看板打开/);
    // 原版 href 是 hash 字面量；转写后是同一落点的路由地址（见对照清单偏差）。
    const href = hashHref(tasksHash('proj-1'));
    expect(href).not.toBeNull();
    expect(link.getAttribute('href')).toBe(href);
    link.click();
    await flushRouter();
    expect(getHash()).toBe(tasksHash('proj-1'));
    // 关卡收尾 + 头像本体不受影响。
    expect(card()).toBeNull();
    expect((avatar as HTMLButtonElement).disabled).toBe(false);
  });

  it('只有状态表没有任务：不出节点行，链接退成本空间深链', async () => {
    seedHeartbeat({ agentStatus: 'running', runningTaskCount: 1 });

    const { avatar } = renderPresenceCard();
    openCardByHover(avatar);

    await findByText('运行时');
    expect(byText('运行中 · 1 个任务在跑')).toHaveLength(1);
    expect(byText('当前节点')).toHaveLength(0);
    expect(byText('本房间当前')).toHaveLength(0);
    expect(byText('房间级')).toHaveLength(0);
    const href = hashHref(roomHash(ROOM));
    expect(href).not.toBeNull();
    expect(linkByName(/在本空间查看/).getAttribute('href')).toBe(href);
  });

  it('四项全缺：只剩一句「服务端未回报」，不猜数据也不叠推断 chip', async () => {
    mocks.activeRoomId = null;

    const { avatar } = renderPresenceCard({ senderStatus: null });
    openCardByHover(avatar);

    await findByText('这个服务端没有回报该 Agent 的运行状态');
    expect(card()).not.toBeNull();
    for (const label of [
      '当前节点',
      '本房间当前',
      '等待确认',
      '运行时',
      '已运行',
      '最近状态变更',
    ]) {
      expect(byText(label)).toHaveLength(0);
    }
    // 全缺时连「运行中」这种推断 chip 也不出（免得跟降级话术同屏矛盾）。
    expect(byText('运行中')).toHaveLength(0);
    expect(queryAll('a[href]')).toHaveLength(0);
  });

  it('人类发送者不挂卡：children 原样透出，hover 也不会有卡', async () => {
    const { avatar } = renderPresenceCard({ workerName: undefined });
    openCardByHover(avatar);
    await flushRouter();

    expect(avatar.isConnected).toBe(true);
    expect(card()).toBeNull();
  });

  it('MessageBubble：人类发送者的头像不挂卡且仍不可点', async () => {
    const wrapper = mount(
      {
        render: () =>
          h(TooltipProvider, null, {
            default: () =>
              h(MessageBubble, {
                message: {
                  id: '$human',
                  sender: '@alice:example.org',
                  senderShort: 'alice',
                  content: '今天进度如何',
                  timestamp: NOW,
                  type: 'm.text',
                  isMe: false,
                },
                showSender: true,
                isContinuation: false,
                onOpenWorkerChats: vi.fn(),
              }),
          }),
      },
      {
        attachTo: document.body,
        global: {
          plugins: [
            [
              VueQueryPlugin,
              {
                queryClient: new QueryClient({
                  defaultOptions: { queries: { retry: false } },
                }),
              },
            ],
          ],
        },
      },
    );
    wrappers.push(wrapper);
    const container = wrapper.element.parentElement as HTMLElement;

    // 人头像本来就没有包裹层（不挂卡），且按钮仍 disabled。
    expect(card()).toBeNull();
    const avatarButton = container.querySelector('button');
    expect(avatarButton).not.toBeNull();
    expect((avatarButton as HTMLButtonElement).disabled).toBe(true);

    // 原版 fireEvent.mouseEnter(头像按钮)：React 会让按钮及其祖先都收到
    // mouseenter；这里对按钮与它外面那一层各派发一次。
    (avatarButton as HTMLButtonElement).dispatchEvent(
      new MouseEvent('mouseenter'),
    );
    openCardByHover(avatarButton as HTMLButtonElement);
    await flushRouter();
    expect(card()).toBeNull();
  });

  it('任务归属不上：给房间级数据并带「房间级」徽标', async () => {
    seedRoomTask({
      runId: 'proj-9',
      title: '周报生成',
      steps: [
        {
          id: 'w',
          name: '写周报',
          status: 'in_progress',
          assignedTo: 'writer',
        },
      ],
    });

    const { avatar } = renderPresenceCard();
    openCardByHover(avatar);

    await findByText('本房间当前');
    expect(byText('周报生成')).toHaveLength(1);
    expect(byText('当前节点')).toHaveLength(0);
    const badges = byText('房间级');
    expect(badges).toHaveLength(1);
    expect(
      badges[0]?.closest('[data-slot="badge"]')?.getAttribute('title'),
    ).toContain('没有按 Agent 归属的字段');
  });

  // —— 以下三条原版没有，是转写时补的：钉住开合外壳的事件接线 ——

  it('补① 指针：移出头像 150ms 后关；中途移到卡片上不关，移出卡片再关', async () => {
    seedHeartbeat({ agentStatus: 'running' });
    const { avatar } = renderPresenceCard();
    const anchor = avatar.parentElement as HTMLElement;
    openCardByHover(avatar);
    await findByText('运行时');

    anchor.dispatchEvent(new MouseEvent('mouseleave'));
    await wait(60);
    (card() as HTMLElement).dispatchEvent(new MouseEvent('mouseenter'));
    await wait(200);
    expect(card()).not.toBeNull();

    (card() as HTMLElement).dispatchEvent(new MouseEvent('mouseleave'));
    await wait(60);
    expect(card()).not.toBeNull();
    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('补② 点头像：立即关卡，头像自己的点击照常触发', async () => {
    seedHeartbeat({ agentStatus: 'running' });
    const { avatar } = renderPresenceCard();
    const onAvatarClick = vi.fn();
    avatar.addEventListener('click', onAvatarClick);
    openCardByHover(avatar);
    await findByText('运行时');

    avatar.click();
    await wait(0);
    expect(card()).toBeNull();
    expect(onAvatarClick).toHaveBeenCalledTimes(1);
  });

  it('补③ 键盘：聚焦头像打开且焦点留在头像上；焦点进卡内链接不关，离开卡片后关', async () => {
    seedHeartbeat({ agentStatus: 'running' });
    const { avatar } = renderPresenceCard();
    avatar.focus();
    await findByText('运行时');
    // 同原版运行时行为：链接上的 autoFocus 不生效，焦点不被卡片抢走。
    expect(document.activeElement).toBe(avatar);

    const link = linkByName(/在本空间查看/);
    link.focus();
    await wait(200);
    expect(card()).not.toBeNull();
    expect(document.activeElement).toBe(link);

    link.blur();
    await vi.waitFor(() => expect(card()).toBeNull());
  });

  it('纯逻辑：只认名下节点，房间级行才带归属徽标', () => {
    const steps = [
      { id: 'a', name: '信息架构', status: 'completed' },
      {
        id: 'b',
        name: '页面设计',
        status: 'in_progress',
        assignedTo: '@designer:example.org',
      },
    ];
    expect(pickAgentNode(steps, 'designer')).toEqual({
      scope: 'agent',
      title: '页面设计',
      status: 'in_progress',
    });
    expect(pickAgentNode(steps, 'writer')).toBeNull();

    const roomRows = buildPresenceRows({
      status: { agentStatus: 'running' },
      node: { scope: 'room', title: '周报生成', status: 'running' },
      now: NOW,
    });
    expect(roomRows[0]?.label).toBe('本房间当前');
    expect(roomRows[0]?.scopeBadge?.label).toBe('房间级');

    const agentRows = buildPresenceRows({
      status: { agentStatus: 'running' },
      node: { scope: 'agent', title: '页面设计', status: 'in_progress' },
      now: NOW,
    });
    expect(agentRows[0]?.label).toBe('当前节点');
    expect(agentRows[0]?.scopeBadge).toBeUndefined();

    // 缺项即少一行：没有 lastRunAt/lastFinishAt 就不该出现时长行。
    expect(buildPresenceRows({ status: {}, now: NOW })).toEqual([]);
  });
});
