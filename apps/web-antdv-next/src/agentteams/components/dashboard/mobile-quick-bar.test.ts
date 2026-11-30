import { nextTick } from 'vue';

import {
  cleanup,
  mountBody,
  must,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRouterBridgeForTests, getHash } from '@/core/router-bridge';
import { __resetSessionForTests } from '@/core/session';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useSectionStore } from '@/lib/section-store';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MobileQuickBar from './mobile-quick-bar.vue';

afterEach(() => {
  cleanup();
  useSectionStore.getState().setActiveSection('chat');
  __resetRouterBridgeForTests();
});

/**
 * 造「等我」计数用 Matrix 邀请：selectPendingTally 里 invites 就是 map 的
 * 键数，和 usePendingTally 走的同一个 selector（不在测试里另拼口径）。
 */
function setPendingCount(count: number): void {
  const invites: Record<string, { roomId: string; sender: string }> = {};
  for (let i = 0; i < count; i++) {
    invites[`!r${i}:x`] = { roomId: `!r${i}:x`, sender: '@agent:x' };
  }
  useInviteStore.setState({ invites });
}

function button(label: string): HTMLElement {
  const found = [
    ...must('nav[aria-label="快捷导航"]').querySelectorAll<HTMLElement>(
      'button',
    ),
  ].find((item) => item.querySelector('.leading-tight')?.textContent === label);
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

describe('MobileQuickBar（C-6 移动端底部常驻栏）', () => {
  beforeEach(async () => {
    __resetSessionForTests();
    useAgentTeamsStore.setState({ userLevel: 3 });
    useHitlInboxStore.setState({ confirmations: {}, pendingChatRoomId: null });
    useInviteStore.setState({ invites: {} });
    useRoomMetaStore.setState({ meta: {} });
    // 原版 `window.location.hash = ''`：从模块外的宿主首页开始。
    await setupTestRouter('/');
  });

  it('窄屏三项常驻：等我 / 空间 / 搜索', () => {
    mountBody(MobileQuickBar);
    expect(must('nav[aria-label="快捷导航"]')).toBeTruthy();
    expect(button('待处理')).toBeTruthy();
    expect(button('助手')).toBeTruthy();
    expect(button('搜索')).toBeTruthy();
  });

  it('计数为 0 不显示徽标', () => {
    setPendingCount(0);
    mountBody(MobileQuickBar);
    expect(button('待处理').textContent?.trim()).toBe('待处理');
  });

  it('计数为 3 原样显示', () => {
    setPendingCount(3);
    mountBody(MobileQuickBar);
    expect(button('待处理').textContent).toContain('3');
  });

  it('计数 120 收成 99+', () => {
    setPendingCount(120);
    mountBody(MobileQuickBar);
    expect(button('待处理').textContent).toContain('99+');
    expect(button('待处理').textContent).not.toContain('120');
  });

  it('点「等我」只写 hash：#workbench/me', async () => {
    mountBody(MobileQuickBar);
    userClick(button('待处理'));
    await flushRouter();
    expect(getHash()).toBe('#workbench/me');
  });

  it('点「空间」只写 hash：#workbench/space', async () => {
    mountBody(MobileQuickBar);
    userClick(button('助手'));
    await flushRouter();
    expect(getHash()).toBe('#workbench/space');
  });

  it('当前分区那一项带 aria-current="page"，其余不带', async () => {
    useSectionStore.getState().setActiveSection('my-workbench');
    mountBody(MobileQuickBar);
    await nextTick();
    expect(button('待处理').getAttribute('aria-current')).toBe('page');
    expect(button('助手').hasAttribute('aria-current')).toBe(false);
    expect(button('搜索').hasAttribute('aria-current')).toBe(false);
  });

  it('点「搜索」回调打开命令面板，不动 hash', async () => {
    const onSearch = vi.fn();
    mountBody(MobileQuickBar, { onSearch });
    userClick(button('搜索'));
    await flushRouter();
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(getHash()).toBe('');
  });
});
