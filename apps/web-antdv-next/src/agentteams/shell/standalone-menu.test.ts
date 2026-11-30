import type { MenuRecordRaw } from '@vben/types';

import { atMenus, pagesOfMenu } from '@/routes';
import { afterEach, describe, expect, it } from 'vitest';

import {
  filterStandaloneMenus,
  isMenuItemClick,
  rememberFullMenus,
} from './standalone-menu';

/**
 * 与路由守卫在独立模式生成的菜单同形：直达项是没有子项的叶子（`children: []`），
 * 分组带子项；`name` 是显示名，`path` 是路由路径。不进侧栏的「管理」组不在里面。
 */
function fullMenus(): MenuRecordRaw[] {
  return atMenus
    .filter((menu) => menu.inSidebar)
    .map((menu) => ({
      children:
        menu.kind === 'link'
          ? []
          : pagesOfMenu(menu.id).map((page) => ({
              name: page.menuTitle,
              path: page.path,
            })),
      name: menu.title,
      path: menu.path,
    }));
}

function titles(menus: MenuRecordRaw[]): unknown[] {
  return menus.map((menu) =>
    menu.children && menu.children.length > 0
      ? [menu.name, titles(menu.children)]
      : menu.name,
  );
}

function leaves(menus: MenuRecordRaw[]): string[] {
  return menus.flatMap((menu) =>
    menu.children && menu.children.length > 0
      ? leaves(menu.children)
      : [menu.name],
  );
}

function childrenOf(menus: MenuRecordRaw[], name: string): string[] {
  return (menus.find((menu) => menu.name === name)?.children ?? []).map(
    (child) => child.name,
  );
}

const WORKBENCH = [
  '待你处理',
  '任务看板',
  '产物',
  '编码执行',
  '自动化',
  'Tracing',
];
const ASSETS = ['模型', '工具', '技能', '知识库', '文件'];

describe('filterStandaloneMenus', () => {
  it('管理员、开关全开：侧栏同原版，顺序与显示名不变', () => {
    const filtered = filterStandaloneMenus(fullMenus(), {
      level: 3,
      taskBoardVisible: true,
    });
    expect(titles(filtered)).toEqual([
      '助手',
      '我的团队',
      ['工作台', WORKBENCH],
      ['资产中心', ASSETS],
      ['成员与团队', ['团队与Agent', '用户', 'Managers']],
    ]);
    expect(childrenOf(filtered, '工作台')).toEqual(WORKBENCH);
    expect(childrenOf(filtered, '资产中心')).toEqual(ASSETS);
  });

  it('侧栏里没有总览、审计、成员与团队容器页', () => {
    const visible = leaves(filterStandaloneMenus(fullMenus(), { level: 3 }));
    expect(visible).not.toContain('总览');
    expect(visible).not.toContain('审计');
    expect(visible.filter((name) => name === '成员与团队')).toEqual([]);
  });

  it('级别未知时不隐藏（同原版 isNavItemVisible）', () => {
    const menus = fullMenus();
    expect(titles(filterStandaloneMenus(menus, {}))).toEqual(titles(menus));
    expect(titles(filterStandaloneMenus(menus, { level: null }))).toEqual(
      titles(menus),
    );
  });

  it('团队成员（level 2）看不到 用户 / Managers', () => {
    const filtered = filterStandaloneMenus(fullMenus(), { level: 2 });
    expect(titles(filtered)).toEqual([
      '助手',
      '我的团队',
      ['工作台', WORKBENCH],
      ['资产中心', ASSETS],
      ['成员与团队', ['团队与Agent']],
    ]);
  });

  it('观察者（level 1）再少一个文件', () => {
    const filtered = filterStandaloneMenus(fullMenus(), { level: 1 });
    expect(titles(filtered)).toEqual([
      '助手',
      '我的团队',
      ['工作台', WORKBENCH],
      ['资产中心', ['模型', '工具', '技能', '知识库']],
      ['成员与团队', ['团队与Agent']],
    ]);
  });

  it('关闭任务看板开关：隐藏任务看板与产物，其余保留', () => {
    const filtered = filterStandaloneMenus(fullMenus(), {
      level: 3,
      taskBoardVisible: false,
    });
    expect(childrenOf(filtered, '工作台')).toEqual([
      '待你处理',
      '编码执行',
      '自动化',
      'Tracing',
    ]);
    expect(childrenOf(filtered, '资产中心')).toEqual(ASSETS);
    expect(filtered.map((menu) => menu.name)).toEqual([
      '助手',
      '我的团队',
      '工作台',
      '资产中心',
      '成员与团队',
    ]);
  });

  it('目录下的页面全被隐藏时目录也去掉', () => {
    const menus: MenuRecordRaw[] = [
      {
        children: [
          {
            name: 'Managers',
            path: '/agentteams/console/resources/managers',
          },
          { name: '用户', path: '/agentteams/console/resources/humans' },
        ],
        name: '仅管理员',
        path: '/agentteams/group/x',
      },
      {
        children: [
          {
            children: [
              { name: '文件', path: '/agentteams/console/resources/files' },
            ],
            name: '内层',
            path: '/agentteams/group/z',
          },
        ],
        name: '外层',
        path: '/agentteams/group/y',
      },
      { children: [], name: '助手', path: '/agentteams/workbench/space' },
    ];
    expect(titles(filterStandaloneMenus(menus, { level: 2 }))).toEqual([
      ['外层', [['内层', ['文件']]]],
      '助手',
    ]);
    expect(titles(filterStandaloneMenus(menus, { level: 1 }))).toEqual([
      '助手',
    ]);
  });

  it('不是本模块页面的菜单项原样保留，入参不被改动', () => {
    const menus: MenuRecordRaw[] = [
      { name: '其它', path: '/somewhere' },
      ...fullMenus(),
    ];
    const snapshot = JSON.stringify(menus);
    const filtered = filterStandaloneMenus(menus, { level: 1 });
    expect(filtered[0]).toBe(menus[0]);
    expect(JSON.stringify(menus)).toBe(snapshot);
  });
});

