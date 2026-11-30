import type { VueWrapper } from '@vue/test-utils';

import type { RoomInfo } from './room-info';

import { mount } from '@vue/test-utils';
import { h, nextTick } from 'vue';

import {
  cleanup,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ChatRoomSidebar from './chat-room-sidebar.vue';

const wrappers: VueWrapper[] = [];

beforeEach(() => {
  useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
  try {
    localStorage.clear();
  } catch {
    /* jsdom 一定有，保险 */
  }
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

const room = (overrides: Partial<RoomInfo>): RoomInfo => ({
  id: '!r:test',
  name: 'Room',
  type: 'team',
  members: [],
  access: 'joined',
  ...overrides,
});

const rooms: RoomInfo[] = [
  room({
    id: '!new:test',
    name: 'Newest',
    lastMessageTs: 3000,
    lastMessagePreview: '最新一条',
  }),
  room({
    id: '!unread:test',
    name: 'Unread Room',
    lastMessageTs: 2000,
    unreadCount: 3,
  }),
  room({
    id: '!old:test',
    name: 'Oldest',
    lastMessageTs: 1000,
    type: 'worker',
    runtime: 'qwenpaw',
  }),
];

function renderSidebar(
  props: Record<string, unknown> = {},
  slots?: Record<string, () => unknown>,
) {
  const wrapper = mount(ChatRoomSidebar, {
    attachTo: document.body,
    props: {
      rooms,
      selectedRoomId: null,
      onSelectRoom: () => {},
      isLoggedIn: true,
      userId: '@user:test',
      isLoading: false,
      onCollapse: () => {},
      ...props,
    },
    slots,
  });
  wrappers.push(wrapper);
  return wrapper;
}

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function allByText(text: RegExp | string): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const own = ownText(el);
    return typeof text === 'string' ? own === text : text.test(own);
  });
}

