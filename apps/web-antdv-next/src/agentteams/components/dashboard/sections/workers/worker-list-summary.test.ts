import type { WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  query,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { afterEach, expect, it } from 'vitest';

import WorkerCard from './worker-card.vue';

afterEach(cleanup);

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

it('keeps the list focused and does not present controller warnings as tasks', async () => {
  const worker = {
    name: 'worker-a',
    phase: 'Running',
    state: 'Running',
    runtime: 'qwenpaw',
    model: 'model-detail-only',
    team: 'team-alpha',
    message: 'Skill assignment warning: missing skill',
  } as WorkerResponse;
  mountHost({
    components: { TooltipProvider, WorkerCard },
    setup: () => ({ worker }),
    template: `
      <TooltipProvider>
        <WorkerCard
          :worker="worker"
          :index="0"
          :is-selected="false"
          :is-action-pending="false"
          :is-deleting="false"
        />
      </TooltipProvider>
    `,
  });
  await settle();
  expect(textElements('team-alpha')).toHaveLength(1);
  expect(textElements('QwenPaw')).toHaveLength(1);
  expect(query('[data-testid="vitals-strip"]')).toBeNull();
  expect(query('[data-testid="runtime-feature"]')).toBeNull();
  expect(textElements('model-detail-only')).toHaveLength(0);
  expect(document.body.textContent).not.toMatch(/正在帮/);
  expect(textElements('有运行提示，查看详情')).toHaveLength(1);
});
