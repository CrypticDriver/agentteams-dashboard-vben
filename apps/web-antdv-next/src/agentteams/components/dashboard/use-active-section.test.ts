import {
  __resetRouterBridgeForTests,
  getHash,
  setHash,
} from '@/core/router-bridge';
import { __resetSessionForTests } from '@/core/session';
import { cleanup, renderComposable } from '@/hooks/test-utils';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useSectionStore } from '@/lib/section-store';
import { flushRouter, setupTestRouter } from '@/shell/test-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { STORAGE_KEY } from './nav-items';
import {
  resetInitialResolutionForTests,
  useActiveSection,
} from './use-active-section';

/**
 * 原版用例直接改 `window.location.hash` 再挂 hook；转写后 hash 是路由桥的虚拟
 * hash，所以「地址栏带着某个 hash 进来」= 以对应路由地址建路由，「旧扁平 hash」
 * = 走别名路由或 `setHash()`（等价 `window.location.hash = x`），归一化结果用
 * `getHash()` 断言（原版断言 `history.replaceState` 的入参）。
 */
describe('useActiveSection', () => {
  beforeEach(() => {
    resetInitialResolutionForTests();
    __resetSessionForTests();
    useAgentTeamsStore.setState({ userLevel: 3 });
    useSectionStore.setState({ activeSection: 'overview' });
    useHitlInboxStore.setState({ pendingChatRoomId: null });
    localStorage.clear();
  });

  // Unmount hooks between tests: a lingering hook's persist watcher re-fires
  // on the next test's beforeEach setState.
  afterEach(cleanup);

  afterEach(() => {
    __resetRouterBridgeForTests();
    localStorage.clear();
  });

  describe('initial active section', () => {
    it('defaults to the collaboration space when no hash or localStorage is set', async () => {
      await setupTestRouter('/');
      expect(getHash()).toBe('');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
    });

    it('resolves the layered space hash (PRD §5.3)', async () => {
      await setupTestRouter('/agentteams/workbench/space');
      expect(getHash()).toBe('#workbench/space');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
    });

    it('刷新没有分层 hash 的页面（文件）留在原页', async () => {
      const router = await setupTestRouter(
        '/agentteams/console/resources/files',
      );
      expect(getHash()).toBe('#files');
      const { result } = renderComposable(() => useActiveSection());
      await flushRouter();
      expect(result.activeSection.value).toBe('files');
      expect(router.currentRoute.value.path).toBe(
        '/agentteams/console/resources/files',
      );
    });

    it('等级不足时直接打开文件页回退到成员与团队', async () => {
      useAgentTeamsStore.setState({ userLevel: 1 });
      await setupTestRouter('/agentteams/console/resources/files');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('resources');
    });

    it('resolves a legacy flat hash and normalizes the URL in place', async () => {
      const router = await setupTestRouter('/');
      setHash('#workers');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('team-agents');
      expect(getHash()).toBe('#console/resources/team-agents?tab=agents');
      expect(router.currentRoute.value.fullPath).toBe(
        '/agentteams/console/resources/team-agents?tab=agents',
      );
    });

    it('normalizes the legacy workers address through the alias route', async () => {
      await setupTestRouter('/agentteams/console/resources/workers');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('team-agents');
      expect(getHash()).toBe('#console/resources/team-agents?tab=agents');
    });

    it('normalizes #teams to the merged page teams tab', async () => {
      await setupTestRouter('/');
      setHash('#teams');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('team-agents');
      expect(getHash()).toBe('#console/resources/team-agents?tab=teams');
    });

    it('normalizes #chat to the layered space hash', async () => {
      await setupTestRouter('/');
      setHash('#chat');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
      expect(getHash()).toBe('#workbench/space');
    });

    it('keeps layered deep-link hashes untouched in the URL', async () => {
      await setupTestRouter('/');
      setHash('#workbench/space/!room:example.org');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
      expect(useHitlInboxStore.getState().pendingChatRoomId).toBe(
        '!room:example.org',
      );
    });

    it('routes the legacy grouped hash through to the fallback default', async () => {
      // Unknown grouped hashes were never a supported surface; they fall
      // through to the collaboration-space default.
      await setupTestRouter('/');
      setHash('#overview/overview');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
    });

    it('opens the assistant at the product root even after visiting a tool page', async () => {
      await setupTestRouter('/');
      localStorage.setItem(STORAGE_KEY, 'teams');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
    });

    it('falls back to chat when hash is invalid', async () => {
      await setupTestRouter('/');
      setHash('#unknown-section');
      await flushRouter();
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('chat');
    });

    it('does not clobber the URL hash with the stale pre-resolution default', async () => {
      // Regression: the hash-sync effect used to write the closure-captured
      // initial value ('overview') during the mount effect flush, racing the
      // resolved section and bouncing the user back to overview.
      await setupTestRouter('/agentteams/workbench/tasks');
      const { result } = renderComposable(() => useActiveSection());
      await flushRouter();
      expect(result.activeSection.value).toBe('tasks');
      expect(getHash()).toBe('#workbench/tasks');
    });

    it('opens a resource child page and preserves its deep link on mount', async () => {
      await setupTestRouter('/agentteams/console/resources/humans');
      const { result } = renderComposable(() => useActiveSection());
      await flushRouter();
      expect(result.activeSection.value).toBe('humans');
      expect(getHash()).toBe('#console/resources/humans');
    });
  });

  describe('remount keeps the live selection', () => {
    it('does not roll the selection back when the hook remounts (chat→tasks revert bug)', async () => {
      // Root cause of "click 任务看板 first time does nothing": TasksSection
      // remounts useActiveSection in the same commit as the selection change;
      // the old mount effect re-read the still-stale space hash and clobbered
      // the fresh 'tasks' selection back. The once-guard keeps the live value.
      await setupTestRouter('/agentteams/workbench/space');
      const first = renderComposable(() => useActiveSection());
      expect(first.result.activeSection.value).toBe('chat');
      first.result.setActiveSection('tasks');
      expect(useSectionStore.getState().activeSection).toBe('tasks');

      // Same-commit window: the navigation has not landed yet, so the hash
      // still says the space hash.
      expect(getHash()).toBe('#workbench/space');

      const second = renderComposable(() => useActiveSection());
      expect(second.result.activeSection.value).toBe('tasks');
      expect(useSectionStore.getState().activeSection).toBe('tasks');
    });
  });

  describe('setActiveSection', () => {
    it('writes the canonical layered hash for team-agents', async () => {
      await setupTestRouter('/agentteams/workbench/space');
      const { result } = renderComposable(() => useActiveSection());
      result.setActiveSection('team-agents');
      await flushRouter();
      expect(getHash()).toBe('#console/resources/team-agents');
    });

    it('writes the canonical layered hash for the collaboration space', async () => {
      await setupTestRouter('/agentteams/workbench/tasks');
      const { result } = renderComposable(() => useActiveSection());
      expect(result.activeSection.value).toBe('tasks');
      result.setActiveSection('chat');
      await flushRouter();
      expect(getHash()).toBe('#workbench/space');
    });

    it('writes plain section hash for unmapped ids (fallback)', async () => {
      await setupTestRouter('/agentteams/workbench/space');
      const { result } = renderComposable(() => useActiveSection());
      result.setActiveSection('plugin-route:foo/bar');
      await flushRouter();
      expect(getHash()).toBe('#plugin-route:foo/bar');
    });

    it('persists active section to localStorage', async () => {
      await setupTestRouter('/agentteams/workbench/tasks');
      const { result } = renderComposable(() => useActiveSection());
      result.setActiveSection('chat');
      await flushRouter();
      expect(localStorage.getItem(STORAGE_KEY)).toBe('chat');
    });
  });
});
