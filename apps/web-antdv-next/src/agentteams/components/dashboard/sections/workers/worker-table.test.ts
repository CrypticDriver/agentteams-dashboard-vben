import type { WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerTable from './worker-table.vue';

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

async function renderTable(options: {
  onOpenChat?: (worker: WorkerResponse) => void;
  onUpgradeToQwenPaw?: (worker: WorkerResponse) => void;
  worker: WorkerResponse;
}) {
  mountHost({
    components: { TooltipProvider, WorkerTable },
    setup: () => ({
      workers: [options.worker],
      selectedWorkers: new Set<string>(),
      deletingWorkerNames: new Set<string>(),
      onOpenChat: options.onOpenChat,
      onUpgradeToQwenPaw: options.onUpgradeToQwenPaw,
    }),
    template: `
      <TooltipProvider>
        <WorkerTable
          :workers="workers"
          :selected-workers="selectedWorkers"
          :on-open-chat="onOpenChat"
          :on-upgrade-to-qwen-paw="onUpgradeToQwenPaw"
          :is-action-pending="false"
          :deleting-worker-names="deletingWorkerNames"
        />
      </TooltipProvider>
    `,
  });
  await settle();
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

afterEach(cleanup);

describe('WorkerTable', () => {
  it('opens chat when onOpenChat is supplied and worker has roomID', async () => {
    const onOpenChat = vi.fn();
    await renderTable({ worker: makeWorker(), onOpenChat });
    button('打开 worker-a 聊天').click();
    expect(onOpenChat).toHaveBeenCalledTimes(1);
  });

  it('disables open chat when the worker has no roomID', async () => {
    await renderTable({
      worker: makeWorker({ roomID: '' }),
      onOpenChat: vi.fn(),
    });
    expect(button('打开 worker-a 聊天').disabled).toBe(true);
  });

  it('shows an upgrade action for leftover CoPaw workers', async () => {
    const onUpgradeToQwenPaw = vi.fn();
    await renderTable({
      worker: makeWorker({ runtime: 'copaw' }),
      onUpgradeToQwenPaw,
    });
    userClick(button('worker-a 更多操作'));
    await settle();
    const item = queryAll('[role="menuitem"]').find(
      (el) => el.textContent?.trim() === '升级到 QwenPaw',
    );
    if (!item) throw new Error('找不到菜单项：升级到 QwenPaw');
    userClick(item);
    await settle();
    expect(onUpgradeToQwenPaw).toHaveBeenCalledTimes(1);
  });
});
