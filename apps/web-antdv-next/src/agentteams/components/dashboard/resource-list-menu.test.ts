import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ResourceListMenu from './resource-list-menu.vue';

afterEach(cleanup);

function mountMenu(disabled = false) {
  const onEdit = vi.fn();
  const onStop = vi.fn();
  const onDelete = vi.fn();
  const onRowClick = vi.fn();
  mountHost({
    components: { ResourceListMenu },
    setup: () => ({
      disabled,
      items: [
        { label: '编辑', onSelect: onEdit },
        { label: '停用', onSelect: onStop, disabled: true },
        { label: '删除', onSelect: onDelete, destructive: true },
      ],
      onRowClick,
    }),
    template: `
      <div data-testid="row" @click="onRowClick">
        <ResourceListMenu label="alice 的更多操作" :disabled="disabled" :items="items" />
      </div>`,
  });
  return { onDelete, onEdit, onRowClick, onStop };
}

function menuItem(label: string): HTMLElement {
  const found = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === label,
  );
  if (!found) throw new Error(`找不到菜单项：${label}`);
  return found;
}

describe('ResourceListMenu', () => {
  it('触发按钮：带无障碍名与「更多」字样，点击不冒泡到行', async () => {
    const { onRowClick } = mountMenu();
    await settle(0);
    const trigger = must<HTMLButtonElement>('button');
    expect(trigger.getAttribute('aria-label')).toBe('alice 的更多操作');
    expect(trigger.textContent?.trim()).toBe('更多');
    expect(trigger.dataset.slot).toBe('dropdown-menu-trigger');
    expect(trigger.className.split(' ')).toContain('h-9');
    expect(trigger.className.split(' ')).toContain('max-sm:h-11');
    expect(trigger.querySelector('svg')?.getAttribute('aria-hidden')).toBe(
      'true',
    );

    userClick(trigger);
    await settle();
    expect(onRowClick).not.toHaveBeenCalled();
    const menu = must('[role="menu"]');
    expect(menu.dataset.align).toBe('end');
    expect(
      queryAll('[role="menuitem"]').map((el) => el.textContent?.trim()),
    ).toEqual(['编辑', '停用', '删除']);
    expect(menuItem('删除').dataset.variant).toBe('destructive');
    expect(menuItem('编辑').dataset.variant).toBe('default');
    expect(menuItem('停用').getAttribute('aria-disabled')).toBe('true');
  });

  it('点菜单项：调用该项 onSelect 并关闭；禁用项不触发', async () => {
    const { onDelete, onEdit, onRowClick, onStop } = mountMenu();
    await settle(0);
    userClick(must('button'));
    await settle();

    userClick(menuItem('停用'));
    await settle();
    expect(onStop).not.toHaveBeenCalled();

    userClick(menuItem('编辑'));
    await settle();
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onDelete).not.toHaveBeenCalled();
    expect(onRowClick).not.toHaveBeenCalled();
    await settle(300);
    expect(query('[role="menu"]')).toBeNull();
  });

  it('disabled：按钮禁用，点了不展开', async () => {
    mountMenu(true);
    await settle(0);
    const trigger = must<HTMLButtonElement>('button');
    expect(trigger.disabled).toBe(true);
    trigger.click();
    await settle();
    expect(query('[role="menu"]')).toBeNull();
  });
});
