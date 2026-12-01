/**
 * AC-W1 / AC-T2: axe-core gate for WorkerCard v2.
 *
 * jsdom has no real layout, so the color-contrast rule is unreliable here and
 * stays disabled (任务书 R8) — AA contrast is verified by token review +
 * Playwright screenshots. Everything else (ARIA, names, roles) must be 0
 * critical violations.
 *
 * 迁移自 worker-card.a11y.test.tsx（2 条，条数与断言不变）。挂载方式同
 * worker-card.test.ts；扫描范围是卡片所在的容器（等价于原版 testing-library 的
 * `container`），传送到 body 的弹层不在其内。
 */
import type { WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  must,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';

import WorkerCard from './worker-card.vue';

const worker: WorkerResponse = {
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
  message: '处理工单 #4821',
  team: 'team-alpha',
  role: 'member',
  lastTaskSummary: '处理工单 #4821',
};

async function renderCard(isDeleting = false): Promise<HTMLElement> {
  const noop = () => {};
  mountHost({
    components: { TooltipProvider, WorkerCard },
    setup: () => ({ worker, isDeleting, noop }),
    template: `
      <div data-testid="container">
        <TooltipProvider>
          <WorkerCard
            :worker="worker"
            :index="0"
            :is-selected="false"
            :is-action-pending="false"
            :is-deleting="isDeleting"
            @toggle-select="noop"
            @view="noop"
            @open-drawer="noop"
            @restart="noop"
            @wake="noop"
            @sleep="noop"
          />
        </TooltipProvider>
      </div>
    `,
  });
  await settle();
  return must('[data-testid="container"]');
}

async function criticalViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  return results.violations.filter((v) => v.impact === 'critical');
}

afterEach(cleanup);

describe('WorkerCard accessibility (axe-core)', () => {
  it('has no critical violations in the default state', async () => {
    const container = await renderCard();
    expect(await criticalViolations(container)).toEqual([]);
  });

  it('has no critical violations while deleting (overlay + progress)', async () => {
    const container = await renderCard(true);
    expect(await criticalViolations(container)).toEqual([]);
  });
});
