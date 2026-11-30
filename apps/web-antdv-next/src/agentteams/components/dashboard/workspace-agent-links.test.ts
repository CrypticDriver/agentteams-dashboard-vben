import type { RoomInfo } from './sections/chat/room-info';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import WorkspaceAgentLinks from './workspace-agent-links.vue';

const leader: RoomInfo = {
  id: '!leader:test',
  name: '设计团队助手',
  type: 'manager',
  agentRole: 'leader',
  members: [],
};
const operations: RoomInfo = {
  id: '!ops:test',
  name: 'manager-default',
  type: 'manager',
  agentRole: 'operations',
  members: [],
};

beforeEach(() => {
  useHitlInboxStore.setState({ pendingChatRoomId: null });
  useSectionStore.setState({ activeSection: 'tasks' });
  useRoomMetaStore.setState({ activeRoomId: null });
});

afterEach(cleanup);

describe('assistant navigation', () => {
  it('opens the existing Leader DM instead of creating a separate chat session', () => {
    const wrapper = mountBody(WorkspaceAgentLinks, {
      rooms: [leader],
      activeSection: 'tasks',
    });
    userClick(must('button[aria-label="与设计团队助手对话"]'));
    expect(wrapper.emitted('navigate')).toEqual([['chat']]);
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe('!leader:test');
    expect(useSectionStore.getState().activeSection).toBe('chat');
  });

  it('运营助手固定显示「平台助手」与运维副标题，Leader 显示房间名', () => {
    mountBody(WorkspaceAgentLinks, {
      rooms: [operations, leader],
      activeSection: 'tasks',
    });
    const ops = must('button[aria-label="与平台助手对话"]');
    expect(ops.getAttribute('title')).toBe('平台助手');
    expect(ops.textContent).toContain('平台管理与运维');
    expect(ops.textContent).not.toContain('manager-default');
    const lead = must('button[aria-label="与设计团队助手对话"]');
    expect(lead.textContent).toContain('Team Leader · 团队协作');
  });

  it('仅当当前版块是 chat 且房间为激活房间时标记 aria-current', () => {
    useRoomMetaStore.setState({ activeRoomId: '!leader:test' });
    const wrapper = mountBody(WorkspaceAgentLinks, {
      rooms: [operations, leader],
      activeSection: 'chat',
    });
    const lead = must('button[aria-label="与设计团队助手对话"]');
    expect(lead.getAttribute('aria-current')).toBe('page');
    expect(lead.className).toContain('bg-primary/10');
    expect(
      must('button[aria-label="与平台助手对话"]').hasAttribute('aria-current'),
    ).toBe(false);

    wrapper.unmount();
    mountBody(WorkspaceAgentLinks, { rooms: [leader], activeSection: 'tasks' });
    expect(
      must('button[aria-label="与设计团队助手对话"]').hasAttribute(
        'aria-current',
      ),
    ).toBe(false);
  });

  it('没有房间时显示占位文案；收起态不显示标题、副标题与占位', () => {
    const wrapper = mountBody(WorkspaceAgentLinks, { activeSection: 'tasks' });
    expect(document.body.textContent).toContain('你的 Agent');
    expect(document.body.textContent).toContain('可用的助手将在这里显示');
    expect(queryAll('button')).toHaveLength(0);

    wrapper.unmount();
    mountBody(WorkspaceAgentLinks, {
      activeSection: 'tasks',
      collapsed: true,
    });
    expect(document.body.textContent).not.toContain('你的 Agent');
    expect(document.body.textContent).not.toContain('可用的助手将在这里显示');

    cleanup();
    mountBody(WorkspaceAgentLinks, {
      rooms: [leader],
      activeSection: 'tasks',
      collapsed: true,
    });
    const button = must('button[aria-label="与设计团队助手对话"]');
    expect(button.textContent?.trim()).toBe('');
    expect(query('button svg')).not.toBeNull();
  });
});
