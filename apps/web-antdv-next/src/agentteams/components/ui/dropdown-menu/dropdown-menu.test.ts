import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '../_shared/test-helpers';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './index';

const components = {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
};

function mountMenu() {
  const log: string[] = [];
  const open = ref(false);
  const checked = ref(false);
  const sort = ref('name');
  mountHost({
    components,
    setup: () => ({
      checked,
      keep(event: Event) {
        log.push('keep');
        event.preventDefault();
      },
      log,
      open,
      sort,
    }),
    template: `
        <div>
          <DropdownMenu v-model:open="open">
            <DropdownMenuTrigger>
              <button data-testid="trigger" aria-label="更多操作">⋯</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" data-testid="menu" class="w-40">
              <DropdownMenuLabel>操作</DropdownMenuLabel>
              <DropdownMenuItem data-testid="edit" @select="log.push('edit')">编辑</DropdownMenuItem>
              <DropdownMenuItem data-testid="off" disabled @select="log.push('off')">停用</DropdownMenuItem>
              <DropdownMenuItem data-testid="keep" @select="keep">保持打开</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem data-testid="del" variant="destructive" @click="log.push('del')">删除</DropdownMenuItem>
              <DropdownMenuCheckboxItem data-testid="check" v-model:checked="checked">显示已停用</DropdownMenuCheckboxItem>
              <DropdownMenuRadioGroup v-model:value="sort">
                <DropdownMenuRadioItem data-testid="by-name" value="name">按名称</DropdownMenuRadioItem>
                <DropdownMenuRadioItem data-testid="by-time" value="time">按时间</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <button data-testid="outside">外面</button>
        </div>`,
  });
  return { checked, log, open, sort };
}

function trigger(): HTMLElement {
  return must('[data-testid="trigger"]');
}

function item(id: string): HTMLElement {
  return must(`[data-testid="${id}"]`);
}

async function openMenu(): Promise<void> {
  userClick(trigger());
  await settle();
}

afterEach(cleanup);

describe('DropdownMenu', () => {
  it('触发元素就是插槽里的按钮本身（asChild），带 aria / data-state', async () => {
    mountMenu();
    await settle(0);

    const el = trigger();
    expect(el.tagName).toBe('BUTTON');
    expect(el.dataset.slot).toBe('dropdown-menu-trigger');
    expect(el.getAttribute('aria-haspopup')).toBe('menu');
    expect(el.getAttribute('aria-expanded')).toBe('false');
    expect(el.dataset.state).toBe('closed');
    expect(el.getAttribute('aria-label')).toBe('更多操作');
    expect(query('[role="menu"]')).toBeNull();
  });

  it('点击展开：role=menu、at-root、条目齐全', async () => {
    const { open } = mountMenu();
    await openMenu();

    expect(open.value).toBe(true);
    const menu = must('[role="menu"]');
    expect(menu.dataset.slot).toBe('dropdown-menu-content');
    expect(menu.dataset.testid).toBe('menu');
    expect(menu.dataset.state).toBe('open');
    expect(menu.dataset.align).toBe('end');
    expect(menu.className).toContain('w-40');
    expect(menu.closest('.at-root')).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().dataset.state).toBe('open');
    expect(trigger().getAttribute('aria-controls')).toBe(menu.id);
    expect(queryAll('[role="menuitem"]')).toHaveLength(4);
    expect(item('del').dataset.variant).toBe('destructive');
    expect(must('[data-slot="dropdown-menu-label"]').textContent).toBe('操作');
    expect(query('[data-slot="dropdown-menu-separator"]')).not.toBeNull();
  });

  it('点条目 → 触发 select 并关闭，焦点回到触发器', async () => {
    const { log, open } = mountMenu();
    await openMenu();
    userClick(item('edit'));
    await settle();

    expect(log).toEqual(['edit']);
    expect(open.value).toBe(false);
    expect(query('[role="menu"]')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('@click 也能用（先于 select 触发）', async () => {
    const { log, open } = mountMenu();
    await openMenu();
    userClick(item('del'));
    await settle();

    expect(log).toEqual(['del']);
    expect(open.value).toBe(false);
  });

  it('disabled 条目不触发、不关闭', async () => {
    const { log, open } = mountMenu();
    await openMenu();
    expect(item('off').getAttribute('aria-disabled')).toBe('true');
    userClick(item('off'));
    await settle();

    expect(log).toEqual([]);
    expect(open.value).toBe(true);
  });

  it('select 里 preventDefault() 保持打开', async () => {
    const { log, open } = mountMenu();
    await openMenu();
    userClick(item('keep'));
    await settle();

    expect(log).toEqual(['keep']);
    expect(open.value).toBe(true);
    expect(query('[role="menu"]')).not.toBeNull();
  });

  it('CheckboxItem → update:checked；RadioItem → update:value', async () => {
    const { checked, sort } = mountMenu();
    await openMenu();
    expect(item('check').getAttribute('role')).toBe('menuitemcheckbox');
    expect(item('check').getAttribute('aria-checked')).toBe('false');
    userClick(item('check'));
    await settle();
    expect(checked.value).toBe(true);

    await openMenu();
    expect(item('check').getAttribute('aria-checked')).toBe('true');
    expect(item('check').dataset.state).toBe('checked');
    expect(item('by-name').getAttribute('role')).toBe('menuitemradio');
    expect(item('by-name').getAttribute('aria-checked')).toBe('true');
    expect(item('by-time').dataset.state).toBe('unchecked');
    userClick(item('by-time'));
    await settle();
    expect(sort.value).toBe('time');
  });

  it('键盘：ArrowDown 展开并聚焦首项，方向键跳过 disabled，Enter 选中，Esc 关闭', async () => {
    const { log, open } = mountMenu();
    await settle(0);
    keydown(trigger(), 'ArrowDown');
    await settle();
    expect(open.value).toBe(true);
    expect(document.activeElement).toBe(item('edit'));

    keydown(item('edit'), 'ArrowDown');
    await settle(0);
    expect(document.activeElement).toBe(item('keep'));
    keydown(item('keep'), 'ArrowUp');
    await settle(0);
    keydown(item('edit'), 'Enter');
    await settle();
    expect(log).toEqual(['edit']);
    expect(open.value).toBe(false);

    await openMenu();
    keydown(must('[role="menu"]'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });

  it('点外面关闭', async () => {
    const { open } = mountMenu();
    await openMenu();
    userClick(must('[data-testid="outside"]'));
    await settle();

    expect(open.value).toBe(false);
    expect(query('[role="menu"]')).toBeNull();
  });

  it('触发器插槽是纯文本时包一层 span.inline-flex', async () => {
    mountHost({
      components,
      template: `
          <DropdownMenu>
            <DropdownMenuTrigger>更多</DropdownMenuTrigger>
            <DropdownMenuContent><DropdownMenuItem>一项</DropdownMenuItem></DropdownMenuContent>
          </DropdownMenu>`,
    });
    await settle(0);
    const el = must('[data-slot="dropdown-menu-trigger"]');
    expect(el.tagName).toBe('SPAN');
    expect(el.className).toContain('inline-flex');
    userClick(el);
    await settle();
    expect(queryAll('[role="menuitem"]')).toHaveLength(1);
  });
});
