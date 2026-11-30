import type { NavArea } from '@/lib/nav-hash';

import type { ComputedRef, MaybeRefOrGetter } from 'vue';

import type { DeploymentMode, NavItem } from './nav-items';

import { computed, toValue } from 'vue';

import {
  isNavItemVisible,
  legacyNavGroups,
  navAreas,
  navGroups,
  navItems,
} from './nav-items';

/**
 * Sidebar section grouping for the two navigation modes (PRD §5.2 / §5.4):
 *
 * - Workbench (default): two areas — 工作台 (workbench) and 控制台
 *   (console) — each subdivided into labelled groups.
 * - Classic (classicNavigation on): the v1.x flat 基础/运行时/资源中心
 *   grouping, kept for one release cycle as a migration aid.
 */

export interface NavGroupSection {
  key: string;
  label: string;
  items: NavItem[];
}

export interface NavAreaSection {
  key: string;
  label: null | string;
  groups: NavGroupSection[];
}

export function useNavSections(
  mode: MaybeRefOrGetter<DeploymentMode | null | undefined>,
  taskBoardVisible: MaybeRefOrGetter<boolean>,
  userLevel: MaybeRefOrGetter<number>,
  classicNavigation: MaybeRefOrGetter<boolean>,
): ComputedRef<NavAreaSection[]> {
  return computed(() => {
    const visible = navItems.filter((item) =>
      isNavItemVisible(
        item,
        toValue(mode),
        toValue(taskBoardVisible),
        toValue(userLevel),
      ),
    );

    if (toValue(classicNavigation)) {
      return [
        {
          key: 'classic',
          label: null,
          groups: legacyNavGroups
            .map((group) => ({
              key: `legacy-${group.id}`,
              label: group.label,
              items: visible.filter((item) => item.legacyGroup === group.id),
            }))
            .filter((group) => group.items.length > 0),
        },
      ];
    }
    // F7.1：Workbench 侧栏隐藏已并入容器（resources tab）的旧资源项；
    // sectionMap/深链保持原 section 可达（功能零删减）。
    const workbenchVisible = visible.filter((item) => !item.mergedInto);

    return navAreas.map((area) => ({
      key: area.id,
      label: area.label,
      groups: navGroups
        .filter((group) => group.area === area.id)
        .map((group) => ({
          key: `${area.id}-${group.id}`,
          label: group.label,
          items: workbenchVisible.filter(
            (item) =>
              item.area === (area.id as NavArea) && item.group === group.id,
          ),
        }))
        .filter((group) => group.items.length > 0),
    }));
  });
}
