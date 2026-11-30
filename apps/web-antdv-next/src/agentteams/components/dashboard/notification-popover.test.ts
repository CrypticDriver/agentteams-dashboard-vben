import type { NewNotification } from '@/lib/notification-store';

import {
  cleanup,
  mountBody,
  must,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRouterBridgeForTests, getHash } from '@/core/router-bridge';
import { __resetSessionForTests } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useNotificationStore } from '@/lib/notification-store';
import { useSectionStore } from '@/lib/section-store';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import NotificationPopover from './notification-popover.vue';

/**
 * C-1「通知点击直达上下文」的验收：通知不只是被读掉，还要把用户带到
 * 发出这条通知的房间 / 资源分区。跳转本身只写 hash（转写后是路由桥的虚拟
 * hash），解析交给路由桥，所以这里断言到 `getHash()` 即可。
 */

function pushNotification(notification: NewNotification) {
  useNotificationStore.getState().addNotification(notification);
}

function itemButton(pattern: RegExp): HTMLElement {
  const found = queryAll('[data-slot="popover-content"] button').find((item) =>
    pattern.test(item.textContent ?? ''),
  );
  if (!found) throw new Error(`找不到通知：${pattern}`);
  return found;
}

async function openPopover() {
  mountBody(NotificationPopover);
  await settle(0);
  userClick(must('button[aria-label$="条未读）"]'));
  await settle();
}

async function openPopoverAndClick(titlePattern: RegExp) {
  await openPopover();
  userClick(itemButton(titlePattern));
  await flushRouter();
}

afterEach(() => {
  cleanup();
  useNotificationStore.setState({ notifications: [] });
  __resetRouterBridgeForTests();
});

describe('NotificationPopover（C-1 通知点击直达上下文）', () => {
  beforeEach(async () => {
    __resetSessionForTests();
    useAgentTeamsStore.setState({ userLevel: 3 });
    useSectionStore.setState({ activeSection: 'overview' });
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    await setupTestRouter('/agentteams/workbench/me');
  });

  it('起点：路由桥的虚拟 hash 是 #workbench/me', () => {
    expect(getHash()).toBe('#workbench/me');
  });

  it('带房间定位的通知：跳房间深链并标记已读', async () => {
    pushNotification({
      type: 'warning',
      title: '干预请求已超时',
      message: '「泳道维度？」在 30 分钟内未获答复。',
      origin: 'system',
      roomId: '!roomA:hs.example',
    });

    await openPopoverAndClick(/干预请求已超时/);

    // 原版落在 `#workbench/space/!roomA:hs.example`；路由桥把房间交给
    // pendingChatRoomId 后去掉已消费的房间参数（与原版外壳的 hash 同步一致）。
    expect(useSectionStore.getState().activeSection).toBe('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!roomA:hs.example',
    );
    expect(useNotificationStore.getState().notifications[0]?.read).toBe(true);
  });

  it('只有 actionUrl 的通知：跳到该分区深链', async () => {
    pushNotification({
      type: 'info',
      title: 'Worker "coder" 状态变更',
      message: 'Running → Failed',
      origin: 'system',
      actionUrl: '#console/resources/workers',
    });

    await openPopoverAndClick(/Worker "coder" 状态变更/);

    expect(getHash()).toBe('#console/resources/team-agents?tab=agents');
    expect(useSectionStore.getState().activeSection).toBe('team-agents');
  });

  it('房间定位优先于 actionUrl：干预通知要回到房间，不是资源 tab', async () => {
    pushNotification({
      type: 'error',
      title: '审批超时',
      message: '浏览器审批未响应',
      roomId: '!roomB:hs.example',
      actionUrl: '#console/resources/managers',
    });

    await openPopoverAndClick(/审批超时/);

    expect(useSectionStore.getState().activeSection).toBe('chat');
    expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
      '!roomB:hs.example',
    );
  });

  it('没有跳转上下文的通知：只标记已读，不动 URL', async () => {
    pushNotification({
      type: 'success',
      title: '团队已删除',
      message: '团队 "agents" 已删除',
    });

    await openPopoverAndClick(/团队已删除/);

    expect(getHash()).toBe('#workbench/me');
    expect(useNotificationStore.getState().notifications[0]?.read).toBe(true);
  });

  it('可跳转的通知给出「查看上下文」提示，普通通知没有', async () => {
    pushNotification({
      type: 'warning',
      title: '可跳转',
      message: '有房间定位',
      roomId: '!roomC:hs.example',
    });
    pushNotification({ type: 'info', title: '不可跳转', message: '纯提示' });

    await openPopover();
    const jumpable = itemButton(/有房间定位/);
    const plain = itemButton(/纯提示/);

    expect(jumpable.textContent).toContain('查看上下文');
    expect(plain.textContent).not.toContain('查看上下文');
  });
});
