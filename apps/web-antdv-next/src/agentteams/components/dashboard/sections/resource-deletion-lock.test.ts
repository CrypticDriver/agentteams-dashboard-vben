import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { afterEach, describe, expect, it, vi } from 'vitest';

import TeamCard from './teams/team-card.vue';
import WorkerCard from './workers/worker-card.vue';

const worker: WorkerResponse = {
  name: 'worker-a',
  phase: 'Running',
  state: 'Running',
  runtime: 'openclaw',
  containerManaged: false,
  model: '',
  image: '',
  containerState: '',
  matrixUserID: '',
  roomID: '',
  message: '',
  team: '',
  role: '',
};

const team: TeamResponse = {
  name: 'team-a',
  teamName: 'Team A',
  description: '',
  phase: 'Active',
  leaderName: '',
  leaderReady: true,
  totalWorkers: 0,
  readyWorkers: 0,
  workerNames: [],
  humanMembers: [],
  workerExposedPorts: {},
  teamRoomID: '!room:matrix',
  leaderDMRoomID: '',
  message: '',
  workerIdleTimeout: '30m',
  leaderHeartbeat: null,
  admin: null,
};

/** 等价于 testing-library 的 queryByRole('button', { name })：有 aria-label 用 aria-label，否则用文字。 */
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

describe('resource deletion lock', () => {
  afterEach(cleanup);

  it('keeps only Worker details available while deleting', async () => {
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
      setup: () => ({ worker, ...handlers }),
      template: `
        <TooltipProvider>
          <WorkerCard
            :worker="worker"
            :index="0"
            :is-selected="false"
            is-deleting
            :is-action-pending="false"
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

    expect(must('[role="status"]').textContent).toContain('删除中');
    expect(button('详情').disabled).toBe(false);
    expect(button('worker-a 更多操作').disabled).toBe(true);

    button('详情').click();
    expect(handlers.onView).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenDrawer).not.toHaveBeenCalled();
  });

  it('keeps only team details available while deleting', async () => {
    const handlers = {
      onAddWorkerPopoverChange: vi.fn(),
      onView: vi.fn(),
      onEdit: vi.fn(),
      onDelete: vi.fn(),
      onAddWorker: vi.fn(),
      onShowTopology: vi.fn(),
    };
    mountHost({
      components: { TooltipProvider, TeamCard },
      setup: () => ({ team, ...handlers }),
      template: `
        <TooltipProvider>
          <TeamCard
            :team="team"
            :index="0"
            :available-workers="[]"
            :is-add-worker-open="false"
            is-deleting
            @add-worker-popover-change="onAddWorkerPopoverChange"
            @view="onView"
            @edit="onEdit"
            @delete="onDelete"
            @add-worker="onAddWorker"
            @show-topology="onShowTopology"
          />
        </TooltipProvider>
      `,
    });
    await settle();

    expect(must('[role="status"]').textContent).toContain('删除中');
    expect(button('详情').disabled).toBe(false);
    expect(button('为 team-a 添加 Worker').disabled).toBe(true);
    expect(button('team-a 更多操作').disabled).toBe(true);
    expect(findButton('复制')).toBeUndefined();

    button('详情').click();
    expect(handlers.onView).toHaveBeenCalledTimes(1);
    expect(handlers.onView).toHaveBeenCalledWith(team);
  });
});