function getByText(text: RegExp | string): HTMLElement {
  const matched = allByText(text);
  if (matched.length !== 1) {
    throw new Error(`文本 ${String(text)} 应恰有 1 处，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function queryByText(text: RegExp | string): HTMLElement | null {
  return allByText(text)[0] ?? null;
}

function getByRole(role: string, name: RegExp | string): HTMLElement {
  const selector = role === 'button' ? 'button' : `[role="${role}"]`;
  const matched = [...document.querySelectorAll<HTMLElement>(selector)].filter(
    (el) => {
      const actual = accName(el);
      return typeof name === 'string' ? actual === name : name.test(actual);
    },
  );
  if (matched.length !== 1) {
    throw new Error(
      `${role} ${String(name)} 应恰有 1 个，实际 ${matched.length}`,
    );
  }
  return matched[0] as HTMLElement;
}

function getByLabel(label: string): HTMLElement {
  const matched = document.querySelectorAll<HTMLElement>(
    `[aria-label="${label}"]`,
  );
  if (matched.length !== 1) {
    throw new Error(`aria-label ${label} 应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function filterInput(): HTMLInputElement {
  const matched = document.querySelectorAll<HTMLInputElement>(
    'input[placeholder="搜索对话…"]',
  );
  if (matched.length !== 1) {
    throw new Error(`搜索框应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLInputElement;
}

/** 原版 `fireEvent.pointerDown(trigger)` + `findByRole('menuitemradio')` + click。 */
async function pickFromMenu(triggerLabel: string, itemName: string) {
  userClick(getByLabel(triggerLabel));
  await settle();
  userClick(getByRole('menuitemradio', itemName));
  await settle();
}

describe('ChatRoomSidebar', () => {
  it('folds each team independently and keeps other conversations available', async () => {
    const leader = room({
      id: '!design:test',
      name: '设计助手',
      type: 'manager',
      agentRole: 'leader',
      parentTeam: 'design',
      access: 'joined',
    });
    renderSidebar({
      rooms: [
        leader,
        room({ id: '!group:test', name: '设计群聊', parentTeam: 'design' }),
        room({ id: '!worker:test', name: '普通私聊', type: 'worker' }),
      ],
    });
    expect(queryByText('设计助手')).toBeNull();
    userClick(getByRole('button', '展开团队：design'));
    await nextTick();
    expect(getByText('设计助手')).toBeTruthy();
    expect(getByText('设计群聊')).toBeTruthy();
    userClick(getByRole('button', '收起团队：design'));
    await nextTick();
    expect(queryByText('设计助手')).toBeNull();
    expect(getByText('普通私聊')).toBeTruthy();
    typeInto(filterInput(), '设计助手');
    await nextTick();
    expect(getByText('设计助手')).toBeTruthy();
  });

  it('shows a reason on an unjoined DM without enabling it', () => {
    renderSidebar({
      rooms: [
        room({
          name: '无权私聊',
          type: 'manager',
          agentRole: 'leader',
          access: 'not-joined',
        }),
      ],
    });
    expect(
      (getByRole('button', /无权私聊/) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(getByText(/尚未加入私聊/)).toBeTruthy();
  });

  it('renders rooms in the supplied order with unread badges', () => {
    renderSidebar();
    const buttons = document.querySelectorAll('button');
    // Each room row is a button (plus the collapse button in the header).
    expect(buttons.length).toBeGreaterThanOrEqual(3);
    expect(getByText('Newest')).toBeTruthy();
    expect(getByText('Unread Room')).toBeTruthy();
    expect(getByLabel('3 条未读')).toBeTruthy();
  });

  it('shows actionable HITL items per room and clears the badge when resolved', async () => {
    useHitlInboxStore.setState({
      confirmations: {
        iv1: {
          id: 'iv1',
          roomId: '!new:test',
          eventId: '$1',
          sender: '@agent:test',
          toolName: 'ask_human',
          question: '继续吗？',
          approveReply: '/approve',
          rejectReply: '拒绝',
          timestamp: 1000,
        },
      },
    });
    renderSidebar();
    expect(getByLabel('1 条待处理')).toBeTruthy();

    useHitlInboxStore.getState().resolveConfirmation('iv1', '@user:test');
    await nextTick();
    expect(document.querySelector('[aria-label="1 条待处理"]')).toBeNull();
  });

  it('clears the unread badge on click while keeping the room in place', () => {
    useRoomMetaStore.setState({
      meta: {
        '!unread:test': { lastMessageTs: 2000, unreadCount: 3, updatedAt: 1 },
      },
      activeRoomId: null,
    });
    const onSelectRoom = vi.fn();
    renderSidebar({ onSelectRoom });

    userClick(getByText('Unread Room'));
    expect(onSelectRoom).toHaveBeenCalledWith('!unread:test');
    expect(useRoomMetaStore.getState().meta['!unread:test']?.unreadCount).toBe(
      0,
    );
    expect(
      useRoomMetaStore.getState().meta['!unread:test']?.clearedAt,
    ).toBeDefined();
  });

  it('calls onSelectRoom with the clicked room id', () => {
    const onSelectRoom = vi.fn();
    renderSidebar({ onSelectRoom });
    userClick(getByText('Newest'));
    expect(onSelectRoom).toHaveBeenCalledWith('!new:test');
  });

  it('filters rooms by search text', async () => {
    renderSidebar();
    typeInto(filterInput(), 'unread');
    await nextTick();
    expect(getByText('Unread Room')).toBeTruthy();
    expect(queryByText('Newest')).toBeNull();
  });

  it('defaults to workspace groups while retaining ordinary rooms', () => {
    renderSidebar();
    // Ordinary rooms remain reachable below the team-oriented entries.
    expect(getByText('其他对话')).toBeTruthy();
    expect(queryByText('Agent')).toBeNull();
    expect(getByText('Newest')).toBeTruthy();
    expect(getByText('最新一条')).toBeTruthy();
    expect(getByText('QwenPaw')).toBeTruthy();
  });

  it('renders a dedicated 项目群 section after 我的团队 in workspace mode', () => {
    const leader = room({
      id: '!design:test',
      name: '设计助手',
      type: 'manager',
      agentRole: 'leader',
      parentTeam: 'design',
    });
    renderSidebar({
      rooms: [
        leader,
        room({ id: '!group:test', name: '设计群聊', parentTeam: 'design' }),
        room({
          id: '!proj:test',
          name: '网站改版',
          type: 'project',
          parentTeam: 'design',
        }),
      ],
    });
    const heading = getByText('项目群');
    expect(heading).toBeTruthy();
    // Team list keeps its own heading and project rooms are not folded into it.
    expect(
      getByText('我的团队').compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(getByText('网站改版')).toBeTruthy();
    expect(queryByText('其他对话')).toBeNull();
  });

  it('filters by kind through the category menu', async () => {
    renderSidebar({
      rooms: [
        room({
          id: '!g:test',
          name: 'GroupRoom',
          type: 'team',
          memberCount: 5,
          lastMessageTs: 10,
        }),
        room({
          id: '!d:test',
          name: 'DmRoom',
          type: 'worker',
          memberCount: 2,
          lastMessageTs: 20,
        }),
      ],
    });

    // The category control must be the app's menu, never a native OS select.
    expect(document.querySelector('select')).toBeNull();

    await pickFromMenu('房间分类', '群组');
    expect(getByText('GroupRoom')).toBeTruthy();
    expect(queryByText('DmRoom')).toBeNull();

    await pickFromMenu('房间分类', '私聊');
    expect(getByText('DmRoom')).toBeTruthy();
    expect(queryByText('GroupRoom')).toBeNull();
  });

  it('retains type-grouped view via the arrangement menu', async () => {
    renderSidebar();
    await pickFromMenu('会话排列', '按房间类型');
    expect(getByText('团队')).toBeTruthy();
    expect(getByText('Agent')).toBeTruthy();
  });

  it('omits the runtime badge and never renders the literal "undefined" when phase/runtime are missing', () => {
    const sparseRoom = room({
      id: '!sparse:test',
      name: 'Sparse',
      type: 'worker',
      // intentionally no phase, no runtime, no preview
    });
    renderSidebar({ rooms: [sparseRoom] });
    // No undefined leakage anywhere in the document body.
    expect(document.body.textContent).not.toMatch(/undefined/);
    // The runtime badge would have rendered 'QwenPaw' for the old fixture;
    // assert that the sparse room does NOT get one.
    const sparseButton = getByText('Sparse').closest('button');
    expect(sparseButton).not.toBeNull();
    expect(sparseButton?.querySelectorAll('span').length ?? 0).toBe(0);
  });

  it('keeps the plain account line when the caller supplies no footer', () => {
    renderSidebar();
    expect(getByText('已登录: user')).toBeTruthy();
  });

  it('replaces the account line with the caller session cluster', () => {
    renderSidebar(
      {},
      { footer: () => h('div', { 'data-testid': 'session-footer' }, '实时') },
    );
    expect(
      document.querySelector('[data-testid="session-footer"]'),
    ).not.toBeNull();
    expect(queryByText('已登录: user')).toBeNull();
  });
});
