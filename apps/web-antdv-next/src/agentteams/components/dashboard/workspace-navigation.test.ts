import type { RoomInfo } from './sections/chat/room-info';

import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useExtensionStore } from '@/lib/plugins/extension-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MobileSidebar from './mobile-sidebar.vue';
import Sidebar from './sidebar.vue';

const labels = ['助手', '我的团队', '工作台', '资产中心', '成员与团队'];
const onNavClick = vi.fn();
const props = {
  activeSection: 'models',
  countMap: { 'my-workbench': 3 },
  sectionsWithNotifications: new Set<string>(),
  onNavClick,
  mode: 'embedded' as const,
};

/** 可访问的按钮（等价 `getByRole('button', { name })`：`hidden` 容器里的不算）。 */
function buttons(name: string, root: ParentNode = document): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('button')].filter(
    (button) =>
      button.getAttribute('aria-label') === name && !button.closest('[hidden]'),
  );
}

function button(name: string, root: ParentNode = document): HTMLElement {
  const found = buttons(name, root)[0];
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  useAgentTeamsStore.setState({
    userLevel: 3,
    taskBoardVisible: true,
    classicNavigation: false,
    settingsOpen: false,
  });
  useExtensionStore.getState().clear();
  useExtensionStore.getState().add('menuItems', 'monitor', {
    id: 'dashboard',
    label: '监控面板',
    target: { type: 'plugin-route', routeId: 'dashboard' },
  });
});
afterEach(cleanup);

describe('compact workspace navigation', () => {
  it('keeps Tracing in the workbench even before collection is configured', () => {
    mountBody(Sidebar, {
      ...props,
      activeSection: 'tracing',
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    const tracing = button('Tracing');
    expect(tracing.getAttribute('aria-current')).toBe('page');
    expect(button('工作台').getAttribute('aria-expanded')).toBe('true');
    userClick(tracing);
    expect(onNavClick).toHaveBeenCalledWith('tracing');
  });

  it('separates assistants and my teams while keeping management groups', async () => {
    mountBody(Sidebar, {
      ...props,
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    const nav = must('nav[aria-label="主要功能"]');
    expect(
      [...nav.querySelectorAll('[data-nav-group]')].map((item) =>
        item.getAttribute('aria-label'),
      ),
    ).toEqual(labels);
    expect(button('资产中心', nav).getAttribute('aria-expanded')).toBe('true');
    expect(buttons('监控面板')).toHaveLength(0);
    userClick(button('工作台', nav));
    expect(onNavClick).not.toHaveBeenCalled();
    await nextTick();
    userClick(button('待你处理', nav));
    expect(onNavClick).toHaveBeenCalledWith('my-workbench');
    userClick(button('设置'));
    expect(useAgentTeamsStore.getState().settingsOpen).toBe(true);
  });

  it('keeps the same five destinations in the mobile drawer', async () => {
    mountBody(MobileSidebar, { ...props, open: true, onClose: vi.fn() });
    const nav = must('nav[aria-label="主要功能"]');
    expect(nav.querySelectorAll('[data-nav-group]')).toHaveLength(5);
    for (const label of labels) {
      expect(buttons(label, nav)).toHaveLength(1);
    }
    userClick(button('成员与团队', nav));
    expect(onNavClick).not.toHaveBeenCalled();
    await nextTick();
    userClick(button('团队与Agent', nav));
    expect(onNavClick).toHaveBeenCalledWith('team-agents');
  });

  it('marks the parent menu for deep-linked work and asset pages when collapsed', async () => {
    const view = mountBody(Sidebar, {
      ...props,
      activeSection: 'coding-runs',
      collapsed: true,
      onToggleCollapse: vi.fn(),
    });
    expect(button('工作台').getAttribute('aria-current')).toBe('page');
    await view.setProps({ activeSection: 'knowledge' });
    expect(button('资产中心').getAttribute('aria-current')).toBe('page');
  });

  it('expands and collapses asset pages in the left menu without navigation', async () => {
    mountBody(Sidebar, {
      ...props,
      activeSection: 'chat',
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    const assets = button('资产中心');
    expect(assets.getAttribute('aria-expanded')).toBe('false');
    expect(buttons('模型')).toHaveLength(0);
    userClick(assets);
    await nextTick();
    expect(assets.getAttribute('aria-expanded')).toBe('true');
    expect(buttons('模型')).toHaveLength(1);
    userClick(button('工具'));
    expect(onNavClick).toHaveBeenCalledWith('tools');
    userClick(assets);
    await nextTick();
    expect(assets.getAttribute('aria-expanded')).toBe('false');
    expect(buttons('工具')).toHaveLength(0);
  });

  it('expands the icon rail before exposing a group rather than navigating to its first page', async () => {
    const expand = vi.fn();
    mountBody(Sidebar, { ...props, collapsed: true, onToggleCollapse: expand });
    userClick(button('资产中心'));
    await nextTick();
    expect(expand).toHaveBeenCalledOnce();
    expect(onNavClick).not.toHaveBeenCalled();
    expect(buttons('工具')).toHaveLength(0);
  });

  it('hides privileged member pages from Team accounts and selects a deep-linked child', () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    mountBody(Sidebar, {
      ...props,
      activeSection: 'team-agents',
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    expect(button('团队与Agent').getAttribute('aria-current')).toBe('page');
    expect(buttons('用户')).toHaveLength(0);
    expect(buttons('Managers')).toHaveLength(0);
  });

  it('opens the existing Leader DM from the assistant entry for a Team user', () => {
    useAgentTeamsStore.setState({ userLevel: 2 });
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    const leader: RoomInfo = {
      id: '!leader:test',
      name: '设计团队助手',
      type: 'manager',
      agentRole: 'leader',
      members: [],
      access: 'joined',
    };
    useRoomMetaStore.setState({ activeRoomId: leader.id });
    mountBody(Sidebar, {
      ...props,
      agentRooms: [leader],
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    userClick(button('助手'));
    expect(onNavClick).toHaveBeenCalledWith('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(leader.id);
  });

  it('leaves the remembered selection to ChatSection instead of forcing a default DM', () => {
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    useRoomMetaStore.setState({ activeRoomId: null });
    mountBody(Sidebar, {
      ...props,
      agentRooms: [],
      collapsed: false,
      onToggleCollapse: vi.fn(),
    });
    userClick(button('助手'));
    expect(onNavClick).toHaveBeenCalledWith('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBeNull();
  });
});
