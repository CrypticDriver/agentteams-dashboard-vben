import { reactive, toRef } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRouterBridgeForTests, getHash } from '@/core/router-bridge';
import { __resetSessionForTests } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import GlobalWorkStatus from './global-work-status.vue';

const feed = vi.hoisted(() => ({
  state: null as null | {
    degraded: boolean;
    loading: boolean;
    partialError: boolean;
    workflows: unknown[];
  },
}));

function feedState() {
  if (!feed.state) {
    feed.state = reactive({
      degraded: false,
      loading: false,
      partialError: false,
      workflows: [] as unknown[],
    });
  }
  return feed.state;
}

vi.mock('@/hooks/use-assistant-task-feed', () => ({
  useAssistantTaskFeed: () => {
    const state = feedState();
    return {
      degraded: toRef(state, 'degraded'),
      loading: toRef(state, 'loading'),
      partialError: toRef(state, 'partialError'),
      workflows: toRef(state, 'workflows'),
    };
  },
}));

beforeEach(async () => {
  __resetSessionForTests();
  useAgentTeamsStore.setState({ userLevel: 3 });
  await setupTestRouter('/');
});

afterEach(() => {
  cleanup();
  const state = feedState();
  state.workflows = [];
  state.loading = false;
  state.degraded = false;
  state.partialError = false;
  __resetRouterBridgeForTests();
});

function trigger(name: string): HTMLElement {
  return must(`button[aria-label="${name}"]`);
}

function panelText(): string {
  return must('[data-slot="popover-content"]').textContent ?? '';
}

it('counts raw submitted tasks separately and opens the matching team project', async () => {
  const statuses = ['running', 'submitted', 'failed', 'completed'];
  feedState().workflows = [
    {
      project_id: 'project',
      team_id: 'team',
      title: '团队项目',
      nodes: statuses.map((status) => ({
        id: status,
        name: `${status}任务`,
        status: 'in-progress',
      })),
      tasks_detail: statuses.map((status) => ({ task_id: status, status })),
      interrupts: [],
    },
  ];
  const navigate = vi.fn();
  mountBody(GlobalWorkStatus, { onNavClick: navigate });
  await settle(0);
  expect(trigger('进行中 1')).toBeTruthy();
  expect(trigger('异常 1')).toBeTruthy();
  userClick(trigger('待验收 1'));
  await settle();
  expect(panelText()).not.toContain('completed任务');
  expect(panelText()).not.toContain('running任务');
  const task = queryAll('[data-slot="popover-content"] button').find((item) =>
    item.textContent?.includes('submitted任务'),
  );
  if (!task) throw new Error('找不到任务：submitted任务');
  userClick(task);
  await settle();
  await flushRouter();
  expect(useHitlInboxStore.getState().pendingProjectKey).toEqual({
    id: 'project',
    team: 'team',
  });
  expect(navigate).toHaveBeenCalledWith('tasks');
  expect(getHash()).toBe('#workbench/tasks?project=project');
  expect(query('[role="dialog"]')).toBeNull();
});

it('does not report loading or unavailable data as zero', async () => {
  const state = feedState();
  state.loading = true;
  mountBody(GlobalWorkStatus, { onNavClick: vi.fn() });
  await settle(0);
  expect(trigger('进行中 …')).toBeTruthy();
  state.loading = false;
  state.partialError = true;
  await settle(0);
  userClick(trigger('异常 —'));
  await settle();
  expect(must('[role="status"]').textContent).toContain('无法完整更新');
  expect(panelText()).not.toContain('暂无异常任务');
});

it('shows an actual empty list when no tasks are present', async () => {
  mountBody(GlobalWorkStatus, { onNavClick: vi.fn() });
  await settle(0);
  userClick(trigger('进行中 0'));
  await settle();
  expect(panelText()).toContain('暂无进行中任务');
});
