import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import WorkspaceNavigation from './workspace-navigation.vue';

beforeEach(() =>
  useAgentTeamsStore.setState({ userLevel: 3, taskBoardVisible: true }),
);
afterEach(cleanup);

function groupButtons(name: string): HTMLElement[] {
  return [
    ...must(
      `[role="group"][aria-label="${name}"]`,
    ).querySelectorAll<HTMLElement>('button'),
  ];
}

function visibleButton(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('button')].find(
    (button) =>
      button.getAttribute('aria-label') === name && !button.closest('[hidden]'),
  );
}

it('switches among all five asset categories using their existing routes', () => {
  const navigate = vi.fn();
  mountBody(WorkspaceNavigation, {
    activeSection: 'models',
    countMap: {},
    sectionsWithNotifications: new Set(),
    onNavClick: navigate,
  });
  const items = groupButtons('资产中心分类');
  expect(items.map((item) => item.textContent)).toEqual([
    '模型',
    '工具',
    '技能',
    '知识库',
    '文件',
  ]);
  const tools = items.find(
    (item) => item.getAttribute('aria-label') === '工具',
  );
  if (!tools) throw new Error('找不到按钮：工具');
  userClick(tools);
  expect(navigate).toHaveBeenCalledWith('tools');
});

it('keeps work views available and honours the existing task-board flag', async () => {
  mountBody(WorkspaceNavigation, {
    activeSection: 'coding-runs',
    countMap: {},
    sectionsWithNotifications: new Set(),
    onNavClick: vi.fn(),
  });
  expect(groupButtons('工作台分类').map((item) => item.textContent)).toEqual([
    '待你处理',
    '任务看板',
    '产物',
    '编码执行',
    '自动化',
    'Tracing',
  ]);
  useAgentTeamsStore.setState({ taskBoardVisible: false });
  await nextTick();
  expect(visibleButton('任务看板')).toBeUndefined();
  expect(visibleButton('产物')).toBeUndefined();
  expect(visibleButton('编码执行')?.getAttribute('aria-current')).toBe('page');
});