describe('rememberFullMenus', () => {
  it('只记第一次的入参', () => {
    const first = fullMenus();
    expect(rememberFullMenus(first)).toBe(first);
    expect(rememberFullMenus([])).toBe(first);
  });
});

describe('isMenuItemClick（认出点在哪个 Vben 菜单项上）', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  /** 与 Vben `menu-item.vue` 同形：`<a role="menuitem" href>` 里套图标与标题。 */
  function menuItem(href: string): { icon: Element; item: HTMLElement } {
    const item = document.createElement('a');
    item.setAttribute('role', 'menuitem');
    item.setAttribute('href', href);
    const content = document.createElement('div');
    const icon = document.createElement('span');
    content.append(icon);
    item.append(content);
    document.body.append(item);
    return { icon, item };
  }

  function clickOn(el: Element): Event {
    let seen: Event | null = null;
    const listener = (event: Event) => {
      // 测试环境里不真的跟随链接。
      event.preventDefault();
      seen = event;
    };
    document.addEventListener('click', listener, true);
    el.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true }),
    );
    document.removeEventListener('click', listener, true);
    if (!seen) throw new Error('没有收到点击事件');
    return seen;
  }

  it('点在菜单项本身或它里面的元素上都算', () => {
    const { icon, item } = menuItem('/agentteams/workbench/space');
    expect(isMenuItemClick(clickOn(item), '/agentteams/workbench/space')).toBe(
      true,
    );
    expect(isMenuItemClick(clickOn(icon), '/agentteams/workbench/space')).toBe(
      true,
    );
  });

  it('别的菜单项、不是菜单项的链接、菜单之外的点击都不算', () => {
    const { item } = menuItem('/agentteams/workbench/tasks');
    expect(isMenuItemClick(clickOn(item), '/agentteams/workbench/space')).toBe(
      false,
    );

    const link = document.createElement('a');
    link.setAttribute('href', '/agentteams/workbench/space');
    document.body.append(link);
    expect(isMenuItemClick(clickOn(link), '/agentteams/workbench/space')).toBe(
      false,
    );

    expect(
      isMenuItemClick(clickOn(document.body), '/agentteams/workbench/space'),
    ).toBe(false);
  });

  it('事件目标不是元素时不算', () => {
    expect(isMenuItemClick(new Event('click'), '/x')).toBe(false);
  });
});
