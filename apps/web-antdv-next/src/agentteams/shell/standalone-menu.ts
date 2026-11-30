import type { AtVisibilityContext } from '@/routes';

/**
 * 独立运行模式的菜单过滤：按清单里的 `minLevel` / `hiddenByFlag` 把当前用户看不到
 * 的页面从侧栏里去掉（路由仍然注册，直接访问由 `AtPage` 的等级回退处理）。
 */
import type { MenuRecordRaw } from '@vben/types';

import { isPageVisible, pageByPath } from '@/routes';

let fullMenus: MenuRecordRaw[] | null = null;

/**
 * 记住路由守卫生成的完整菜单（第一次调用时的入参）。布局重新挂载时 store 里
 * 已经是过滤后的菜单，不能再拿它当全集。
 */
export function rememberFullMenus(menus: MenuRecordRaw[]): MenuRecordRaw[] {
  fullMenus ??= menus;
  return fullMenus;
}

export function filterStandaloneMenus(
  menus: MenuRecordRaw[],
  context: AtVisibilityContext,
): MenuRecordRaw[] {
  const result: MenuRecordRaw[] = [];
  for (const menu of menus) {
    if (menu.children && menu.children.length > 0) {
      const children = filterStandaloneMenus(menu.children, context);
      // 目录下的页面全被隐藏时目录也不显示。
      if (children.length > 0) result.push({ ...menu, children });
      continue;
    }
    const page = pageByPath(menu.path);
    if (!page || isPageVisible(page, context)) result.push(menu);
  }
  return result;
}

/**
 * 这次点击是不是落在指向 `href` 的 Vben 菜单项上。Vben 的菜单项渲染成
 * `<a role="menuitem" :href>` 并在自己的点击处理里 `stopPropagation`，布局没有
 * 「菜单被点」的事件，所以调用方在捕获阶段监听 document、用这个函数认菜单项。
 */
export function isMenuItemClick(event: Event, href: string): boolean {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  const item = target.closest('a[role="menuitem"]');
  return item !== null && item.getAttribute('href') === href;
}
