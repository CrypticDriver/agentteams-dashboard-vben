import type { WorkerResponse } from '@/lib/agentteams-api';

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
import { TooltipProvider } from '@/components/ui/tooltip';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerCard from './worker-card.vue';

function makeWorker(overrides: Partial<WorkerResponse> = {}): WorkerResponse {
  return {
    name: 'worker-a',
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: 'gpt-5',
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: '@worker-a:server',
    roomID: '!room:server',
    message: '',
    team: 'team-alpha',
    role: 'member',
    ...overrides,
  };
}

async function renderCard(
  worker: WorkerResponse,
  opts: {
    isActionPending?: boolean;
    isDeleting?: boolean;
    isRestarting?: boolean;
  } = {},
) {
  const handlers = {
    onToggleSelect: vi.fn(),
    onView: vi.fn(),
    onOpenDrawer: vi.fn(),
    onRestart: vi.fn(),
    onWake: vi.fn(),
    onSleep: vi.fn(),
  };
  mountHost({
    components: { TooltipProvider, WorkerCard },
    setup: () => ({
      worker,
      ...handlers,
      isActionPending: opts.isActionPending ?? false,
      isRestarting: opts.isRestarting ?? false,
      isDeleting: opts.isDeleting ?? false,
    }),
    template: `
      <TooltipProvider>
        <WorkerCard
          :worker="worker"
          :index="0"
          :is-selected="false"
          :is-action-pending="isActionPending"
          :is-restarting="isRestarting"
          :is-deleting="isDeleting"
          @toggle-select="onToggleSelect"
          @view="onView"
          @open-drawer="onOpenDrawer"
          @restart="onRestart"
          @wake="onWake"
          @sleep="onSleep"
        />
      </TooltipProvider>
    `,
  });
  await settle();
  return handlers;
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

/** 等价于 testing-library 的 getAllByText：按元素自身的文本节点匹配。 */
function textElements(text: string): HTMLElement[] {
  return queryAll('*').filter(
    (el) =>
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim() === text,
  );
}

async function openMenu() {
  userClick(button('worker-a 更多操作'));
  await settle();
}

function menuItem(label: string): HTMLElement {
  const found = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === label,
  );
  if (!found) throw new Error(`找不到菜单项：${label}`);
  return found;
}

afterEach(() => {
  cleanup();
});

describe('WorkerCard', () => {
  it('shows a single runtime badge and keeps the team visible', async () => {
    await renderCard(makeWorker());
    expect(textElements('worker-a')).toHaveLength(1);
    expect(textElements('QwenPaw')).toHaveLength(1);
    expect(textElements('team-alpha')).toHaveLength(1);
  });

  it('keeps secondary actions in the menu', async () => {
    const handlers = await renderCard(makeWorker());
    expect(findButton('重启')).toBeUndefined();
    await openMenu();
    userClick(menuItem('重启'));
    await settle();
    expect(handlers.onRestart).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenDrawer).not.toHaveBeenCalled();
  });

  it('disables sleep for Pending workers', async () => {
    await renderCard(makeWorker({ phase: 'Pending', state: 'Stopped' }));
    await openMenu();
    expect(Object.hasOwn(menuItem('休眠').dataset, 'disabled')).toBe(true);
  });

  it('opens the drawer when the card body is clicked', async () => {
    const handlers = await renderCard(makeWorker());
    must('[data-testid="worker-card"]').click();
    expect(handlers.onOpenDrawer).toHaveBeenCalledTimes(1);
  });

  it('opens the drawer with Enter / Space for keyboard users', async () => {
    const handlers = await renderCard(makeWorker());
    const card = must('[data-testid="worker-card"]');
    expect(card.getAttribute('aria-label')).toBe('打开 worker-a 详情面板');
    keydown(card, 'Enter');
    keydown(card, ' ');
    expect(handlers.onOpenDrawer).toHaveBeenCalledTimes(2);
  });

  it('does not bubble clicks from the checkbox or action buttons', async () => {
    const handlers = await renderCard(makeWorker());
    button('选择').click();
    button('详情').click();
    expect(handlers.onToggleSelect).toHaveBeenCalledTimes(1);
    expect(handlers.onView).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenDrawer).not.toHaveBeenCalled();
  });

  it('calls wake for sleeping workers and sleep for running workers', async () => {
    const sleeping = await renderCard(
      makeWorker({ phase: 'Sleeping', state: 'Sleeping' }),
    );
    await openMenu();
    userClick(menuItem('唤醒'));
    await settle();
    expect(sleeping.onWake).toHaveBeenCalledTimes(1);
    cleanup();
    const running = await renderCard(makeWorker());
    await openMenu();
    userClick(menuItem('休眠'));
    await settle();
    expect(running.onSleep).toHaveBeenCalledTimes(1);
  });

  it('shows the actual task summary', async () => {
    await renderCard(makeWorker({ lastTaskSummary: '处理工单 #4821' }));
    expect(textElements('处理工单 #4821')).toHaveLength(1);
  });

  it('renders the deleting overlay and blocks interaction', async () => {
    await renderCard(makeWorker(), { isDeleting: true });
    expect(query('[data-testid="deleting-overlay"]')).not.toBeNull();
    expect(must('[role="status"]').textContent).toContain(
      '删除中，等待 Controller 完成任务',
    );
    expect(button('选择').disabled).toBe(true);
  });
});
