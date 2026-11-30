import { watch } from 'vue';

import {
  effectiveSection,
  getHash,
  isKnownSection as isRouteSection,
} from '@/core/router-bridge';
import { getSessionAdapter } from '@/core/session';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { resolveHash } from '@/lib/nav-hash';
import { isPluginSectionId } from '@/lib/plugins/types';
import { useSectionStore } from '@/lib/section-store';

import { navItems, STORAGE_KEY } from './nav-items';

/**
 * Active section resolution for the Workbench IA.
 *
 * The store keeps flat section ids ('chat', 'tasks', plugin routes, …); the
 * URL carries layered hashes (`#workbench/space/<roomId>`,
 * `#console/resources/workers`, …). Legacy flat hashes (#chat, #workers…)
 * resolve through the compat table and are normalized in place via
 * history.replaceState, so old bookmarks keep working without polluting the
 * history stack (PRD §5.4). Plugin routes keep their flat
 * `plugin-route:<pluginId>/<routeId>` form.
 *
 * 转写后 hash 是 `@/core/router-bridge` 的虚拟 hash（由当前路由推出）：hash ↔
 * store 的双向同步、旧 hash 的归一化（别名路由重定向）、未知 hash 回到助手都
 * 由路由桥完成，这里只保留首次解析、`setActiveSection` 与本地持久化。
 */

function isKnownSection(hash: string): boolean {
  if (navItems.some((n) => n.id === hash)) return true;
  return isPluginSectionId(hash);
}

/** Apply a resolved hash's deep-link payload (room id) to the target store. */
function applyDeepLinks(resolved: ReturnType<typeof resolveHash>): void {
  if (
    (resolved?.section === 'chat' || resolved?.section === 'my-teams') &&
    resolved.roomId
  ) {
    useHitlInboxStore.getState().setPendingChatRoomId(resolved.roomId);
  }
}

function resolveInitialSection(): string {
  const hash = getHash().slice(1);
  if (hash) {
    const resolved = resolveHash(hash, isKnownSection);
    if (resolved) {
      applyDeepLinks(resolved);
      // 等级不足的页面按外壳的回退呈现（路由桥同口径）。
      return effectiveSection(resolved.section, getSessionAdapter().getLevel());
    }
    // 原版没有分层 hash 的页面（文件）虚拟 hash 就是 section id；它有独立路由，
    // 刷新要留在原页（路由桥 `hashToLocation` 同口径）。
    const flat = hash.split('?')[0] ?? '';
    if (isRouteSection(flat)) {
      return effectiveSection(flat, getSessionAdapter().getLevel());
    }
  }

  // The product root always opens the user's assistant. Explicit deep links
  // above still restore a tool page or a particular conversation.
  return 'chat';
}

// Initial resolution must run once per app lifetime. TasksSection (and any
// future caller) remounts useActiveSection whenever its section mounts; a
// remount re-reads the URL hash, which still holds the PREVIOUS section in
// the same-commit path (chat→tasks bypasses AnimatePresence, so the section
// component mounts before the shell's hash-sync effect writes the layered
// hash). That re-read clobbered the fresh 'tasks' selection straight back to
// 'chat' — the operator-visible "click 任务看板 first time does nothing" bug.
let initialResolutionDone = false;

/** Test seam: reset the once-guard so each test gets a fresh resolution. */
export function resetInitialResolutionForTests(): void {
  initialResolutionDone = false;
}

export function useActiveSection() {
  const activeSection = useSectionStore((s) => s.activeSection);

  // Resolve the initial section once on mount (hash / localStorage / default).
  // Subsequent mounts (TasksSection etc.) keep the live store value.
  if (!initialResolutionDone) {
    initialResolutionDone = true;
    useSectionStore.getState().setActiveSection(resolveInitialSection());
  }

  const setActiveSection = (section: string) => {
    useSectionStore.getState().setActiveSection(section);
  };

  // --- Persist active section ---
  watch(
    activeSection,
    (section) => {
      try {
        localStorage.setItem(STORAGE_KEY, section);
      } catch {
        /* localStorage unavailable */
      }
    },
    { immediate: true },
  );

  return { activeSection, setActiveSection };
}
