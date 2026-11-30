/**
 * 宿主模式的菜单徽标：把原版侧栏的未读数字 / 红点写到宿主（Vben）自己的菜单上。
 * 独立模式由 `standalone-layout.vue` 负责，这里给宿主布局用——在布局里挂一个
 * 无界面组件（缺省导出），或在布局的 setup 里直接调 `useHostNavBadges()`。
 *
 * 做法：store 里的菜单就是全集（宿主模式的可见性由后端菜单授权决定，这里不裁剪）；
 * `applyNavBadges()` 对本模块的菜单项是幂等重写，所以每次都拿 store 里现有的菜单
 * 算一遍，只有徽标真的变了才写回。宿主重新生成菜单（切租户、刷新权限）后自动跟上；
 * 菜单里没有本模块的页面时一次都不写。
 */
import type { MenuRecordRaw } from '@vben/types';

import { computed, defineComponent, onBeforeUnmount, toRaw, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { useAccessStore } from '@vben/stores';

import { useAccess } from '@/core/access';
import { effectiveSection, sectionOfRoute } from '@/core/router-bridge';
import { acquireRuntime } from '@/core/runtime';
import { AT_HOST_MENU_PREFIX, pageBySection } from '@/routes';

import { applyNavBadges, restoreChatRoom, useNavBadges } from './nav-badges';
import { isMenuItemClick } from './standalone-menu';

export interface HostNavBadgesOptions {
  /**
   * 在宿主自己的页面上也保持徽标更新：布局存活期间一直占用运行时（轮询与 Matrix
   * 长轮询常驻）。缺省 false——只有打开着本模块页面时徽标才有数，与原版侧栏只在
   * Dashboard 里可见一致。只在调用时读一次。
   */
  holdRuntime?: boolean;
  /** 点「助手」菜单后恢复上次所在的会话（原版侧栏行为）。缺省 true，只在调用时读一次。 */
  restoreChat?: boolean;
}

function sameBadges(
  a: readonly MenuRecordRaw[],
  b: readonly MenuRecordRaw[],
): boolean {
  if (a.length !== b.length) return false;
  return a.every((menu, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      menu.badge === other.badge &&
      menu.badgeType === other.badgeType &&
      menu.badgeVariants === other.badgeVariants &&
      sameBadges(menu.children ?? [], other.children ?? [])
    );
  });
}

/** 在宿主布局的 setup 里调用；随布局卸载自动收尾。 */
export function useHostNavBadges(options: HostNavBadgesOptions = {}): void {
  const { holdRuntime = false, restoreChat = true } = options;

  const accessStore = useAccessStore();
  const route = useRoute();
  const router = useRouter();
  const { level } = useAccess();
  const { agentRooms, countMap, sectionsWithNotifications } = useNavBadges();

  if (holdRuntime) onBeforeUnmount(acquireRuntime());

  const activeSection = computed(() => {
    const section = sectionOfRoute(route);
    return section === null ? null : effectiveSection(section, level.value);
  });

  watch(
    [
      () => accessStore.accessMenus,
      countMap,
      sectionsWithNotifications,
      activeSection,
    ],
    ([menus, counts, notified, active]) => {
      const current = toRaw(menus);
      const next = applyNavBadges(current, {
        activeSection: active,
        countMap: counts,
        sectionsWithNotifications: notified,
      });
      if (!sameBadges(current, next)) accessStore.setAccessMenus(next);
    },
    { immediate: true },
  );

  if (!restoreChat) return;

  // 「助手」菜单项的地址：后端菜单下是 `/agentteams/menu/chat`，静态菜单下是规范路径。
  const chatHrefs = [pageBySection('chat')?.path, `${AT_HOST_MENU_PREFIX}/chat`]
    .filter((path) => path !== undefined)
    .map((path) => router.options.history.createHref(path));

  function handleDocumentClick(event: MouseEvent): void {
    if (!chatHrefs.some((href) => isMenuItemClick(event, href))) return;
    // 捕获阶段先于菜单项自己的点击处理；推迟到它完成跳转之后再恢复。
    setTimeout(() => restoreChatRoom(agentRooms.value), 0);
  }

  document.addEventListener('click', handleDocumentClick, true);
  onBeforeUnmount(() => {
    document.removeEventListener('click', handleDocumentClick, true);
  });
}

/** 无界面组件：放进宿主布局的任意插槽即可（见 `layouts/basic.vue`）。 */
export default defineComponent({
  name: 'AgentTeamsHostNavBadges',
  props: {
    holdRuntime: { default: false, type: Boolean },
    restoreChat: { default: true, type: Boolean },
  },
  setup(props) {
    useHostNavBadges({
      holdRuntime: props.holdRuntime,
      restoreChat: props.restoreChat,
    });
    return () => null;
  },
});
