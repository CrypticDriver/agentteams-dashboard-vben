import type { RoomInfo } from './room-info';

import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ConversationSwitcher from './conversation-switcher.vue';

afterEach(cleanup);

const leader = (team: string): RoomInfo => ({
  id: `!${team}:test`,
  name: `${team}助手`,
  type: 'manager',
  agentRole: 'leader',
  parentTeam: team,
  members: [],
  access: 'joined',
});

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

function allByText(text: string, root: ParentNode = document.body) {
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (el) => ownText(el) === text,
  );
}

function getByText(text: string, root: ParentNode = document.body) {
  const matched = allByText(text, root);
  if (matched.length !== 1) {
    throw new Error(`文本 ${text} 应恰有 1 处，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function byRole(role: string, name?: RegExp | string): HTMLElement[] {
  const selector =
    role === 'button' ? 'button, [role="button"]' : `[role="${role}"]`;
  return [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => {
    if (name === undefined) return true;
    const actual = accName(el);
    return typeof name === 'string' ? actual === name : name.test(actual);
  });
}

function getByRole(role: string, name?: RegExp | string): HTMLElement {
  const matched = byRole(role, name);
  if (matched.length !== 1) {
    throw new Error(
      `${role} ${String(name)} 应恰有 1 个，实际 ${matched.length}`,
    );
  }
  return matched[0] as HTMLElement;
}

/** 原版 `fireEvent.pointerDown(trigger)` + `findByRole`：点开菜单并等弹层挂载。 */
async function openMenu(name?: string) {
  userClick(getByRole('button', name));
  await settle();
}

describe('team switcher', () => {
  it('opens the team collaboration room directly and returns to the assistant', async () => {
    const assistant = leader('design');
    const group: RoomInfo = {
      id: '!design-group:test',
      name: 'design团队房间',
      type: 'team',
      parentTeam: 'design',
      members: [],
    };
    const onSelectRoom = vi.fn();
    const wrapper = mountBody(ConversationSwitcher, {
      rooms: [assistant, group],
      selectedRoomId: assistant.id,
      attention: {},
      onSelectRoom,
    });
    userClick(getByRole('button', '团队协作'));
    expect(onSelectRoom).toHaveBeenLastCalledWith(group.id);
    await wrapper.setProps({ selectedRoomId: group.id });
    await nextTick();
    userClick(getByRole('button', '团队助手'));
    expect(onSelectRoom).toHaveBeenLastCalledWith(assistant.id);
  });

  it('does not offer an unjoined assistant from the team room', () => {
    const group: RoomInfo = {
      id: '!design-group:test',
      name: 'design群聊',
      type: 'team',
      parentTeam: 'design',
      members: [],
    };
    mountBody(ConversationSwitcher, {
      rooms: [{ ...leader('design'), access: 'not-joined' }, group],
      selectedRoomId: group.id,
      attention: {},
      onSelectRoom: vi.fn(),
    });
    expect(byRole('button', '团队助手')).toHaveLength(0);
  });

  it('shows a single team without an unnecessary menu', () => {
    const room = leader('design');
    mountBody(ConversationSwitcher, {
      rooms: [room],
      selectedRoomId: room.id,
      attention: {},
      onSelectRoom: vi.fn(),
    });
    expect(getByText('design')).toBeTruthy();
    expect(byRole('button')).toHaveLength(0);
  });

  it('switches between teams and distinguishes task attention from unread messages', async () => {
    const design = leader('design');
    const dev = leader('dev');
    const onSelectRoom = vi.fn();
    mountBody(ConversationSwitcher, {
      rooms: [design, { ...dev, unreadCount: 20 }],
      selectedRoomId: design.id,
      attention: { [dev.id]: { confirmation: 1, review: 2, failed: 3 } },
      onSelectRoom,
    });
    expect(
      document.querySelectorAll('[aria-label="其他团队 6 项待处理"]'),
    ).toHaveLength(1);
    await openMenu('切换团队，当前：design');
    const item = getByRole('menuitemradio', /dev/);
    for (const text of ['待确认 1', '待验收 2', '失败 3']) {
      expect(getByText(text, item)).toBeTruthy();
    }
    expect(allByText('20', item)).toHaveLength(0);
    userClick(item);
    expect(onSelectRoom).toHaveBeenCalledWith(dev.id);
  });

  it('falls back to a team group instead of opening an unjoined Leader DM', async () => {
    const blocked = { ...leader('dev'), access: 'not-joined' as const };
    const group: RoomInfo = {
      id: '!dev-group:test',
      name: 'dev群聊',
      type: 'team',
      parentTeam: 'dev',
      members: [],
      access: 'joined',
    };
    const onSelectRoom = vi.fn();
    mountBody(ConversationSwitcher, {
      rooms: [leader('design'), blocked, group],
      selectedRoomId: null,
      attention: {},
      onSelectRoom,
    });
    await openMenu();
    userClick(getByRole('menuitemradio', 'dev'));
    expect(onSelectRoom).toHaveBeenCalledWith(group.id);
  });

  it('disables a team with no accessible conversation and explains why', async () => {
    const onSelectRoom = vi.fn();
    mountBody(ConversationSwitcher, {
      rooms: [leader('design'), { ...leader('dev'), access: 'not-joined' }],
      selectedRoomId: null,
      attention: {},
      onSelectRoom,
    });
    await openMenu();
    const item = getByRole('menuitemradio', /dev.*尚未加入私聊/);
    expect(Object.hasOwn(item.dataset, 'disabled')).toBe(true);
    userClick(item);
    await settle();
    expect(onSelectRoom).not.toHaveBeenCalled();
  });

  it('reports unavailable task data instead of showing stale counts as current', async () => {
    mountBody(ConversationSwitcher, {
      rooms: [leader('design'), leader('dev')],
      selectedRoomId: null,
      attention: { '!dev:test': { confirmation: 1, review: 2, failed: 3 } },
      pending: '任务数据待更新',
      onSelectRoom: vi.fn(),
    });
    await openMenu();
    expect(allByText('任务数据待更新')).toHaveLength(2);
    expect(allByText('待验收 2')).toHaveLength(0);
  });
});
